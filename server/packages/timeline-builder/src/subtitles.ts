import { formatTimecode } from "@engine/shared";
import type { TimelineDocument } from "@engine/timeline-schema";

/**
 * Subtitle export.
 *
 * Derived from the timeline's caption events rather than re-grouped from the
 * transcript, so the sidecar file always matches the burned-in captions
 * exactly. Re-deriving was how the two used to drift apart.
 */

export function exportSRT(timeline: TimelineDocument): string {
  const captions = timeline.events
    .filter((event) => event.type === "caption" && event.enabled)
    .sort((a, b) => a.start - b.start);

  const blocks: string[] = [];
  let index = 1;

  for (const event of captions) {
    if (event.type !== "caption") continue;
    const text = event.text.trim();
    if (!text || event.end <= event.start) continue;
    blocks.push(`${index++}\n${srtTime(event.start)} --> ${srtTime(event.end)}\n${text}`);
  }

  return blocks.length > 0 ? blocks.join("\n\n") + "\n" : "";
}

export function exportVTT(timeline: TimelineDocument): string {
  const body = exportSRT(timeline)
    .replace(/,(\d{3})/g, ".$1")
    // WebVTT has no cue numbers; dropping them avoids ambiguity with cue text.
    .replace(/^\d+\n/gm, "");
  return `WEBVTT\n\n${body}`;
}

/** SRT uses a comma as the millisecond separator. */
function srtTime(seconds: number): string {
  return formatTimecode(seconds).replace(".", ",");
}
