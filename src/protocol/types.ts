/**
 * Wire protocol between the bridge and the Page-Agent hub extension tab.
 *
 * The extension connects as a WebSocket client and speaks this protocol.
 * We extend the upstream @page-agent/mcp protocol with direct-action support.
 *
 * Extension → Bridge (outbound from extension perspective):
 *   { type: "ready" }
 *   { type: "result", success: boolean, data: string }
 *   { type: "error", message: string }
 *   { type: "action_result", success: boolean, data?: any, error?: string }
 *
 * Bridge → Extension (inbound to extension):
 *   { type: "execute", task: string, config?: object }
 *   { type: "stop" }
 *   { type: "execute_action", action: string, args?: any[] }
 */

// --- Messages bridge sends to extension ---

export interface ExecuteMessage {
  type: "execute";
  task: string;
  config?: Record<string, unknown>;
}

export interface StopMessage {
  type: "stop";
}

export interface ExecuteActionMessage {
  type: "execute_action";
  action: string;
  args?: unknown[];
}

export type BridgeToExtension = ExecuteMessage | StopMessage | ExecuteActionMessage;

// --- Messages extension sends to bridge ---

export interface ReadyMessage {
  type: "ready";
}

export interface ResultMessage {
  type: "result";
  success: boolean;
  data: string;
}

export interface ErrorMessage {
  type: "error";
  message: string;
}

export interface ActionResultMessage {
  type: "action_result";
  success: boolean;
  data?: unknown;
  error?: string;
}

export type ExtensionToBridge = ReadyMessage | ResultMessage | ErrorMessage | ActionResultMessage;

// --- Hermes API request/response types ---

export interface HermesTaskRequest {
  task: string;
  timeout_ms?: number;
  config?: Record<string, unknown>;
}

export interface HermesTaskResponse {
  id: string;
  type: "result";
  success: boolean;
  data: string;
}

export interface HermesStatusResponse {
  id: string;
  type: "status";
  connected: boolean;
  busy: boolean;
  pendingTasks: number;
}

export interface HermesErrorResponse {
  id: string;
  type: "error";
  message: string;
}

export type HermesResponse = HermesTaskResponse | HermesStatusResponse | HermesErrorResponse;

// --- Direct control action types ---

export interface HermesActionRequest {
  action: string;
  args?: unknown[];
}

export interface HermesActionResponse {
  id: string;
  type: "action_result";
  success: boolean;
  data?: unknown;
  error?: string;
}

export interface HermesScreenshotResponse {
  id: string;
  type: "screenshot";
  success: boolean;
  data?: string; // base64 data URI
  error?: string;
}
