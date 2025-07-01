/**
 * Claude API Message Types
 *
 * These types represent the message structures used in Claude Code's
 * session JSONL files and the Anthropic Messages API.
 */

// --- Content Block Types ---

export interface TextBlock {
  type: 'text';
  text: string;
}

export interface ToolUseBlock {
  type: 'tool_use';
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface ToolResultBlock {
  type: 'tool_result';
  tool_use_id: string;
  content: string | ContentBlock[];
  is_error?: boolean;
}

export interface ImageBlock {
  type: 'image';
  source: {
    type: 'base64';
    media_type: string;
    data: string;
  };
}

export interface ThinkingBlock {
  type: 'thinking';
  thinking: string;
}

export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock | ImageBlock | ThinkingBlock;

// --- Message Types ---

export interface Message {
  role: 'user' | 'assistant';
  content: string | ContentBlock[];
}

// --- Session JSONL Entry ---

export interface SessionEntry {
  type: 'user' | 'assistant' | 'file-history-snapshot';
  message: Message;
  sessionId: string;
  timestamp: string;
  uuid: string;
  cwd: string;
  version: string;
  parentUuid: string | null;
  thinkingMetadata?: Record<string, unknown>;
  todos?: unknown[];
  permissionMode?: string;
}

// --- Anthropic API Request ---

export interface MessagesRequest {
  model: string;
  max_tokens: number;
  messages: Message[];
  system?: string | ContentBlock[];
  stream?: boolean;
  temperature?: number;
  top_p?: number;
  top_k?: number;
  metadata?: Record<string, unknown>;
  stop_sequences?: string[];
  tools?: ToolDefinition[];
  tool_choice?: ToolChoice;
}

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface ToolChoice {
  type: 'auto' | 'any' | 'tool';
  name?: string;
}

// --- Tool Names (Claude Code built-in tools) ---

export type ClaudeCodeTool =
  | 'Read'
  | 'Write'
  | 'Edit'
  | 'MultiEdit'
  | 'Bash'
  | 'Glob'
  | 'Grep'
  | 'Task'
  | 'TodoRead'
  | 'TodoWrite'
  | 'WebFetch'
  | 'WebSearch'
  | 'NotebookEdit';
