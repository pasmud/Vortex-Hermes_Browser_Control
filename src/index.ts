/**
 * Hermes Bridge - Main entry point.
 *
 * Starts an HTTP server that:
 *   - Serves the Hermes REST API on /api/*
 *   - Accepts WebSocket upgrades for the Page-Agent extension hub
 *   - Serves a launcher page at / that triggers the extension to open its hub tab
 *
 * Architecture:
 *
 *   Hermes (Docker container)
 *       |
 *       | HTTP (localhost:38401/api/*)
 *       v
 *   [this bridge server] <--SSH tunnel-- local machine
 *       |
 *       | WebSocket (extension connects outbound)
 *       v
 *   Page-Agent extension hub tab in Chrome
 *       |
 *       v
 *   Browser tabs (controlled by Page-Agent)
 */
import { readFileSync } from "node:fs";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { HermesApi } from "./api/hermes-api.js";
import { Logger } from "./logger.js";
import { HubBridge } from "./transport/hub-bridge.js";

const EXT_ID = "akldabonmimlicnjlflnapfeklbfemhj";
const STORE_URL = `https://chromewebstore.google.com/detail/page-agent-ext/${EXT_ID}`;

function readLauncherHtml(port: number): string {
  try {
    const launcherPath = fileURLToPath(new URL("../launcher.html", import.meta.url));
    return readFileSync(launcherPath, "utf-8")
      .replaceAll("__EXT_ID__", EXT_ID)
      .replaceAll("__STORE_URL__", STORE_URL)
      .replaceAll("__WS_PORT__", String(port));
  } catch {
    return `<!doctype html><html><body>
      <h1>Hermes Bridge</h1>
      <p>Bridge running on port ${port}.</p>
      <p>Open the Page-Agent extension hub tab to connect.</p>
    </body></html>`;
  }
}

async function main() {
  const config = loadConfig();
  const logger = new Logger(config);

  logger.info("Starting Hermes Bridge...", { port: config.port, host: config.host });

  // Create hub bridge (handles WebSocket connections from extension)
  const hubBridge = new HubBridge(config, logger);

  // Create Hermes API (handles REST calls from Hermes agent)
  const hermesApi = new HermesApi(hubBridge, config, logger);

  // Launcher HTML page
  let launcherHtml: string | null = null;

  // Create HTTP server
  const server = http.createServer(async (req, res) => {
    // Handle CORS preflight
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Auth-Token",
        "Access-Control-Max-Age": "86400",
      });
      res.end();
      return;
    }

    // Try Hermes API first
    const handled = await hermesApi.handleRequest(req, res);
    if (handled) return;

    // Serve launcher page at root
    if (req.url === "/" || req.url === "/launcher") {
      if (!launcherHtml) launcherHtml = readLauncherHtml(config.port);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(launcherHtml);
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  });

  // Handle WebSocket upgrades
  server.on("upgrade", (request, socket, head) => {
    const url = request.url ?? "/";
    if (url === "/") {
      hubBridge.handleUpgrade(request, socket, head);
    } else {
      socket.destroy();
    }
  });

  // Start listening
  await new Promise<void>((resolve, reject) => {
    server.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE") {
        reject(new Error(`Port ${config.port} is in use. Another bridge may be running.`));
      } else {
        reject(err);
      }
    });
    server.listen(config.port, config.host, () => {
      resolve();
    });
  });

  logger.info(`HTTP + WS listening on http://${config.host}:${config.port}`);
  logger.info(`Hermes API: http://${config.host}:${config.port}/api/execute`);
  logger.info(`WebSocket:  ws://${config.host}:${config.port}/ (extension connects here)`);
  logger.info(`Launcher:   http://${config.host}:${config.port}/`);
  logger.info("Waiting for extension hub connection...");

  // Event logging
  hubBridge.on("connected", () => logger.info("[EVENT] Extension connected"));
  hubBridge.on("disconnected", () => logger.info("[EVENT] Extension disconnected"));
  hubBridge.on("ready", () => logger.info("[EVENT] Extension ready"));
  hubBridge.on("result", (success, data) =>
    logger.info("[EVENT] Task result", { success, dataLen: data.length })
  );
  hubBridge.on("error", (message) => logger.warn("[EVENT] Extension error", { message }));

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down...`);
    await hubBridge.close();
    server.close();
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
