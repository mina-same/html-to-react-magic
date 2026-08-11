/**
 * Identifier helpers shared by the API, the AI engine and the renderer.
 *
 * Two flavours exist on purpose:
 *  - `newId` for things that are genuinely new (a project, a job, an AI run).
 *  - `sequentialId` for anything that must be reproducible across runs, which
 *    is most of the pipeline. §2.1 requires the same input to always produce
 *    the same timeline, and random IDs would break that immediately.
 */

export type IdPrefix =
  | "project"
  | "timeline"
  | "event"
  | "track"
  | "transcript"
  | "word"
  | "sentence"
  | "run"
  | "job"
  | "asset";

// `crypto` is global in Node 19+ and in the browser/renderer bundle. It is
// typed structurally rather than as the DOM `Crypto` interface so this module
// compiles under the server's Node-only lib set as well as the browser's.
type RandomSource = { getRandomValues<T extends Uint8Array>(array: T): T };

function randomHex(length: number): string {
  const cryptoRef = (globalThis as { crypto?: RandomSource }).crypto;
  if (cryptoRef?.getRandomValues) {
    const bytes = new Uint8Array(Math.ceil(length / 2));
    cryptoRef.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
      .join("")
      .slice(0, length);
  }
  let out = "";
  while (out.length < length) out += Math.random().toString(16).slice(2);
  return out.slice(0, length);
}

export function newId(prefix: IdPrefix): string {
  return `${prefix}_${randomHex(16)}`;
}

/** Reproducible ID, e.g. `sentence_0003`. */
export function sequentialId(prefix: IdPrefix, index: number, width = 4): string {
  return `${prefix}_${String(index).padStart(width, "0")}`;
}

export function hasPrefix(id: string, prefix: IdPrefix): boolean {
  return id.startsWith(`${prefix}_`);
}
