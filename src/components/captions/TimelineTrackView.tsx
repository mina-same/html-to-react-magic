import { Fragment, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { PlayerRef } from "@remotion/player";
import { toast } from "sonner";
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
  PanelTop,
  Maximize2,
  Upload,
  Loader2,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import {
  resolveHighlightColor,
  STANDARD_TRACKS,
  type TimelineDocument,
  type TimelineEvent,
  type Anchor,
  type ColorRole,
} from "@engine/timeline-schema";
import { ICON_CATALOG } from "@engine/asset-library";
import { IconGlyph } from "@/remotion/timeline/IconGlyph";
import { uploadTimelineMedia } from "@/lib/caption-api";

type Props = {
  projectId: string;
  timeline: TimelineDocument;
  playerRef: React.RefObject<PlayerRef | null>;
  onSeek: (ms: number) => void;
  /** Commits an edited event (drag reposition, layout toggle) back into the timeline. */
  onEventChange: (event: TimelineEvent) => void;
  /** Inserts a brand-new event — an uploaded image/video or a picked icon. */
  onEventAdd: (event: TimelineEvent) => void;
  /** Removes an event entirely — a user-added or AI-planned icon/image/video. */
  onEventDelete: (eventId: string) => void;
};

/** Arabic labels for the icon catalogue (`@engine/asset-library`'s `ICON_CATALOG`
 * only carries English) — keeps the picker consistent with the rest of the RTL UI. */
const ICON_LABELS_AR: Record<string, string> = {
  warning: "تحذير",
  money: "مال",
  growth: "نمو",
  hot: "رائج",
  think: "تفكير",
  time: "وقت",
  date: "تاريخ",
  increase: "زيادة",
  decrease: "نقصان",
  correct: "صحيح",
  wrong: "خطأ",
  goal: "هدف",
  idea: "فكرة",
  people: "أشخاص",
  phone: "هاتف",
  quality: "جودة",
  care: "عناية",
  question: "سؤال",
  steps: "خطوات",
  secure: "أمان",
  attention: "انتباه",
  follow: "متابعة",
};

/** Stock media (Pexels) events — the only ones a user can drag/re-layout. */
type MediaEvent = Extract<TimelineEvent, { type: "image" | "video" }>;

/** Icon/emoji overlays — the only overlay events with a single-point screen anchor. */
type IconLikeEvent = Extract<TimelineEvent, { type: "icon" | "emoji" }>;

/** 3×3 grid, row-major — mirrors how the position reads visually on the canvas. */
const ANCHOR_GRID: Anchor[] = [
  "top-left",
  "top-center",
  "top-right",
  "center-left",
  "center",
  "center-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
];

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

/** The schema rejects timestamps with more than 3 decimal places — raw
 * pixel-delta math during a drag produces many more than that, so every
 * computed start/end must be rounded before it's sent to the server. */
function roundTime(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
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

export function TimelineTrackView({
  projectId,
  timeline,
  playerRef,
  onSeek,
  onEventChange,
  onEventAdd,
  onEventDelete,
}: Props) {
  const barsRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const duration = timeline.metadata.duration;
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  // Live position while a clip is being dragged — kept out of the shared
  // timeline/Player state so every pointermove doesn't re-render (and
  // re-seek) the video preview; only the final position is committed.
  const [dragPreview, setDragPreview] = useState<{ id: string; start: number; end: number } | null>(
    null,
  );
  const [uploading, setUploading] = useState(false);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);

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

  // `barsRef` sits behind every row (pointer-events-none — see the overlay
  // below) purely so every row shares one width measurement for both seeking
  // and drag math; it no longer receives clicks itself, since a full-height
  // overlay on top of the rows would swallow pointerdown before a media bar
  // ever saw it.
  function seekFromClientX(clientX: number) {
    const el = barsRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onSeek(fraction * duration * 1000);
  }

  function handleRowClick(e: React.MouseEvent) {
    setSelectedEventId(null);
    seekFromClientX(e.clientX);
  }

  /** Drag any clip (media or icon) horizontally to change when it appears —
   * moving both `start`/`end` together (duration stays fixed) so "when" and
   * "how long" stay independent controls. Position updates live via
   * `dragPreview` during the drag and only reaches the shared timeline once,
   * on release. */
  function beginEventDrag(ev: TimelineEvent, e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    setSelectedEventId(ev.id);
    const track = barsRef.current;
    if (!track) return;
    const trackWidth = track.getBoundingClientRect().width;
    const startX = e.clientX;
    const span = ev.end - ev.start;
    let latest = { start: ev.start, end: ev.end };
    let moved = false;

    function onMove(moveEvent: PointerEvent) {
      if (Math.abs(moveEvent.clientX - startX) > 2) moved = true;
      const deltaSeconds = ((moveEvent.clientX - startX) / trackWidth) * duration;
      const newStart = roundTime(Math.max(0, Math.min(ev.start + deltaSeconds, duration - span)));
      latest = { start: newStart, end: roundTime(newStart + span) };
      setDragPreview({ id: ev.id, ...latest });
    }
    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDragPreview(null);
      if (moved) {
        onEventChange({ ...ev, start: latest.start, end: latest.end });
      }
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function setMediaLayout(ev: MediaEvent, layout: "split_screen" | "full_screen") {
    onEventChange({ ...ev, layout } as TimelineEvent);
  }

  /** Lookup for which edge(s) each anchor is flush against — feeds the safe
   * offset math below without parsing the anchor string. */
  const ANCHOR_EDGES: Record<
    Anchor,
    { x: "left" | "center" | "right"; y: "top" | "center" | "bottom" }
  > = {
    "top-left": { x: "left", y: "top" },
    "top-center": { x: "center", y: "top" },
    "top-right": { x: "right", y: "top" },
    "center-left": { x: "left", y: "center" },
    center: { x: "center", y: "center" },
    "center-right": { x: "right", y: "center" },
    "bottom-left": { x: "left", y: "bottom" },
    "bottom-center": { x: "center", y: "bottom" },
    "bottom-right": { x: "right", y: "bottom" },
  };

  /** An anchor flush against an edge (e.g. "top-left") places the box's edge
   * exactly at the composition's true edge with a bare offset of 0 — which
   * the validator always rejects, since every edge sits inside a safe-zone
   * margin reserved for platform UI (§8.2). Nudging the offset in by the
   * safe-zone inset (plus a little breathing room) keeps every anchor choice
   * on the 3×3 grid actually savable. Computed from the project's own
   * `safeZones`/aspect ratio rather than a hardcoded 9:16 assumption, so it
   * stays correct for any composition size. */
  function safeOffsetFor(anchor: Anchor): { offsetX: number; offsetY: number } {
    const { safeZones } = timeline.style;
    const { width, height } = timeline.metadata;
    const MARGIN = 24;
    const edges = ANCHOR_EDGES[anchor];
    const offsetX =
      edges.x === "left"
        ? (safeZones.left / 100) * 1080 + MARGIN
        : edges.x === "right"
          ? -((safeZones.right / 100) * 1080 + MARGIN)
          : 0;
    const offsetY =
      edges.y === "top"
        ? (safeZones.top / 100) * 1080 * (height / width) + MARGIN
        : edges.y === "bottom"
          ? -((safeZones.bottom / 100) * 1080 * (height / width) + MARGIN)
          : 0;
    return { offsetX, offsetY };
  }

  function setIconAnchor(ev: IconLikeEvent, anchor: Anchor) {
    onEventChange({
      ...ev,
      position: { anchor, ...safeOffsetFor(anchor) },
    } as TimelineEvent);
  }

  /** Only the "icon" type (not "emoji", which draws its own fixed colours)
   * carries a `colorRole`. Picking a role clears any one-off `color`
   * override so the palette swatch takes visible effect immediately. */
  function setIconColorRole(ev: Extract<TimelineEvent, { type: "icon" }>, colorRole: ColorRole) {
    onEventChange({ ...ev, colorRole, color: undefined });
  }

  function deleteSelectedEvent(eventId: string) {
    onEventDelete(eventId);
    setSelectedEventId(null);
  }

  function newEventId(): string {
    return `event_${crypto.randomUUID()}`;
  }

  /** A new clip starts at the current playhead — not always at 0 — so it lands
   * where the user was actually looking when they clicked "add", clamped so
   * it never runs past the end of the video. */
  function insertionWindow(clipLen: number): { start: number; end: number } {
    const frame = playerRef.current?.getCurrentFrame() ?? 0;
    const playheadSeconds = frame / timeline.metadata.fps;
    const boundedLen = Math.min(clipLen, Math.max(0.5, duration));
    const start =
      Math.round(Math.max(0, Math.min(playheadSeconds, duration - boundedLen)) * 100) / 100;
    return { start, end: Math.round((start + boundedLen) * 100) / 100 };
  }

  async function handleMediaFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const kind = file.type.startsWith("video/") ? "video" : "image";
    setUploading(true);
    try {
      const { asset, durationMs } = await uploadTimelineMedia(projectId, kind, file);
      const id = newEventId();

      if (kind === "image") {
        const { start, end } = insertionWindow(3);
        onEventAdd({
          id,
          type: "image",
          start,
          end,
          trackId: STANDARD_TRACKS.visualMedia,
          zIndex: 20,
          generatedBy: "user",
          enabled: true,
          asset,
          layout: "split_screen",
          animation: { enter: "fade", exit: "fade" },
        });
      } else {
        const videoLenSec = Math.max(0.5, (durationMs ?? 5000) / 1000);
        const { start, end } = insertionWindow(Math.min(3, videoLenSec));
        onEventAdd({
          id,
          type: "video",
          start,
          end,
          trackId: STANDARD_TRACKS.visualMedia,
          zIndex: 20,
          generatedBy: "user",
          enabled: true,
          asset,
          layout: "split_screen",
          animation: { enter: "fade", exit: "fade" },
          clipStart: 0,
          clipEnd: Math.round((end - start) * 100) / 100,
          stockAudioVolume: 0,
        });
      }
      setSelectedEventId(id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "فشل رفع الملف");
    } finally {
      setUploading(false);
    }
  }

  function addIconEvent(conceptId: string) {
    const { start, end } = insertionWindow(2);
    const id = newEventId();
    onEventAdd({
      id,
      type: "icon",
      start,
      end,
      trackId: STANDARD_TRACKS.overlays,
      zIndex: 30,
      generatedBy: "user",
      enabled: true,
      assetId: conceptId,
      animation: { preset: "pop" },
      position: { anchor: "center", offsetX: 0, offsetY: 0 },
      size: { width: 150, height: 150 },
      colorRole: "accent",
    });
    setSelectedEventId(id);
    setIconPickerOpen(false);
  }

  /** A clip shorter than this reads as an accidental flicker, not an intentional cut. */
  const MIN_MEDIA_DURATION = 0.3;

  /** Drags just the start or end edge — shortening/extending the clip (crop)
   * instead of moving it. The other edge stays put. */
  function beginMediaResize(ev: MediaEvent, edge: "start" | "end", e: React.PointerEvent) {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.preventDefault();
    setSelectedEventId(ev.id);
    const track = barsRef.current;
    if (!track) return;
    const trackWidth = track.getBoundingClientRect().width;
    const startX = e.clientX;
    let latest = { start: ev.start, end: ev.end };

    function onMove(moveEvent: PointerEvent) {
      const deltaSeconds = ((moveEvent.clientX - startX) / trackWidth) * duration;
      if (edge === "start") {
        const newStart = roundTime(
          Math.max(0, Math.min(ev.start + deltaSeconds, ev.end - MIN_MEDIA_DURATION)),
        );
        latest = { start: newStart, end: ev.end };
      } else {
        const newEnd = roundTime(
          Math.min(duration, Math.max(ev.end + deltaSeconds, ev.start + MIN_MEDIA_DURATION)),
        );
        latest = { start: ev.start, end: newEnd };
      }
      setDragPreview({ id: ev.id, ...latest });
    }
    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDragPreview(null);
      onEventChange({ ...ev, start: latest.start, end: latest.end });
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function renderOverlayLane(lane: TimelineEvent[]) {
    return lane.map((ev) => {
      const selectable = ev.type === "icon" || ev.type === "emoji";
      const selected = selectable && selectedEventId === ev.id;
      const preview = selectable && dragPreview && dragPreview.id === ev.id ? dragPreview : null;
      const start = preview ? preview.start : ev.start;
      const end = preview ? preview.end : ev.end;
      return (
        <div
          key={ev.id}
          className={`absolute top-0.5 bottom-0.5 flex items-center justify-center overflow-hidden rounded-md bg-gradient-to-br from-violet-500 to-violet-600 shadow-sm ${
            selectable ? "cursor-grab active:cursor-grabbing" : ""
          } ${selected ? "ring-2 ring-primary" : ""}`}
          style={{ left: pct(start), width: pct(end - start) }}
          title={
            selectable
              ? `${ev.type} · ${fmt(start)}–${fmt(end)} · اسحب لتغيير التوقيت`
              : `${ev.type} · ${fmt(start)}–${fmt(end)}`
          }
          onPointerDown={selectable ? (e) => beginEventDrag(ev, e) : undefined}
          onClick={selectable ? (e) => e.stopPropagation() : undefined}
        >
          <OverlayGlyph event={ev} timeline={timeline} />
        </div>
      );
    });
  }

  function renderMediaLane(lane: TimelineEvent[]) {
    return lane.map((ev) => {
      if (ev.type !== "image" && ev.type !== "video") return null;
      const preview = dragPreview && dragPreview.id === ev.id ? dragPreview : null;
      const start = preview ? preview.start : ev.start;
      const end = preview ? preview.end : ev.end;
      const selected = selectedEventId === ev.id;
      return (
        <div
          key={ev.id}
          className={`group absolute top-0.5 bottom-0.5 cursor-grab overflow-hidden rounded-md bg-slate-800 ring-1 transition-shadow active:cursor-grabbing ${
            selected ? "ring-2 ring-primary" : "ring-black/10"
          }`}
          style={{ left: pct(start), width: pct(end - start) }}
          title={`${ev.type === "image" ? "صورة" : "فيديو"} · ${fmt(start)}–${fmt(end)} · اسحب لتغيير التوقيت`}
          onPointerDown={(e) => beginEventDrag(ev, e)}
          onClick={(e) => e.stopPropagation()}
        >
          {ev.type === "image" ? (
            <img
              src={ev.asset.localUrl}
              alt=""
              draggable={false}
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

          {/* Trim handles — only once selected, so an ordinary click/drag on
           * an unselected clip always moves it rather than accidentally
           * cropping a 6px edge. */}
          {selected && (
            <>
              <div
                className="absolute inset-y-0 left-0 flex w-2.5 cursor-ew-resize items-center justify-center bg-gradient-to-r from-black/40 to-transparent"
                onPointerDown={(e) => beginMediaResize(ev, "start", e)}
                title="اسحب لتقصير بداية المقطع"
              >
                <span className="h-3 w-0.5 rounded-full bg-white/80" />
              </div>
              <div
                className="absolute inset-y-0 right-0 flex w-2.5 cursor-ew-resize items-center justify-center bg-gradient-to-l from-black/40 to-transparent"
                onPointerDown={(e) => beginMediaResize(ev, "end", e)}
                title="اسحب لتقصير نهاية المقطع"
              >
                <span className="h-3 w-0.5 rounded-full bg-white/80" />
              </div>
            </>
          )}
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

  const selectedMedia: MediaEvent | null =
    [...images, ...videos].find(
      (e): e is MediaEvent =>
        (e.type === "image" || e.type === "video") && e.id === selectedEventId,
    ) ?? null;

  const selectedIcon: IconLikeEvent | null =
    icons.find(
      (e): e is IconLikeEvent =>
        (e.type === "icon" || e.type === "emoji") && e.id === selectedEventId,
    ) ?? null;

  return (
    <div className="rounded-2xl border bg-card p-3.5 shadow-sm" dir="ltr">
      <div className="mb-2 flex items-center justify-between gap-2" dir="rtl">
        <span className="text-[11px] font-semibold text-muted-foreground">الخط الزمني</span>
        <div className="flex items-center gap-1.5">
          <input
            ref={mediaInputRef}
            type="file"
            accept="image/*,video/*"
            className="hidden"
            onChange={handleMediaFileChange}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => mediaInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted disabled:opacity-60"
          >
            {uploading ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Upload className="h-3 w-3" />
            )}
            أضف صورة/فيديو
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setIconPickerOpen((v) => !v)}
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-muted ${
                iconPickerOpen ? "bg-muted text-foreground" : "text-muted-foreground"
              }`}
            >
              <Sparkles className="h-3 w-3" />
              أضف أيقونة
            </button>
            {iconPickerOpen && (
              <div className="absolute left-0 top-[calc(100%+6px)] z-10 grid w-64 grid-cols-5 gap-1 rounded-xl border bg-card p-2 shadow-lg">
                {ICON_CATALOG.map((concept) => (
                  <button
                    key={concept.id}
                    type="button"
                    title={ICON_LABELS_AR[concept.id] ?? concept.label}
                    onClick={() => addIconEvent(concept.id)}
                    className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted transition-colors hover:bg-primary hover:text-primary-foreground"
                  >
                    <IconGlyph
                      conceptId={concept.id}
                      packId="outline"
                      size={16}
                      color="currentColor"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {rows.length > 0 && (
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
                className={`relative cursor-pointer overflow-hidden rounded-lg ${row.bg} ${row.heightClass}`}
                style={{ gridRow: i + 2, gridColumn: 2 }}
                onClick={handleRowClick}
              >
                {row.content}
              </div>
            </Fragment>
          ))}

          {/* Playhead overlay — pointer-events-none so it never blocks clicks/drags
           * on the rows underneath; `barsRef` stays here only to measure the
           * shared track width for seeking and drag math. */}
          <div
            ref={barsRef}
            className="relative pointer-events-none"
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
      )}

      {selectedMedia &&
        (() => {
          const t =
            dragPreview && dragPreview.id === selectedMedia.id ? dragPreview : selectedMedia;
          return (
            <div
              className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 px-3 py-2"
              dir="rtl"
            >
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                {selectedMedia.type === "image" ? (
                  <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Film className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="tabular-nums" dir="ltr">
                  {fmt(t.start)}–{fmt(t.end)} ({(t.end - t.start).toFixed(1)}s)
                </span>
                <span className="hidden text-muted-foreground/70 sm:inline">
                  اسحب المقطع لتغيير توقيته، أو اسحب طرفيه لتقصيره
                </span>
              </div>

              <div className="flex items-center gap-1 rounded-full bg-background p-1 shadow-sm">
                <button
                  type="button"
                  onClick={() => setMediaLayout(selectedMedia, "split_screen")}
                  className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    selectedMedia.layout === "split_screen"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <PanelTop className="h-3.5 w-3.5" />
                  أعلى الشاشة
                </button>
                <button
                  type="button"
                  onClick={() => setMediaLayout(selectedMedia, "full_screen")}
                  className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    selectedMedia.layout === "full_screen"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  الشاشة الكاملة
                </button>
                <button
                  type="button"
                  onClick={() => deleteSelectedEvent(selectedMedia.id)}
                  title="حذف المقطع"
                  className="flex items-center justify-center rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })()}

      {selectedIcon &&
        (() => {
          const t = dragPreview && dragPreview.id === selectedIcon.id ? dragPreview : selectedIcon;
          return (
            <div
              className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 px-3 py-2"
              dir="rtl"
            >
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="tabular-nums" dir="ltr">
                  {fmt(t.start)}–{fmt(t.end)}
                </span>
                <span className="hidden text-muted-foreground/70 sm:inline">
                  اسحب لتغيير التوقيت، واختر موضعها على الشاشة
                </span>
              </div>

              <div className="flex items-center gap-3">
                {/* 3×3 mini-map mirroring the video frame — click a cell to
                 * anchor the icon there, e.g. top-right vs bottom-center. */}
                <div
                  className="grid grid-cols-3 gap-1 rounded-lg bg-background p-1 shadow-sm"
                  style={{ width: 72, height: 72 }}
                >
                  {ANCHOR_GRID.map((anchor) => (
                    <button
                      key={anchor}
                      type="button"
                      onClick={() => setIconAnchor(selectedIcon, anchor)}
                      title={anchor}
                      className={`rounded transition-colors ${
                        selectedIcon.position.anchor === anchor
                          ? "bg-primary"
                          : "bg-muted hover:bg-muted-foreground/20"
                      }`}
                    />
                  ))}
                </div>

                {/* Emoji draws its own fixed colours — only "icon" has a
                 * paletted colorRole to pick. */}
                {selectedIcon.type === "icon" && (
                  <div className="flex items-center gap-1 rounded-full bg-background p-1 shadow-sm">
                    {(["primary", "secondary", "accent", "neutral"] as const).map((role) => (
                      <button
                        key={role}
                        type="button"
                        title={role}
                        onClick={() => setIconColorRole(selectedIcon, role)}
                        className={`h-6 w-6 rounded-full ring-2 transition-shadow ${
                          !selectedIcon.color && selectedIcon.colorRole === role
                            ? "ring-primary"
                            : "ring-transparent"
                        }`}
                        style={{ backgroundColor: timeline.style.palette[role] }}
                      />
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => deleteSelectedEvent(selectedIcon.id)}
                  title="حذف الأيقونة"
                  className="flex items-center justify-center rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })()}
    </div>
  );
}
