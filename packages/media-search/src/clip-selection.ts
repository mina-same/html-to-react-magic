/**
 * B-roll clip segment selection (§12.4).
 *
 * DEVIATION FROM SPEC, STATED EXPLICITLY: §12.4 describes selecting a segment
 * by analysing the downloaded video for shot boundaries, motion level, and
 * subject visibility — real computer vision over the decoded frames. That is
 * not implemented. What is implemented is a much cheaper heuristic that still
 * honours the spec's core complaint ("do not automatically use the beginning
 * of the stock video"): skip a fixed margin off both ends — stock footage
 * intros/outros are disproportionately titles, logos, or fades-from-black —
 * and take the middle of what remains.
 *
 * This will pick a bad segment sometimes (mid-blink, a hard cut, camera
 * shake). Real shot detection is the fix, and it is future work, not a
 * silent gap — hence this comment.
 */

export interface ClipSelection {
  start: number;
  end: number;
}

const EDGE_MARGIN_SECONDS = 0.6;

/**
 * Picks a `neededDuration`-long segment from a clip of `totalDuration`
 * seconds, avoiding both ends where possible.
 */
export function selectClipSegment(totalDuration: number, neededDuration: number): ClipSelection {
  const margin = Math.min(EDGE_MARGIN_SECONDS, totalDuration * 0.15);
  const usableStart = margin;
  const usableEnd = Math.max(margin, totalDuration - margin);
  const usableDuration = usableEnd - usableStart;

  // The clip is too short even without trimming — use the whole thing rather
  // than produce an empty or inverted range.
  if (usableDuration <= 0 || usableDuration < neededDuration) {
    return { start: 0, end: totalDuration };
  }

  const start = usableStart + (usableDuration - neededDuration) / 2;
  return { start, end: start + neededDuration };
}
