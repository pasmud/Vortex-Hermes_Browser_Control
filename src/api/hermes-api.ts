/**
 * Hermes HTTP API - REST endpoints for Hermes (or any agent) to call.
 *
 * Endpoints:
 *   GET  /api/status         - Check bridge and extension status
 *   POST /api/execute        - Execute a browser task (LLM agent mode)
 *   POST /api/stop           - Stop the current task
 *   POST /api/action         - Execute a direct browser action (Hermes control mode)
 *   GET  /api/screenshot     - Capture a screenshot of the active tab
 *
 * All endpoints require the X-Auth-Token header matching HERMES_AUTH_TOKEN.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { URL } from "node:url";
import type { Config } from "../config.js";
import type { Logger } from "../logger.js";
import type { HubBridge } from "../transport/hub-bridge.js";
import { randomUUID } from "node:crypto";

interface ParsedBody {
  task?: string;
  timeout_ms?: number;
  config?: Record<string, unknown>;
  action?: string;
  args?: unknown[];
}

export class HermesApi {
  #hub: HubBridge;
  #config: Config;
  #logger: Logger;

  constructor(hub: HubBridge, config: Config, logger: Logger) {
    this.#hub = hub;
    this.#config = config;
    this.#logger = logger;
  }

  /** Route an incoming HTTP request. Returns true if handled. */
  async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    const path = url.pathname;

    // Only handle /api/* routes
    if (!path.startsWith("/api/")) return false;

    // Auth check
    if (!this.#checkAuth(req, res)) return true;

    try {
      if (path === "/api/status" && req.method === "GET") {
        await this.#handleStatus(res);
      } else if (path === "/api/execute" && req.method === "POST") {
        await this.#handleExecute(req, res);
      } else if (path === "/api/stop" && req.method === "POST") {
        await this.#handleStop(res);
      } else if (path === "/api/action" && req.method === "POST") {
        await this.#handleAction(req, res);
      } else if (path === "/api/screenshot" && req.method === "GET") {
        await this.#handleScreenshot(res);
      } else {
        this.#sendJson(res, 404, { error: "Not found", path });
      }
    } catch (err) {
      this.#logger.error("API error", { error: err instanceof Error ? err.message : String(err) });
      this.#sendJson(res, 500, { error: "Internal server error" });
    }

    return true;
  }

  #checkAuth(req: IncomingMessage, res: ServerResponse): boolean {
    // Skip auth if no token configured (dev mode)
    if (!this.#config.authToken) return true;

    const token = req.headers["x-auth-token"];
    if (token !== this.#config.authToken) {
      this.#sendJson(res, 401, { error: "Unauthorized" });
      return false;
    }
    return true;
  }

  async #handleStatus(res: ServerResponse): Promise<void> {
    this.#sendJson(res, 200, {
      id: randomUUID(),
      type: "status",
      connected: this.#hub.connected,
      busy: this.#hub.busy,
    });
  }

  async #handleExecute(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await this.#readBody(req);
    const parsed = this.#parseBody(body);

    if (!parsed.task) {
      this.#sendJson(res, 400, {
        id: randomUUID(),
        type: "error",
        message: "Missing required field: task",
      });
      return;
    }

    if (!this.#hub.connected) {
      this.#sendJson(res, 503, {
        id: randomUUID(),
        type: "error",
        message: "Extension hub not connected. Is the Page-Agent extension running with hub tab open?",
      });
      return;
    }

    if (this.#hub.busy) {
      this.#sendJson(res, 409, {
        id: randomUUID(),
        type: "error",
        message: "Agent is already running a task. Send /api/stop first.",
      });
      return;
    }

    const taskId = randomUUID();
    const timeoutMs = parsed.timeout_ms ?? this.#config.taskTimeoutMs;

    // Merge LLM config from env if not provided in request
    const config: Record<string, unknown> = { ...parsed.config };
    if (this.#config.llmBaseUrl && !config.baseURL) config.baseURL = this.#config.llmBaseUrl;
    if (this.#config.llmApiKey && !config.apiKey) config.apiKey = this.#config.llmApiKey;
    if (this.#config.llmModelName && !config.model) config.model = this.#config.llmModelName;

    this.#logger.info("Executing task", { taskId, task: parsed.task.slice(0, 100), timeoutMs });

    // Set up timeout
    const timeout = setTimeout(() => {
      this.#logger.warn("Task timed out, sending stop", { taskId, timeoutMs });
      this.#hub.stopTask();
      this.#hub.rejectPending(`Task timed out after ${timeoutMs}ms`);
    }, timeoutMs);

    try {
      const result = await this.#hub.executeTask(parsed.task, Object.keys(config).length > 0 ? config : undefined);
      clearTimeout(timeout);

      this.#logger.info("Task completed", { taskId, success: result.success });
      this.#sendJson(res, 200, {
        id: taskId,
        type: "result",
        success: result.success,
        data: result.data,
      });
    } catch (err) {
      clearTimeout(timeout);
      const message = err instanceof Error ? err.message : String(err);
      this.#logger.error("Task failed", { taskId, message });
      this.#sendJson(res, 500, {
        id: taskId,
        type: "error",
        message,
      });
    }
  }

  async #handleStop(res: ServerResponse): Promise<void> {
    this.#hub.stopTask();
    this.#sendJson(res, 200, {
      id: randomUUID(),
      type: "result",
      success: true,
      data: "Stop signal sent.",
    });
  }

  async #handleAction(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await this.#readBody(req);
    const parsed = this.#parseBody(body);

    if (!parsed.action) {
      this.#sendJson(res, 400, { id: randomUUID(), type: "error", message: "Missing required field: action" });
      return;
    }

    if (!this.#hub.connected) {
      this.#sendJson(res, 503, { id: randomUUID(), type: "error", message: "Extension hub not connected." });
      return;
    }

    const actionId = randomUUID();
    const action = parsed.action;
    const args = parsed.args ?? [];

    this.#logger.info("Executing action", { actionId, action, args: JSON.stringify(args).slice(0, 200) });

    // Action timeout -- shorter than tasks since these are single operations
    const timeoutMs = 30000;
    const timeout = setTimeout(() => {
      this.#hub.rejectPendingAction(`Action timed out after ${timeoutMs}ms`);
    }, timeoutMs);

    try {
      const result = await this.#hub.executeAction(action, args);
      clearTimeout(timeout);

      this.#logger.info("Action completed", { actionId, success: result.success });
      this.#sendJson(res, 200, {
        id: actionId,
        type: "action_result",
        success: result.success,
        data: result.data,
        error: result.error,
      });
    } catch (err) {
      clearTimeout(timeout);
      const message = err instanceof Error ? err.message : String(err);
      this.#logger.error("Action failed", { actionId, message });
      this.#sendJson(res, 500, { id: actionId, type: "error", message });
    }
  }

  async #handleScreenshot(res: ServerResponse): Promise<void> {
    if (!this.#hub.connected) {
      this.#sendJson(res, 503, { id: randomUUID(), type: "error", message: "Extension hub not connected." });
      return;
    }

    const id = randomUUID();
    this.#logger.info("Capturing screenshot");

    const timeout = setTimeout(() => {
      this.#hub.rejectPendingAction("Screenshot timed out");
    }, 15000);

    try {
      const result = await this.#hub.executeAction("screenshot", []);
      clearTimeout(timeout);

      this.#sendJson(res, 200, {
        id,
        type: "screenshot",
        success: result.success,
        data: result.data,
        error: result.error,
      });
    } catch (err) {
      clearTimeout(timeout);
      this.#sendJson(res, 500, { id, type: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  #readBody(req: IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
      req.on("error", reject);
    });
  }

  #parseBody(raw: string): ParsedBody {
    try {
      return JSON.parse(raw) as ParsedBody;
    } catch {
      return {};
    }
  }

  #sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
    res.writeHead(statusCode, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, X-Auth-Token",
    });
    res.end(JSON.stringify(data));
  }
}
