/**
 * Time conversion and rounding.
 *
 * The timeline speaks seconds as floating-point values (§6.2), the existing
 * caption pipeline speaks milliseconds, and Remotion speaks frames. Every
 * conversion between those three lives here so rounding behaves identically
 * on the server and in the renderer — otherwise a frame-boundary difference
 * shows up as a one-frame caption flicker.
 */

/** Timeline timestamps are stored at millisecond precision (§8.1). */
export const TIME_PRECISION = 3;

export function roundTime(seconds: number): number {
  const factor = 10 ** TIME_PRECISION;
  return Math.round(seconds * factor) / factor;
}

export function msToSeconds(ms: number): number {
  return roundTime(ms / 1000);
}

export function secondsToMs(seconds: number): number {
  return Math.round(seconds * 1000);
}

/** Frame containing this timestamp. Used for event enter/exit boundaries. */
export function secondsToFrame(seconds: number, fps: number): number {
  return Math.round(seconds * fps);
}

export function frameToSeconds(frame: number, fps: number): number {
  return roundTime(frame / fps);
}

/** Frame count for a duration, never less than one frame. */
export function durationToFrames(durationSeconds: number, fps: number): number {
  return Math.max(1, Math.ceil(durationSeconds * fps));
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Whether two [start, end) ranges overlap by more than `toleranceSeconds`. */
export function rangesOverlap(
  a: { start: number; end: number },
  b: { start: number; end: number },
  toleranceSeconds = 0,
): boolean {
  const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  return overlap > toleranceSeconds;
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, seconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe % 1) * 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}
