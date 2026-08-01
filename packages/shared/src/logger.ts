/**
 * Structured JSON logging (§22).
 *
 * Logs are single-line JSON so they can be shipped and queried. Secrets and
 * private media URLs must never reach them, so a redaction pass runs over
 * every context object before it is serialised.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

/**
 * Whether a context key holds a secret.
 *
 * Matching is word-level rather than substring, because a substring rule on
 * "token" also redacts `inputTokens` and `outputTokens` — the usage counters
 * §22 requires for cost tracking. "key", "token" and "url" are only secrets
 * when qualified (`apiKey`, `accessToken`, `signedUrl`).
 */
const SECRET_WORDS = new Set([
  "secret",
  "secrets",
  "password",
  "passwd",
  "credential",
  "credentials",
  "authorization",
  "cookie",
  "apikey",
]);

const KEY_QUALIFIERS = new Set(["api", "secret", "private", "access", "encryption"]);
const TOKEN_QUALIFIERS = new Set(["access", "refresh", "id", "bearer", "session", "auth", "api"]);

function isSecretKey(key: string): boolean {
  const words = key
    // Split camelCase so `accessToken` becomes ["access", "token"].
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    // Treat plurals as their singular ("tokens" → "token").
    .map((word) => (word.endsWith("s") && word.length > 3 ? word.slice(0, -1) : word));

  if (words.some((word) => SECRET_WORDS.has(word))) return true;

  for (let i = 0; i < words.length; i++) {
    const previous = words[i - 1];
    if (words[i] === "key" && previous !== undefined && KEY_QUALIFIERS.has(previous)) return true;
    if (words[i] === "token") {
      // A bare `token` field is a secret; `inputToken` is a count.
      if (words.length === 1) return true;
      if (previous !== undefined && TOKEN_QUALIFIERS.has(previous)) return true;
    }
    if (words[i] === "url" && previous === "signed") return true;
  }

  return false;
}

/** Correlation fields carried through a whole pipeline run (§22). */
export interface LogContext {
  projectId?: string;
  jobId?: string;
  runId?: string;
  stage?: string;
  promptVersion?: string;
  timelineVersion?: string;
  rendererVersion?: string;
  [key: string]: unknown;
}

function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[depth-limit]";
  if (value instanceof Error) return { name: value.name, message: value.message };
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = isSecretKey(key) ? "[redacted]" : redact(val, depth + 1);
    }
    return out;
  }
  return value;
}

function currentLevel(): LogLevel {
  const raw = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.LOG_LEVEL;
  return raw && raw in LEVEL_ORDER ? (raw as LogLevel) : "info";
}

export interface Logger {
  debug(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  error(message: string, context?: LogContext): void;
  /** Returns a logger that merges `context` into every subsequent call. */
  child(context: LogContext): Logger;
  /** Logs duration and outcome around an async pipeline stage. */
  stage<T>(stage: string, fn: () => Promise<T>, context?: LogContext): Promise<T>;
}

export function createLogger(base: LogContext = {}): Logger {
  const write = (level: LogLevel, message: string, context?: LogContext) => {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[currentLevel()]) return;
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      message,
      ...(redact({ ...base, ...context }) as Record<string, unknown>),
    });
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  };

  return {
    debug: (m, c) => write("debug", m, c),
    info: (m, c) => write("info", m, c),
    warn: (m, c) => write("warn", m, c),
    error: (m, c) => write("error", m, c),
    child: (context) => createLogger({ ...base, ...context }),
    async stage(stage, fn, context) {
      const startedAt = Date.now();
      write("info", `stage.start`, { ...context, stage });
      try {
        const result = await fn();
        write("info", `stage.ok`, { ...context, stage, durationMs: Date.now() - startedAt });
        return result;
      } catch (error) {
        write("error", `stage.failed`, {
          ...context,
          stage,
          durationMs: Date.now() - startedAt,
          error,
        });
        throw error;
      }
    },
  };
}

export const logger = createLogger();
