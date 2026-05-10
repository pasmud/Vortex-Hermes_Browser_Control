import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface Config {
  port: number;
  host: string;
  authToken: string;
  llmBaseUrl?: string;
  llmApiKey?: string;
  llmModelName?: string;
  taskTimeoutMs: number;
  logLevel: "debug" | "info" | "warn" | "error";
  verboseWsLogging: boolean;
}

function parseLogLevel(raw: string | undefined): Config["logLevel"] {
  const v = (raw ?? "info").toLowerCase();
  if (v === "debug" || v === "info" || v === "warn" || v === "error") return v;
  return "info";
}

export function loadConfig(): Config {
  // Try .env file
  try {
    const envPath = resolve(process.cwd(), ".env");
    const content = readFileSync(envPath, "utf-8");
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim();
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // .env file is optional
  }

  const env = process.env;
  const authToken = env.HERMES_AUTH_TOKEN ?? "";
  if (!authToken) {
    console.warn("[hermes-bridge] WARNING: HERMES_AUTH_TOKEN is not set. API is open (development only).");
  }

  return {
    port: parseInt(env.BRIDGE_PORT ?? "38401", 10),
    host: env.BRIDGE_HOST ?? "127.0.0.1",
    authToken,
    llmBaseUrl: env.LLM_BASE_URL || undefined,
    llmApiKey: env.LLM_API_KEY || undefined,
    llmModelName: env.LLM_MODEL_NAME || undefined,
    taskTimeoutMs: parseInt(env.TASK_TIMEOUT_MS ?? "120000", 10),
    logLevel: parseLogLevel(env.LOG_LEVEL),
    verboseWsLogging: env.VERBOSE_WS_LOGGING === "true",
  };
}
