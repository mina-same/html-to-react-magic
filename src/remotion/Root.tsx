import { Composition } from "remotion";
import { ContentVideo, type ContentVideoProps } from "./ContentVideo";
import { LogoVideo, type LogoVideoProps } from "./LogoVideo";
import { BrandedVideo, type BrandedVideoProps } from "./BrandedVideo";
import { computeBrandedVideoDuration } from "./brandUtils";
import { CaptionedVideo, type CaptionedVideoProps } from "./compositions/CaptionedVideo";
import { TimelineVideo, type TimelineVideoProps } from "./compositions/TimelineVideo";
import { createEmptyTimeline } from "@engine/timeline-builder";
import { DEFAULT_CAPTION_STYLE, DEFAULT_CAPTION_GROUPING } from "../types/captions";

// `Composition` requires a zod Schema type param. We don't use schemas, so the
// slot is left as `any` (the documented no-schema escape hatch). Anchoring the
// Props param to each component's real props type keeps defaultProps checked.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NoSchema = any;

const SAMPLE_TEXT = `نحن نؤمن بأن العطاء يغيّر الحياة
وصلنا إلى أكثر من ألف أسرة محتاجة
قدمنا خدمات صحية مجانية للجميع
معاً نبني مستقبلاً أفضل لأبنائنا
تبرّع الآن وكن شريكاً في التغيير`;

function slidesFromText(text: string) {
  return text
    .replace(/([.؟!\n])\s*/g, "$1\n")
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s.length > 4);
}

export const RemotionRoot = () => {
  const slides = slidesFromText(SAMPLE_TEXT);
  const SLIDE_DUR = 90;
  const legacyDur = Math.max(slides.length * SLIDE_DUR + 60, 120);

  const brandedSlideFrames = Array<number>(slides.length).fill(SLIDE_DUR);
  const brandedDur = computeBrandedVideoDuration(brandedSlideFrames);

  return (
    <>
      {/* Legacy composition — kept for backward compat */}
      <Composition<NoSchema, ContentVideoProps>
        id="ContentVideo"
        component={ContentVideo}
        durationInFrames={legacyDur}
        fps={30}
        width={1080}
        height={1080}
        defaultProps={{
          text: SAMPLE_TEXT,
          assocName: "الجمعية الخيرية",
          assocInitial: "ج",
          showLogo: true,
        }}
      />

      {/* Logo stinger */}
      <Composition<NoSchema, LogoVideoProps>
        id="LogoVideo"
        component={LogoVideo}
        durationInFrames={150}
        fps={30}
        width={1080}
        height={1080}
        defaultProps={{
          logoUrl: "https://placehold.co/400x400/1a5c3a/c9a84c?text=Logo",
          animation: "bounce" as const,
          assocName: "الجمعية الخيرية",
        }}
      />

      {/* ★ New branded composition — full motion graphics */}
      <Composition<NoSchema, BrandedVideoProps>
        id="BrandedVideo"
        component={BrandedVideo}
        durationInFrames={brandedDur}
        fps={30}
        width={1080}
        height={1080}
        defaultProps={{
          text: SAMPLE_TEXT,
          assocName: "الجمعية الخيرية",
          assocInitial: "ج",
          assocRegion: "الرياض",
          assocPhone: "0501234567",
          assocEmail: "info@charity.sa",
          aiBrand: "#1a5c3a #c9a84c Professional warm community",
          transitionStyle: "slide" as const,
          showLogo: true,
          showOutro: true,
        }}
      />

      {/*
        ★ Timeline composition — the engine's only render target.
        Everything the renderer needs comes from the validated TimelineDocument;
        duration and resolution are read from its metadata rather than passed
        alongside it, so a timeline can never disagree with its own composition.
      */}
      <Composition<NoSchema, TimelineVideoProps>
        id="TimelineVideo"
        component={TimelineVideo}
        durationInFrames={300}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{
          timeline: createEmptyTimeline({
            projectId: "project_studio_placeholder",
            videoUrl: "",
            duration: 10,
          }),
        }}
        calculateMetadata={async ({ props }) => {
          const { duration, fps, width, height } = props.timeline.metadata;
          return {
            durationInFrames: Math.max(1, Math.ceil(duration * fps)),
            fps,
            width,
            height,
          };
        }}
      />

      {/* Legacy caption composition — retained so projects created before the
          timeline migration still render. Remove once none remain. */}
      <Composition<NoSchema, CaptionedVideoProps>
        id="CaptionedVideo"
        component={CaptionedVideo}
        durationInFrames={300}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{
          videoSrc: "",
          captions: [],
          captionStyle: DEFAULT_CAPTION_STYLE,
          captionGrouping: DEFAULT_CAPTION_GROUPING,
          width: 1080,
          height: 1920,
          durationInFrames: 300,
          fps: 30,
        }}
        calculateMetadata={async ({ props }) => ({
          durationInFrames: props.durationInFrames,
          fps: props.fps,
          width: props.width,
          height: props.height,
        })}
      />
    </>
  );
};
