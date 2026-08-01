import { useRef, useEffect, useState } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { Loader2 } from "lucide-react";
import { CaptionedVideo } from "@/remotion/compositions/CaptionedVideo";
import { TimelineVideo } from "@/remotion/compositions/TimelineVideo";
import type { TimelineDocument } from "@engine/timeline-schema";
import type { VideoProject } from "@/types/captions";
import { getVideoStreamUrl, getTimeline } from "@/lib/caption-api";

type Props = {
  project: VideoProject;
  onTimeUpdate?: (ms: number) => void;
  playerRef?: React.RefObject<PlayerRef | null>;
};

export function VideoPreview({ project, onTimeUpdate, playerRef }: Props) {
  const internalRef = useRef<PlayerRef>(null);
  const ref = (playerRef ?? internalRef) as React.RefObject<PlayerRef>;

  const [timeline, setTimeline] = useState<TimelineDocument | null | undefined>(undefined);

  // The timeline — not `project.captions` — is what the export renders from
  // (captions, AI highlights, icons, numbers). Fetched once per project; the
  // caption/style editors below still write to the legacy `project.*` fields
  // and are NOT reflected here yet, so this preview can lag behind an edit
  // that hasn't been exported. `undefined` = loading, `null` = no timeline
  // (a pre-migration project), object = ready.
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

  // Subscribe to Remotion Player frame updates via its event emitter
  useEffect(() => {
    const player = ref.current;
    if (!player || !onTimeUpdate) return;

    const handler = ({ detail }: { detail: { frame: number } }) => {
      onTimeUpdate((detail.frame / project.fps) * 1000);
    };

    player.addEventListener("frameupdate", handler as Parameters<typeof player.addEventListener>[1]);
    return () => {
      player.removeEventListener("frameupdate", handler as Parameters<typeof player.removeEventListener>[1]);
    };
  }, [ref, onTimeUpdate, project.fps, timeline]);

  // Scale preview to fit container while preserving aspect ratio
  const aspectRatio = project.width / project.height;
  const previewHeight = 480;
  const previewWidth = Math.round(previewHeight * aspectRatio);

  if (timeline === undefined) {
    return (
      <div className="flex items-center justify-center" style={{ width: Math.min(previewWidth, 360), height: previewHeight }}>
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <div style={{ width: Math.min(previewWidth, 360), maxWidth: "100%" }}>
        {timeline ? (
          <Player
            ref={ref}
            component={TimelineVideo}
            inputProps={{ timeline }}
            durationInFrames={Math.max(1, Math.round(timeline.metadata.duration * timeline.metadata.fps))}
            fps={timeline.metadata.fps}
            compositionWidth={timeline.metadata.width}
            compositionHeight={timeline.metadata.height}
            style={{ width: "100%", borderRadius: 8, overflow: "hidden" }}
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
            style={{ width: "100%", borderRadius: 8, overflow: "hidden" }}
            controls
            spaceKeyToPlayOrPause
            acknowledgeRemotionLicense
          />
        )}
      </div>
      <p className="text-xs text-muted-foreground" dir="ltr">
        {project.width}×{project.height} · {project.fps}fps ·{" "}
        {Math.round(project.durationMs / 1000)}s
      </p>
    </div>
  );
}
