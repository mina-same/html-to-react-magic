import { useState, useRef, useCallback, useEffect } from "react";
import {
  ArrowLeft,
  Save,
  Loader2,
  Captions,
  Type,
  Palette as PaletteIcon,
  Sparkles,
  CloudCheck,
} from "lucide-react";
import { type PlayerRef } from "@remotion/player";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import type { VideoProject, CaptionWord, CaptionStyle, CaptionGrouping } from "@/types/captions";
import type {
  TimelineDocument,
  CaptionStyle as TimelineCaptionStyle,
  Palette,
  TimelineEvent,
} from "@engine/timeline-schema";
import { resolveHighlightColor } from "@engine/timeline-schema";
import {
  updateCaptions,
  updateStyle,
  updateGrouping,
  getTimeline,
  saveTimeline,
} from "@/lib/caption-api";
import { VideoPreview } from "./VideoPreview";
import { CaptionList } from "./CaptionList";
import { CaptionStylePanel } from "./CaptionStylePanel";
import { SpecialWordsPanel } from "./SpecialWordsPanel";
import { RenderPanel } from "./RenderPanel";
import { TimelineTrackView } from "./TimelineTrackView";
import type { WordHighlight } from "./CaptionRow";

type Props = {
  initialProject: VideoProject;
  onBack: () => void;
};

const AUTOSAVE_DELAY = 1500;

const HIGHLIGHT_LABELS: Record<string, string> = {
  warning: "تحذير",
  success: "نجاح",
  money: "مال",
  emphasis: "تأكيد",
  accent: "ثانوي",
};

export function CaptionEditor({ initialProject, onBack }: Props) {
  const [project, setProject] = useState(initialProject);
  const [timeline, setTimeline] = useState<TimelineDocument | null | undefined>(undefined);
  const [activeCaptionId, setActiveCaptionId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const playerRef = useRef<PlayerRef>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingCaptionsRef = useRef<CaptionWord[] | null>(null);
  const pendingStyleRef = useRef<CaptionStyle | null>(null);
  const pendingGroupingRef = useRef<CaptionGrouping | null>(null);
  const pendingTimelineRef = useRef<TimelineDocument | null>(null);

  // Fetched once per project; edits below update this in place and PUT it back.
  useEffect(() => {
    let cancelled = false;
    setTimeline(undefined);
    getTimeline(project.id).then((t) => {
      if (!cancelled) setTimeline(t);
    });
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  // wordId -> highlight, so both the video preview and the الترجمات list can
  // mark the same "special" words without duplicating the resolution logic.
  const highlightsByWordId = (() => {
    if (!timeline) return undefined;
    const map = new Map<string, WordHighlight>();
    for (const event of timeline.events) {
      if (event.type !== "caption_highlight") continue;
      const color = resolveHighlightColor(event.style, timeline.style.palette, event.color);
      const label = HIGHLIGHT_LABELS[event.style] ?? event.style;
      for (const wordId of event.wordIds) map.set(wordId, { color, label });
    }
    return map;
  })();

  // Ref keeps handleTimeUpdate stable — re-rendering on every player frame
  // starves the main thread and makes the Player re-seek (audio repeats).
  const captionsRef = useRef(project.captions);
  captionsRef.current = project.captions;

  const handleTimeUpdate = useCallback((ms: number) => {
    let id: string | null = null;
    for (const w of captionsRef.current) {
      if (w.startMs > ms) break;
      if (ms >= w.startMs && ms <= w.endMs) {
        id = w.id;
        break;
      }
    }
    // Only re-render when the active word actually changes
    setActiveCaptionId((prev) => (prev === id ? prev : id));
  }, []);

  // Warn before leaving with unsaved changes
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (
        pendingCaptionsRef.current ||
        pendingStyleRef.current ||
        pendingGroupingRef.current ||
        pendingTimelineRef.current
      ) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  function scheduleAutosave() {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => void flushSave(), AUTOSAVE_DELAY);
  }

  async function flushSave() {
    if (
      !pendingCaptionsRef.current &&
      !pendingStyleRef.current &&
      !pendingGroupingRef.current &&
      !pendingTimelineRef.current
    ) {
      return;
    }
    setSaving(true);
    try {
      const saves: Promise<VideoProject>[] = [];
      if (pendingCaptionsRef.current) {
        saves.push(updateCaptions(project.id, pendingCaptionsRef.current));
        pendingCaptionsRef.current = null;
      }
      if (pendingStyleRef.current) {
        saves.push(updateStyle(project.id, pendingStyleRef.current));
        pendingStyleRef.current = null;
      }
      if (pendingGroupingRef.current) {
        saves.push(updateGrouping(project.id, pendingGroupingRef.current));
        pendingGroupingRef.current = null;
      }

      const timelineToSave = pendingTimelineRef.current;
      pendingTimelineRef.current = null;

      const [results] = await Promise.all([
        Promise.all(saves),
        timelineToSave
          ? saveTimeline(project.id, timelineToSave).then(setTimeline)
          : Promise.resolve(),
      ]);
      if (results.length > 0) setProject(results[results.length - 1]);
    } catch {
      toast.error("فشل الحفظ التلقائي");
    } finally {
      setSaving(false);
    }
  }

  const handleCaptionsChange = useCallback(
    (captions: CaptionWord[]) => {
      setProject((p) => ({ ...p, captions }));
      pendingCaptionsRef.current = captions;

      // The video preview and export render caption text from the
      // timeline's own "caption" event tokens, not from `project.captions`
      // — a word edit here has to be mirrored into the matching token (by
      // wordId) or it never reaches the actual video.
      setTimeline((t) => {
        if (!t) return t;
        const byId = new Map(captions.map((w) => [w.id, w]));
        let changed = false;
        const events = t.events.map((e) => {
          if (e.type !== "caption") return e;
          let eventChanged = false;
          const tokens = e.tokens.map((token) => {
            const word = token.wordId ? byId.get(token.wordId) : undefined;
            if (!word || token.text === word.text) return token;
            eventChanged = true;
            return { ...token, text: word.text };
          });
          if (!eventChanged) return e;
          changed = true;
          return { ...e, tokens, text: tokens.map((tok) => tok.text).join(" ") };
        });
        if (!changed) return t;
        const next: TimelineDocument = { ...t, events };
        pendingTimelineRef.current = next;
        return next;
      });

      scheduleAutosave();
    },
    [project.id],
  );

  const handleStyleChange = useCallback((style: CaptionStyle) => {
    setProject((p) => ({ ...p, captionStyle: style }));
    pendingStyleRef.current = style;

    // Once a project has a timeline, the preview and the export both render
    // from `timeline.style.caption` / the `video_source` event's `fit` —
    // not from `project.captionStyle` — so style edits have to be mirrored
    // into the timeline too, or they stop reaching the video entirely.
    setTimeline((t) => {
      if (!t) return t;
      const { videoFit, ...captionFields } = style;
      const next: TimelineDocument = {
        ...t,
        style: {
          ...t.style,
          caption: { ...t.style.caption, ...captionFields },
        },
        events: t.events.map((e) => (e.type === "video_source" ? { ...e, fit: videoFit } : e)),
      };
      pendingTimelineRef.current = next;
      return next;
    });

    scheduleAutosave();
  }, []);

  const handleGroupingChange = useCallback(
    (grouping: CaptionGrouping) => {
      setProject((p) => ({ ...p, captionGrouping: grouping }));
      pendingGroupingRef.current = grouping;
      scheduleAutosave();
    },
    [project.id],
  );

  const handleHighlightSettingsChange = useCallback(
    (patch: { caption?: Partial<TimelineCaptionStyle>; palette?: Partial<Palette> }) => {
      setTimeline((t) => {
        if (!t) return t;
        const next: TimelineDocument = {
          ...t,
          style: {
            ...t.style,
            caption: patch.caption ? { ...t.style.caption, ...patch.caption } : t.style.caption,
            palette: patch.palette ? { ...t.style.palette, ...patch.palette } : t.style.palette,
          },
        };
        pendingTimelineRef.current = next;
        return next;
      });
      scheduleAutosave();
    },
    [],
  );

  const handleSeek = useCallback(
    (ms: number) => {
      const player = playerRef.current;
      if (!player) return;
      const frame = Math.floor((ms / 1000) * project.fps);
      player.seekTo(frame);
    },
    [project.fps],
  );

  // Drag-reposition / layout toggle on a stock media clip in the timeline.
  const handleTimelineEventChange = useCallback((updated: TimelineEvent) => {
    setTimeline((t) => {
      if (!t) return t;
      const next: TimelineDocument = {
        ...t,
        events: t.events.map((e) => (e.id === updated.id ? updated : e)),
      };
      pendingTimelineRef.current = next;
      return next;
    });
    scheduleAutosave();
  }, []);

  // Inserts a brand-new event — an uploaded image/video or a picked icon —
  // rather than patching an existing one.
  const handleTimelineEventAdd = useCallback((added: TimelineEvent) => {
    setTimeline((t) => {
      if (!t) return t;
      const next: TimelineDocument = { ...t, events: [...t.events, added] };
      pendingTimelineRef.current = next;
      return next;
    });
    scheduleAutosave();
  }, []);

  const handleTimelineEventDelete = useCallback((eventId: string) => {
    setTimeline((t) => {
      if (!t) return t;
      const next: TimelineDocument = { ...t, events: t.events.filter((e) => e.id !== eventId) };
      pendingTimelineRef.current = next;
      return next;
    });
    scheduleAutosave();
  }, []);

  async function handleManualSave() {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    await flushSave();
    toast.success("تم الحفظ");
  }

  return (
    <div className="flex flex-col h-full bg-background" dir="ltr">
      {/* Header */}
      <header className="flex items-center justify-between gap-4 px-4 py-3 border-b shrink-0 bg-card/70 backdrop-blur-sm">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" className="shrink-0 rounded-full" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-green-mid text-primary-foreground shadow-sm">
              <Captions className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate font-bold text-sm">محرر الترجمة</h1>
              <p className="truncate text-[11px] text-muted-foreground tabular-nums">
                {project.width}×{project.height} · {Math.round(project.durationMs / 1000)}s
              </p>
            </div>
          </div>
          <div className="hidden sm:flex items-center">
            {saving ? (
              <span className="flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-700">
                <Loader2 className="h-3 w-3 animate-spin" />
                جارٍ الحفظ…
              </span>
            ) : (
              <span className="flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 text-[11px] font-medium text-secondary-foreground/70">
                <CloudCheck className="h-3 w-3" />
                محفوظ
              </span>
            )}
          </div>
        </div>
        <Button
          size="sm"
          className="shrink-0 rounded-full shadow-sm bg-gradient-to-r from-primary to-green-mid hover:opacity-90"
          onClick={handleManualSave}
          disabled={saving}
        >
          <Save className="mr-1.5 h-3.5 w-3.5" />
          حفظ
        </Button>
      </header>

      {/* Main layout */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left: Stage */}
        <div className="flex w-[22rem] shrink-0 flex-col gap-4 border-r bg-muted/20 p-4 overflow-y-auto">
          <div className="canvas-mat relative flex flex-1 min-h-[22rem] items-center justify-center overflow-hidden rounded-2xl border border-border/70 p-6">
            <VideoPreview
              project={project}
              timeline={timeline}
              onTimeUpdate={handleTimeUpdate}
              playerRef={playerRef}
            />
          </div>
          <RenderPanel project={project} />
        </div>

        {/* Right: Captions + Style */}
        <div className="flex flex-1 min-w-0 flex-col min-h-0">
          <Tabs defaultValue="captions" className="flex flex-col flex-1 min-h-0">
            <TabsList className="shrink-0 mx-4 mt-4 w-auto self-start rounded-full bg-muted p-1 h-auto">
              <TabsTrigger
                value="captions"
                className="gap-1.5 rounded-full px-3.5 py-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm"
              >
                <Type className="h-3.5 w-3.5" />
                الترجمات
                <span className="tabular-nums opacity-70">({project.captions.length})</span>
              </TabsTrigger>
              <TabsTrigger
                value="style"
                className="gap-1.5 rounded-full px-3.5 py-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm"
              >
                <PaletteIcon className="h-3.5 w-3.5" />
                التنسيق
              </TabsTrigger>
              <TabsTrigger
                value="special"
                disabled={!timeline}
                className="gap-1.5 rounded-full px-3.5 py-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm"
              >
                <Sparkles className="h-3.5 w-3.5" />
                الكلمات المميزة
              </TabsTrigger>
            </TabsList>

            <TabsContent value="captions" className="flex-1 min-h-0 mt-3 overflow-hidden">
              <CaptionList
                captions={project.captions}
                activeCaptionId={activeCaptionId}
                highlightsByWordId={highlightsByWordId}
                onChange={handleCaptionsChange}
                onSeek={handleSeek}
              />
            </TabsContent>

            <TabsContent value="style" className="flex-1 min-h-0 mt-3 overflow-hidden">
              <CaptionStylePanel
                style={project.captionStyle}
                grouping={project.captionGrouping}
                onStyleChange={handleStyleChange}
                onGroupingChange={handleGroupingChange}
              />
            </TabsContent>

            <TabsContent value="special" className="flex-1 min-h-0 mt-3 overflow-hidden">
              {timeline && (
                <SpecialWordsPanel
                  caption={timeline.style.caption}
                  palette={timeline.style.palette}
                  onChange={handleHighlightSettingsChange}
                />
              )}
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {timeline && (
        <div className="shrink-0 px-4 pt-1 pb-3 overflow-x-auto border-t">
          <TimelineTrackView
            projectId={project.id}
            timeline={timeline}
            playerRef={playerRef}
            onSeek={handleSeek}
            onEventChange={handleTimelineEventChange}
            onEventAdd={handleTimelineEventAdd}
            onEventDelete={handleTimelineEventDelete}
          />
        </div>
      )}
    </div>
  );
}
