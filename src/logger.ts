import type { Config } from "./config.js";

type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

export class Logger {
  #minLevel: LogLevel;
  #verbose: boolean;

  constructor(config: Pick<Config, "logLevel" | "verboseWsLogging">) {
    this.#minLevel = config.logLevel;
    this.#verbose = config.verboseWsLogging;
  }

  get verbose() {
    return this.#verbose;
  }

  #shouldLog(level: LogLevel): boolean {
    return LEVEL_ORDER[level] >= LEVEL_ORDER[this.#minLevel];
  }

  #ts(): string {
    return new Date().toISOString().slice(11, 19);
  }

  debug(msg: string, data?: unknown) {
    if (this.#shouldLog("debug")) {
      process.stderr.write(`[${this.#ts()}] [DEBUG] ${msg}${data ? " " + JSON.stringify(data) : ""}\n`);
    }
  }

  info(msg: string, data?: unknown) {
    if (this.#shouldLog("info")) {
      process.stderr.write(`[${this.#ts()}] [INFO]  ${msg}${data ? " " + JSON.stringify(data) : ""}\n`);
    }
  }

  warn(msg: string, data?: unknown) {
    if (this.#shouldLog("warn")) {
      process.stderr.write(`[${this.#ts()}] [WARN]  ${msg}${data ? " " + JSON.stringify(data) : ""}\n`);
    }
  }

  error(msg: string, data?: unknown) {
    if (this.#shouldLog("error")) {
      process.stderr.write(`[${this.#ts()}} [ERROR] ${msg}${data ? " " + JSON.stringify(data) : ""}\n`);
    }
  }

  ws(direction: "in" | "out", msg: unknown) {
    if (this.#verbose) {
      const arrow = direction === "in" ? "<<<" : ">>>";
      process.stderr.write(`[${this.#ts()}} [WS]    ${arrow} ${JSON.stringify(msg)}\n`);
    }
  }
}
