import { CURRENT_SCHEMA_VERSION, TimelineDocumentSchema, type TimelineDocument } from "./timeline.js";

/**
 * Timeline schema migrations (§27: "existing timelines still render").
 *
 * A timeline is a durable artefact — a project saved months ago must still
 * render after the schema evolves. Every breaking change bumps
 * `CURRENT_SCHEMA_VERSION` and adds a step here; stored documents are upgraded
 * on read, never rewritten in place by a background job.
 */

export interface Migration {
  from: string;
  to: string;
  /** Receives a loosely typed document because it predates the current schema. */
  migrate(document: Record<string, unknown>): Record<string, unknown>;
}

/**
 * Ordered migration chain. Empty at 1.0.0 — the first entry will read
 * `{ from: "1.0.0", to: "1.1.0", ... }`.
 */
export const MIGRATIONS: Migration[] = [];

export interface MigrationResult {
  document: Record<string, unknown>;
  applied: string[];
  /** True when the document's version is newer than this build understands. */
  fromFuture: boolean;
}

/** Upgrades a stored document to the current schema version. */
export function migrateTimeline(input: unknown): MigrationResult {
  if (!input || typeof input !== "object") {
    throw new Error("Timeline document must be an object");
  }

  let document = { ...(input as Record<string, unknown>) };
  const applied: string[] = [];
  let version = typeof document.schemaVersion === "string" ? document.schemaVersion : "0.0.0";

  // Each pass finds the migration starting at the current version, so the
  // chain is followed in order without assuming array position.
  let guard = 0;
  while (version !== CURRENT_SCHEMA_VERSION && guard++ < MIGRATIONS.length + 1) {
    const step = MIGRATIONS.find((m) => m.from === version);
    if (!step) break;
    document = step.migrate(document);
    document.schemaVersion = step.to;
    applied.push(`${step.from}→${step.to}`);
    version = step.to;
  }

  return {
    document,
    applied,
    fromFuture: compareVersions(version, CURRENT_SCHEMA_VERSION) > 0,
  };
}

/**
 * Loads a stored timeline: migrate, then parse. Parsing after migration is
 * what guarantees an upgraded document is actually valid.
 */
export function loadTimeline(input: unknown): {
  timeline: TimelineDocument;
  applied: string[];
} {
  const { document, applied, fromFuture } = migrateTimeline(input);
  if (fromFuture) {
    throw new Error(
      `Timeline schema version ${String(document.schemaVersion)} is newer than this build supports (${CURRENT_SCHEMA_VERSION}).`,
    );
  }
  if (document.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `No migration path from schema version ${String(document.schemaVersion)} to ${CURRENT_SCHEMA_VERSION}.`,
    );
  }
  return { timeline: TimelineDocumentSchema.parse(document), applied };
}

/** Numeric semver comparison; returns -1, 0 or 1. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}
