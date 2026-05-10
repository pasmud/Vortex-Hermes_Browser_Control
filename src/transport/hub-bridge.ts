/**
 * HubBridge - WebSocket server that the Page-Agent extension connects to.
 *
 * Supports two modes:
 *   1. Task mode (upstream MCP protocol): execute/stop/result/error
 *   2. Direct control mode: execute_action/action_result for low-level browser control
 */
import { EventEmitter } from "node:events";
import type { WebSocket } from "ws";
import { WebSocketServer } from "ws";
import type { Config } from "../config.js";
import type { Logger } from "../logger.js";
import type { BridgeToExtension, ExtensionToBridge } from "../protocol/types.js";

export interface HubBridgeEvents {
  connected: [];
  disconnected: [];
  ready: [];
  result: [success: boolean, data: string];
  error: [message: string];
}

export class HubBridge extends EventEmitter {
  #wss: WebSocketServer;
  #hub: WebSocket | null = null;
  #pendingResolve: ((result: { success: boolean; data: string }) => void) | null = null;
  #pendingReject: ((error: Error) => void) | null = null;
  #pendingActionResolve: ((result: { success: boolean; data?: unknown; error?: string }) => void) | null = null;
  #pendingActionReject: ((error: Error) => void) | null = null;
  #logger: Logger;

  constructor(config: Config, logger: Logger) {
    super();
    this.#logger = logger;

    this.#wss = new WebSocketServer({ noServer: true });
    this.#wss.on("connection", (ws) => this.#onConnection(ws));
  }

  /** Handle HTTP upgrade requests. Call from the HTTP server's "upgrade" event. */
  handleUpgrade(request: InstanceType<typeof import("http").IncomingMessage>, socket: import("stream").Duplex, head: Buffer) {
    this.#wss.handleUpgrade(request, socket, head, (ws) => {
      this.#wss.emit("connection", ws, request);
    });
  }

  get connected(): boolean {
    return this.#hub?.readyState === 1; // WebSocket.OPEN
  }

  get busy(): boolean {
    return this.#pendingResolve !== null;
  }

  /**
   * Execute a task on the connected extension.
   * Returns a promise that resolves with the result.
   */
  executeTask(task: string, config?: Record<string, unknown>): Promise<{ success: boolean; data: string }> {
    if (!this.connected) {
      throw new Error("Hub not connected. Is the Page-Agent extension running?");
    }
    if (this.#pendingResolve) {
      throw new Error("Agent is already running a task.");
    }

    return new Promise<{ success: boolean; data: string }>((resolve, reject) => {
      this.#pendingResolve = resolve;
      this.#pendingReject = reject;

      const msg: BridgeToExtension = { type: "execute", task, config };
      this.#send(msg);
      this.#logger.info("Task sent to extension", { task: task.slice(0, 100) });
    });
  }

  /** Stop the currently running task. */
  stopTask(): void {
    if (this.connected) {
      this.#send({ type: "stop" });
      this.#logger.info("Stop signal sent to extension");
    }
  }

  /**
   * Execute a direct action on the connected extension.
   * Bypasses the LLM agent loop -- Hermes controls the browser directly.
   * Returns a promise that resolves with the action result.
   */
  executeAction(action: string, args: unknown[] = []): Promise<{ success: boolean; data?: unknown; error?: string }> {
    if (!this.connected) {
      throw new Error("Hub not connected. Is the Page-Agent extension running?");
    }
    if (this.#pendingActionResolve) {
      throw new Error("An action is already in progress.");
    }

    return new Promise<{ success: boolean; data?: unknown; error?: string }>((resolve, reject) => {
      this.#pendingActionResolve = resolve;
      this.#pendingActionReject = reject;

      const msg: BridgeToExtension = { type: "execute_action", action, args };
      this.#send(msg);
      this.#logger.info("Action sent to extension", { action, args: JSON.stringify(args).slice(0, 200) });
    });
  }

  /** Reject the pending action promise (used for timeout/cancellation). */
  rejectPendingAction(message: string): void {
    if (this.#pendingActionReject) {
      this.#pendingActionReject(new Error(message));
      this.#pendingActionResolve = null;
      this.#pendingActionReject = null;
    }
  }

  /** Reject the pending promise (used for timeout/cancellation). */
  rejectPending(message: string): void {
    if (this.#pendingReject) {
      this.#pendingReject(new Error(message));
      this.#pendingResolve = null;
      this.#pendingReject = null;
    }
  }

  /** Shut down the WebSocket server. */
  close(): Promise<void> {
    return new Promise((resolve) => {
      if (this.#hub) {
        this.#hub.close(1001, "Server shutting down");
      }
      this.#wss.close(() => resolve());
    });
  }

  #send(msg: BridgeToExtension): void {
    if (this.#hub?.readyState === 1) {
      const data = JSON.stringify(msg);
      this.#logger.ws("out", msg);
      this.#hub.send(data);
    }
  }

  #onConnection(ws: WebSocket): void {
    // Only one hub at a time
    if (this.#hub && this.#hub.readyState === 1) {
      this.#logger.warn("Rejecting second hub connection");
      ws.close(4000, "Another hub is already connected");
      return;
    }

    this.#hub = ws;
    this.#logger.info("Extension hub connected");
    this.emit("connected");

    ws.on("message", (rawData: Buffer) => {
      let msg: ExtensionToBridge;
      try {
        msg = JSON.parse(rawData.toString("utf-8"));
      } catch {
        this.#logger.warn("Received non-JSON message from hub");
        return;
      }

      this.#logger.ws("in", msg);

      switch (msg.type) {
        case "ready":
          this.#logger.info("Extension hub ready");
          this.emit("ready");
          break;

        case "result":
          this.#logger.info("Task result received", { success: msg.success, dataLen: msg.data?.length ?? 0 });
          this.emit("result", msg.success, msg.data);
          if (this.#pendingResolve) {
            this.#pendingResolve({ success: msg.success, data: msg.data ?? "" });
            this.#pendingResolve = null;
            this.#pendingReject = null;
          }
          break;

        case "action_result":
          this.#logger.info("Action result received", { success: msg.success });
          if (this.#pendingActionResolve) {
            this.#pendingActionResolve({ success: msg.success, data: msg.data, error: msg.error });
            this.#pendingActionResolve = null;
            this.#pendingActionReject = null;
          }
          break;

        case "error":
          this.#logger.warn("Extension error", { message: msg.message });
          this.emit("error", msg.message);
          if (this.#pendingReject) {
            this.#pendingReject(new Error(msg.message ?? "Unknown error from extension"));
            this.#pendingResolve = null;
            this.#pendingReject = null;
          }
          break;
      }
    });

    ws.on("close", (code, reason) => {
      this.#logger.info("Extension hub disconnected", { code, reason: reason.toString() });
      this.emit("disconnected");
      if (this.#hub === ws) this.#hub = null;
      if (this.#pendingReject) {
        this.#pendingReject(new Error("Hub disconnected while task was running"));
        this.#pendingResolve = null;
        this.#pendingReject = null;
      }
      if (this.#pendingActionReject) {
        this.#pendingActionReject(new Error("Hub disconnected while action was in progress"));
        this.#pendingActionResolve = null;
        this.#pendingActionReject = null;
      }
    });

    ws.on("error", (err) => {
      this.#logger.error("WebSocket error", { message: err.message });
    });
  }
}
