import { useRef, useEffect } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { Loader2 } from "lucide-react";
import { CaptionedVideo } from "@/remotion/compositions/CaptionedVideo";
import { TimelineVideo } from "@/remotion/compositions/TimelineVideo";
import type { TimelineDocument } from "@engine/timeline-schema";
import type { VideoProject } from "@/types/captions";
import { getVideoStreamUrl } from "@/lib/caption-api";

type Props = {
  project: VideoProject;
  /**
   * The timeline — not `project.captions` — is what the export renders from
   * (captions, AI highlights, icons, numbers). Owned by the parent so style
   * panel edits (palette, highlight theme) reflect here immediately instead
   * of round-tripping through a refetch. `undefined` = loading, `null` = no
   * timeline yet (a pre-migration project), object = ready.
   */
  timeline: TimelineDocument | null | undefined;
  onTimeUpdate?: (ms: number) => void;
  playerRef?: React.RefObject<PlayerRef | null>;
};

export function VideoPreview({ project, timeline, onTimeUpdate, playerRef }: Props) {
  const internalRef = useRef<PlayerRef>(null);
  const ref = (playerRef ?? internalRef) as React.RefObject<PlayerRef>;

  // Subscribe to Remotion Player frame updates via its event emitter
  useEffect(() => {
    const player = ref.current;
    if (!player || !onTimeUpdate) return;

    const handler = ({ detail }: { detail: { frame: number } }) => {
      onTimeUpdate((detail.frame / project.fps) * 1000);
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
  }, [ref, onTimeUpdate, project.fps, timeline]);

  if (timeline === undefined) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex h-full w-full min-h-0 flex-col items-center gap-2.5">
      {/* Height-driven, not a fixed pixel size — Remotion's Player letterboxes
       * the composition to fit whatever box it's given, so this shrinks with
       * the available column height instead of overflowing onto the export
       * panel below it when the viewport is short. */}
      <div className="relative min-h-0 w-full flex-1 overflow-hidden rounded-xl shadow-lg ring-1 ring-black/5">
        {timeline ? (
          <Player
            ref={ref}
            component={TimelineVideo}
            inputProps={{ timeline }}
            durationInFrames={Math.max(
              1,
              Math.round(timeline.metadata.duration * timeline.metadata.fps),
            )}
            fps={timeline.metadata.fps}
            compositionWidth={timeline.metadata.width}
            compositionHeight={timeline.metadata.height}
            style={{ width: "100%", height: "100%" }}
            controls
            spaceKeyToPlayOrPause
            acknowledgeRemotionLicense
          />
        ) : (
          // Pre-migration project with no timeline.json — the legacy preview
          // is the only option, and it only ever shows plain word captions.
          <Player
            ref={ref}
            component={CaptionedVideo}
            inputProps={{
              videoSrc: getVideoStreamUrl(project.id),
              captions: project.captions,
              captionStyle: project.captionStyle,
              captionGrouping: project.captionGrouping,
              width: project.width,
              height: project.height,
              durationInFrames: Math.max(1, Math.ceil((project.durationMs / 1000) * project.fps)),
              fps: project.fps,
            }}
            durationInFrames={Math.max(1, Math.ceil((project.durationMs / 1000) * project.fps))}
            fps={project.fps}
            compositionWidth={project.width}
            compositionHeight={project.height}
            style={{ width: "100%", height: "100%" }}
            controls
            spaceKeyToPlayOrPause
            acknowledgeRemotionLicense
          />
        )}
      </div>
      <p
        className="flex shrink-0 items-center gap-1 rounded-full bg-card px-2.5 py-1 text-[11px] text-muted-foreground shadow-sm tabular-nums"
        dir="ltr"
      >
        {project.width}×{project.height} · {project.fps}fps ·{" "}
        {Math.round(project.durationMs / 1000)}s
      </p>
    </div>
  );
}
