import { Fragment, useEffect, useRef } from "react";
import type { ReactNode } from "react";
import type { PlayerRef } from "@remotion/player";
import {
  Sparkles,
  Image as ImageIcon,
  Film,
  Tag,
  MessageSquare,
  ArrowUpRight,
  Shapes,
  Hash,
  AlignCenter,
  BadgeCheck,
  Type,
  type LucideIcon,
} from "lucide-react";
import {
  resolveHighlightColor,
  type TimelineDocument,
  type TimelineEvent,
} from "@engine/timeline-schema";
import { IconGlyph } from "@/remotion/timeline/IconGlyph";

type Props = {
  timeline: TimelineDocument;
  playerRef: React.RefObject<PlayerRef | null>;
  onSeek: (ms: number) => void;
};

const OVERLAY_TYPES = new Set<TimelineEvent["type"]>([
  "icon",
  "emoji",
  "label",
  "callout",
  "arrow",
  "shape",
  "number",
  "full_screen_text",
  "brand_overlay",
]);

/** Fallback glyph for overlay types that don't carry a semantic icon concept. */
const OVERLAY_TYPE_ICON: Partial<Record<TimelineEvent["type"], LucideIcon>> = {
  label: Tag,
  callout: MessageSquare,
  arrow: ArrowUpRight,
  shape: Shapes,
  number: Hash,
  full_screen_text: AlignCenter,
  brand_overlay: BadgeCheck,
};

/** Renders what an overlay chip actually is — the real icon/emoji concept when
 * the event carries one, otherwise a type-appropriate lucide glyph — rather
 * than a blank colored rectangle. */
function OverlayGlyph({ event, timeline }: { event: TimelineEvent; timeline: TimelineDocument }) {
  if (event.type === "icon" || event.type === "emoji") {
    const packId = event.iconPack ?? (event.type === "emoji" ? "emoji" : timeline.style.iconPack);
    return <IconGlyph conceptId={event.assetId} packId={packId} size={13} color="#ffffff" />;
  }
  const Icon = OVERLAY_TYPE_ICON[event.type];
  return Icon ? <Icon className="h-3 w-3 text-white" strokeWidth={2.25} /> : null;
}

function fmt(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Greedily stacks overlapping events from the same group into separate lanes
 * (classic interval-scheduling layout) — so an icon and a photo that happen to
 * share a moment both stay visible as their own layer instead of one hiding
 * the other, while a group with no overlaps still renders as a single compact
 * lane rather than always reserving space for a worst case that rarely happens.
 */
function packLanes<T extends { start: number; end: number }>(events: T[]): T[][] {
  const sorted = [...events].sort((a, b) => a.start - b.start);
  const lanes: T[][] = [];
  for (const ev of sorted) {
    const lane = lanes.find((l) => l[l.length - 1].end <= ev.start);
    if (lane) lane.push(ev);
    else lanes.push([ev]);
  }
  return lanes;
}

type CaptionPhrase = { id: string; start: number; end: number; text: string };

/** Seconds of silence below which two adjacent words are treated as the same
 * spoken phrase. Word-level caption events sit back-to-back almost every
 * frame, so drawing one bar per word turns the track into an unreadable
 * barcode — merging near-adjacent words into phrase-length bars (with the
 * transcript text on top) makes the lane read like an actual audio/caption
 * track instead of a tick pattern. */
const CAPTION_MERGE_GAP = 0.12;

function mergeCaptionPhrases(events: TimelineEvent[]): CaptionPhrase[] {
  const words = events
    .filter((e): e is Extract<TimelineEvent, { type: "caption" }> => e.type === "caption")
    .sort((a, b) => a.start - b.start);
  const phrases: CaptionPhrase[] = [];
  for (const w of words) {
    const last = phrases[phrases.length - 1];
    if (last && w.start - last.end <= CAPTION_MERGE_GAP) {
      last.end = Math.max(last.end, w.end);
      last.text += ` ${w.text}`;
    } else {
      phrases.push({ id: w.id, start: w.start, end: w.end, text: w.text });
    }
  }
  return phrases;
}

type Kind = "overlay" | "image" | "video";

const LANE_BG: Record<Kind, string> = {
  overlay: "bg-violet-500/10",
  image: "bg-blue-500/10",
  video: "bg-slate-500/10",
};

export function TimelineTrackView({ timeline, playerRef, onSeek }: Props) {
  const barsRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const duration = timeline.metadata.duration;

  // Moves the playhead by direct DOM mutation on every player frame, rather
  // than through React state — re-rendering this component 30x/second would
  // make the Player think its props changed and re-seek, repeating audio
  // (the same reason `VideoPreview`'s own frame subscription is throttled).
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const handler = ({ detail }: { detail: { frame: number } }) => {
      const seconds = detail.frame / timeline.metadata.fps;
      if (playheadRef.current) {
        playheadRef.current.style.left = `${Math.min(100, Math.max(0, (seconds / duration) * 100))}%`;
      }
    };
    player.addEventListener(
      "frameupdate",
      handler as Parameters<typeof player.addEventListener>[1],
    );
    return () => {
      player.removeEventListener(
        "frameupdate",
        handler as Parameters<typeof player.removeEventListener>[1],
      );
    };
  }, [playerRef, timeline.metadata.fps, duration]);

  const captions = timeline.events.filter((e) => e.type === "caption" && e.enabled);
  const highlights = timeline.events.filter((e) => e.type === "caption_highlight" && e.enabled);
  const icons = timeline.events.filter((e) => OVERLAY_TYPES.has(e.type) && e.enabled);
  const images = timeline.events.filter((e) => e.type === "image" && e.enabled);
  const videos = timeline.events.filter((e) => e.type === "video" && e.enabled);

  function pct(seconds: number): string {
    return `${Math.min(100, Math.max(0, (seconds / duration) * 100))}%`;
  }

  function handleClick(e: React.MouseEvent) {
    const el = barsRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    onSeek(fraction * duration * 1000);
  }

  function renderOverlayLane(lane: TimelineEvent[]) {
    return lane.map((ev) => (
      <div
        key={ev.id}
        className="absolute top-0.5 bottom-0.5 rounded-md bg-gradient-to-br from-violet-500 to-violet-600 flex items-center justify-center overflow-hidden shadow-sm"
        style={{ left: pct(ev.start), width: pct(ev.end - ev.start) }}
        title={`${ev.type} · ${fmt(ev.start)}–${fmt(ev.end)}`}
      >
        <OverlayGlyph event={ev} timeline={timeline} />
      </div>
    ));
  }

  function renderMediaLane(lane: TimelineEvent[]) {
    return lane.map((ev) => {
      if (ev.type !== "image" && ev.type !== "video") return null;
      return (
        <div
          key={ev.id}
          className="group absolute top-0.5 bottom-0.5 overflow-hidden rounded-md ring-1 ring-black/10 bg-slate-800"
          style={{ left: pct(ev.start), width: pct(ev.end - ev.start) }}
          title={`${ev.type === "image" ? "صورة" : "فيديو"} · ${fmt(ev.start)}–${fmt(ev.end)}`}
        >
          {ev.type === "image" ? (
            <img
              src={ev.asset.localUrl}
              alt=""
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <video
              src={ev.asset.localUrl}
              className="h-full w-full object-cover"
              muted
              playsInline
              preload="metadata"
            />
          )}
          <div className="absolute inset-0 bg-black/10 transition-colors group-hover:bg-black/0" />
          <span className="absolute bottom-0.5 right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded bg-black/55 text-white">
            {ev.type === "image" ? <ImageIcon className="h-2 w-2" /> : <Film className="h-2 w-2" />}
          </span>
        </div>
      );
    });
  }

  // Flattened, top-to-bottom stack of rows: captions read as the "hero" layer
  // on top (with its highlight sub-track directly beneath it), then icons,
  // images, and video underneath as their own tracks — like a Premiere/After
  // Effects layer stack — instead of one crowded "media" lane. Every row gets
  // an explicit grid row/column below (not CSS auto-flow) because the
  // click-catcher spans a fixed column across many rows via inline
  // `gridRow`/`gridColumn`, and mixing that with auto-placed siblings makes
  // the grid's placement algorithm reserve those cells first and shove the
  // auto-flowed label/bar pairs into the wrong column.
  const rows: Array<{
    key: string;
    label: ReactNode;
    bg: string;
    heightClass: string;
    content: ReactNode;
  }> = [];

  if (captions.length > 0) {
    const phrases = mergeCaptionPhrases(captions);
    rows.push({
      key: "caption",
      label: (
        <>
          الترجمة
          <Type className="h-3 w-3 shrink-0 opacity-70" />
        </>
      ),
      bg: "bg-primary/10",
      heightClass: "h-8",
      content: phrases.map((p) => (
        <div
          key={p.id}
          className="absolute top-0.5 bottom-0.5 flex items-center overflow-hidden rounded-md bg-primary/25 px-1.5 ring-1 ring-primary/20"
          style={{ left: pct(p.start), width: pct(p.end - p.start) }}
          title={p.text}
        >
          <span className="truncate text-[9px] font-semibold leading-none text-primary-foreground/90">
            {p.text}
          </span>
        </div>
      )),
    });

    if (highlights.length > 0) {
      rows.push({
        key: "highlights",
        label: (
          <>
            مميزة
            <Sparkles className="h-2.5 w-2.5 shrink-0 text-gold" />
          </>
        ),
        bg: "",
        heightClass: "h-1.5",
        content: highlights.map((ev) => {
          if (ev.type !== "caption_highlight") return null;
          const color = resolveHighlightColor(ev.style, timeline.style.palette, ev.color);
          return (
            <div
              key={ev.id}
              className="absolute top-0 bottom-0 rounded-full"
              style={{ left: pct(ev.start), width: pct(ev.end - ev.start), backgroundColor: color }}
              title={`${ev.style} · ${fmt(ev.start)}–${fmt(ev.end)}`}
            />
          );
        }),
      });
    }
  }

  const mediaGroups: Array<{
    key: string;
    label: string;
    icon: LucideIcon;
    kind: Kind;
    events: TimelineEvent[];
  }> = [
    { key: "overlay", label: "الأيقونات", icon: Sparkles, kind: "overlay", events: icons },
    { key: "image", label: "الصور", icon: ImageIcon, kind: "image", events: images },
    { key: "video", label: "الفيديو", icon: Film, kind: "video", events: videos },
  ];

  for (const group of mediaGroups) {
    if (group.events.length === 0) continue;
    const lanes = packLanes(group.events);
    lanes.forEach((lane, laneIndex) => {
      rows.push({
        key: `${group.key}-${laneIndex}`,
        label:
          laneIndex === 0 ? (
            <>
              {group.label}
              <group.icon className="h-3 w-3 shrink-0 opacity-70" />
            </>
          ) : null,
        bg: LANE_BG[group.kind],
        heightClass: "h-6",
        content: group.kind === "overlay" ? renderOverlayLane(lane) : renderMediaLane(lane),
      });
    });
  }

  if (rows.length === 0) return null;

  return (
    <div className="rounded-2xl border bg-card p-3.5 shadow-sm" dir="ltr">
      <div className="grid gap-y-1 items-center" style={{ gridTemplateColumns: "72px 1fr" }}>
        <span style={{ gridRow: 1, gridColumn: 1 }} />
        <div
          className="flex items-center justify-between text-[10px] font-medium text-muted-foreground px-0.5 pb-1 tabular-nums"
          style={{ gridRow: 1, gridColumn: 2 }}
        >
          <span>0:00</span>
          <span>{fmt(duration)}</span>
        </div>

        {rows.map((row, i) => (
          <Fragment key={row.key}>
            <span
              className="flex items-center justify-end gap-1.5 text-[10px] font-medium text-muted-foreground pr-2"
              dir="rtl"
              style={{ gridRow: i + 2, gridColumn: 1 }}
            >
              {row.label}
            </span>
            <div
              className={`relative overflow-hidden rounded-lg ${row.bg} ${row.heightClass}`}
              style={{ gridRow: i + 2, gridColumn: 2 }}
            >
              {row.content}
            </div>
          </Fragment>
        ))}

        {/* Click-catcher + playhead, aligned exactly with the bar column via grid placement */}
        <div
          ref={barsRef}
          onClick={handleClick}
          className="relative cursor-pointer"
          style={{
            gridColumn: 2,
            gridRow: `2 / ${rows.length + 2}`,
            alignSelf: "stretch",
          }}
        >
          <div
            ref={playheadRef}
            className="absolute top-0 bottom-0 w-0.5 -ml-px bg-primary pointer-events-none rounded-full shadow-[0_0_6px_rgba(0,0,0,0.25)]"
            style={{ left: "0%" }}
          >
            <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-primary" />
          </div>
        </div>
      </div>
    </div>
  );
}
