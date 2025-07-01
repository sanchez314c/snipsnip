/**
 * Stage: Summarize File Contents (with Forward-Reference Analysis)
 *
 * Large file reads are the biggest context consumers. This stage
 * truncates them to first N + last M lines, BUT preserves any lines
 * that are referenced later in the conversation.
 *
 * Forward-reference analysis scans all subsequent messages for:
 * - Line number references ("line 47", "L47", ":47:", "lines 40-50")
 * - Content snippets that match specific lines in the file
 *
 * Referenced lines are preserved as labeled excerpts even when the
 * surrounding content is truncated.
 */

import type { Message, ToolResultBlock } from '../../claude/message-types.js';
import type { PruningStage, PruningContext, PruningResult, PruningConfig } from '../types.js';
import { estimateStringTokens } from '../token-estimator.js';

export class SummarizeFiles implements PruningStage {
  name = 'summarize-files';
  order = 50;

  constructor(_config: PruningConfig) {}

  /**
   * Scan subsequent messages for line number references related to a file.
   * Returns a Set of line numbers (1-indexed) that must be preserved.
   */
  private findReferencedLines(
    messages: Message[],
    startMsgIdx: number,
    filePath: string,
    totalLines: number,
  ): Set<number> {
    const referenced = new Set<number>();
    const fileName = filePath.split('/').pop() ?? filePath;

    // Patterns that reference line numbers
    const patterns = [
      // "line 47", "Line 47", "line number 47"
      /\blines?\s*(?:number\s*)?(\d+)/gi,
      // "lines 40-50", "lines 40 to 50", "lines 40 through 50"
      /\blines?\s+(\d+)\s*[-–to]+\s*(\d+)/gi,
      // ":47:" (grep-style line reference)
      /:(\d+):/g,
      // "L47", "L47-L52"
      /\bL(\d+)(?:\s*-\s*L?(\d+))?/g,
    ];

    for (let mi = startMsgIdx + 1; mi < messages.length; mi++) {
      const msg = messages[mi];
      if (typeof msg.content === 'string') {
        this.extractLineNumbers(msg.content, patterns, referenced, totalLines);
        continue;
      }

      for (const block of msg.content) {
        let text = '';
        if (block.type === 'text') {
          text = block.text;
        } else if (block.type === 'tool_use') {
          // Check if tool input references the file (Edit tool with old_string)
          const input = block.input as Record<string, unknown>;
          if (input.file_path === filePath || String(input.file_path ?? '').endsWith(fileName)) {
            // If it's an Edit referencing this file, the old_string content is important
            // but we don't know which line it maps to — skip for now
          }
          text = JSON.stringify(input);
        }

        if (text) {
          this.extractLineNumbers(text, patterns, referenced, totalLines);
        }
      }
    }

    return referenced;
  }

  private extractLineNumbers(
    text: string,
    patterns: RegExp[],
    referenced: Set<number>,
    totalLines: number,
  ): void {
    for (const pattern of patterns) {
      // Reset lastIndex for global patterns before each use
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      let prevLastIndex = -1;

      while ((match = pattern.exec(text)) !== null) {
        // Guard against zero-length match infinite loops
        if (pattern.lastIndex === prevLastIndex) {
          pattern.lastIndex++;
          continue;
        }
        prevLastIndex = pattern.lastIndex;

        const lineStart = parseInt(match[1], 10);
        if (!Number.isNaN(lineStart) && lineStart > 0 && lineStart <= totalLines) {
          // Add the line and surrounding context (2 lines each way)
          for (let l = Math.max(1, lineStart - 2); l <= Math.min(totalLines, lineStart + 2); l++) {
            referenced.add(l);
          }
        }
        // Range match (e.g., "lines 40-50")
        if (match[2]) {
          const lineEnd = parseInt(match[2], 10);
          if (!Number.isNaN(lineEnd) && lineEnd >= lineStart && lineEnd <= totalLines) {
            for (let l = lineStart; l <= Math.min(totalLines, lineEnd); l++) {
              referenced.add(l);
            }
          }
        }
      }
    }
  }

  private summarizeFileContent(
    content: string,
    filePath: string,
    keepLines: number,
    keepLastLines: number,
    referencedLineNums: Set<number>,
  ): string {
    const lines = content.split('\n');
    const totalLines = lines.length;
    const threshold = keepLines + keepLastLines + 5;

    if (totalLines <= threshold) return content;

    const result: string[] = [];
    result.push(`[snipsnip: ${filePath} truncated from ${totalLines} lines]`);
    result.push('');

    // First N lines
    result.push(...lines.slice(0, keepLines));

    // Referenced lines from the truncated middle section
    const middleStart = keepLines;
    const middleEnd = totalLines - keepLastLines;
    const referencedInMiddle: Array<{ lineNum: number; content: string }> = [];

    for (const lineNum of referencedLineNums) {
      // lineNum is 1-indexed, array is 0-indexed
      const idx = lineNum - 1;
      if (idx >= middleStart && idx < middleEnd) {
        referencedInMiddle.push({ lineNum, content: lines[idx] });
      }
    }

    if (referencedInMiddle.length > 0) {
      // Sort by line number and group consecutive lines
      referencedInMiddle.sort((a, b) => a.lineNum - b.lineNum);

      const omittedBeforeRef = middleStart > 0 ? referencedInMiddle[0].lineNum - middleStart : 0;
      result.push(`\n... [${omittedBeforeRef} lines omitted] ...`);
      result.push('');
      result.push('[Referenced lines preserved:]');

      let lastLineNum = -10;
      for (const { lineNum, content: lineContent } of referencedInMiddle) {
        if (lineNum > lastLineNum + 3) {
          // Gap between referenced sections
          if (lastLineNum > 0) {
            result.push('  ...');
          }
        }
        result.push(`  ${lineNum}: ${lineContent}`);
        lastLineNum = lineNum;
      }

      const omittedAfterRef = middleEnd - lastLineNum;
      if (omittedAfterRef > 0) {
        result.push(`\n... [${omittedAfterRef} lines omitted] ...`);
      }
    } else {
      const omitted = middleEnd - middleStart;
      result.push(`\n... [${omitted} lines omitted] ...\n`);
    }

    // Last M lines
    result.push(...lines.slice(-keepLastLines));

    return result.join('\n');
  }

  async process(context: PruningContext): Promise<PruningResult> {
    if (!context.config.stages.fileReads.enabled) {
      return { messages: context.messages, tokensSaved: 0, blocksModified: 0, blocksRemoved: 0, summary: 'Skipped (disabled)' };
    }

    const keepLines = context.config.stages.fileReads.keepLines;
    const keepLastLines = context.config.stages.fileReads.keepLastLines;
    let tokensSaved = 0;
    let blocksModified = 0;

    // Map Read tool_use IDs to file paths and their message index
    const readToolInfo = new Map<string, { filePath: string; msgIdx: number }>();
    const messages = structuredClone(context.messages);

    for (let mi = 0; mi < messages.length; mi++) {
      const msg = messages[mi];
      if (typeof msg.content === 'string') continue;
      for (const block of msg.content) {
        if (block.type === 'tool_use' && block.name === 'Read') {
          const filePath = (block.input as Record<string, unknown>).file_path as string;
          if (filePath) {
            readToolInfo.set(block.id, { filePath, msgIdx: mi });
          }
        }
      }
    }

    // Summarize Read tool_result blocks
    for (let mi = 0; mi < messages.length; mi++) {
      const msg = messages[mi];
      if (typeof msg.content === 'string') continue;

      for (let i = 0; i < msg.content.length; i++) {
        const block = msg.content[i];
        if (block.type !== 'tool_result') continue;

        const info = readToolInfo.get(block.tool_use_id);
        if (!info) continue;

        const content = typeof block.content === 'string' ? block.content : '';
        if (!content) continue;

        const lineCount = content.split('\n').length;
        if (lineCount <= keepLines + keepLastLines + 5) continue;

        // Forward-reference analysis: find lines referenced later
        const referencedLines = this.findReferencedLines(
          messages,
          mi,
          info.filePath,
          lineCount,
        );

        const tokensBefore = estimateStringTokens(content);
        const summarized = this.summarizeFileContent(
          content,
          info.filePath,
          keepLines,
          keepLastLines,
          referencedLines,
        );
        const tokensAfter = estimateStringTokens(summarized);

        if (tokensAfter < tokensBefore) {
          (msg.content[i] as ToolResultBlock).content = summarized;
          tokensSaved += tokensBefore - tokensAfter;
          blocksModified++;
        }
      }
    }

    return {
      messages,
      tokensSaved,
      blocksModified,
      blocksRemoved: 0,
      summary: tokensSaved > 0
        ? `Summarized ${blocksModified} file reads (~${tokensSaved} tokens saved)`
        : 'No file reads needed summarization',
    };
  }
}
