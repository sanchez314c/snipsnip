/**
 * Claude Code Tool Input/Output Types
 *
 * Typed representations of each Claude Code tool's input parameters
 * and typical output patterns. Used by pruning stages to understand
 * what kind of content they're processing.
 */

// --- Tool Input Types ---

export interface ReadToolInput {
  file_path: string;
  offset?: number;
  limit?: number;
}

export interface WriteToolInput {
  file_path: string;
  content: string;
}

export interface EditToolInput {
  file_path: string;
  old_string: string;
  new_string: string;
}

export interface BashToolInput {
  command: string;
  description?: string;
  timeout?: number;
}

export interface GlobToolInput {
  pattern: string;
  path?: string;
}

export interface GrepToolInput {
  pattern: string;
  path?: string;
  include?: string;
}

export interface TaskToolInput {
  description: string;
  prompt: string;
  subagent_type?: string;
  model?: string;
}

export type ToolInput =
  | ReadToolInput
  | WriteToolInput
  | EditToolInput
  | BashToolInput
  | GlobToolInput
  | GrepToolInput
  | TaskToolInput;

// --- Tool Result Analysis ---

export interface ToolResultAnalysis {
  /** The tool that produced this result */
  toolName: string;
  /** Unique ID linking tool_use to tool_result */
  toolUseId: string;
  /** Estimated token count of the result content */
  estimatedTokens: number;
  /** Character count of the raw content */
  charCount: number;
  /** Line count of the content */
  lineCount: number;
  /** Whether this result indicates an error */
  isError: boolean;
  /** For Read tools: the file path that was read */
  filePath?: string;
  /** For Bash tools: the exit code if detectable */
  exitCode?: number;
  /** Whether a subsequent successful attempt exists */
  hasSuccessfulRetry: boolean;
  /** Index in the messages array */
  messageIndex: number;
  /** Index within the content blocks of that message */
  blockIndex: number;
}

// --- Pruning Decision ---

export type PruneAction = 'keep' | 'summarize' | 'truncate' | 'remove';

export interface PruneDecision {
  action: PruneAction;
  reason: string;
  /** For summarize/truncate: the replacement content */
  replacement?: string;
  /** Estimated tokens saved */
  tokensSaved: number;
}
