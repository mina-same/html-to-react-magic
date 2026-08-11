import type { CSSProperties } from "react";
import type { ImageLayout, VideoLayout } from "@engine/timeline-schema";

/**
 * Layout geometry for stock image/video overlays (§11.5, §12.6).
 *
 * The 9 image layouts and 7 video layouts collapse onto a smaller set of
 * distinct *geometric* treatments — several are the same box with different
 * decorative chrome (a phone bezel vs. a browser chrome bar is still just a
 * centered box). Mapping every schema layout onto one of these keeps the
 * renderer from needing 16 bespoke position calculations.
 *
 * `split` is the one layout that changes the SOURCE video's frame, not just
 * the overlay's — see `TimelineVideo.tsx`, which asks
 * `activeSplitScreenSide` before deciding how to draw the source layer.
 */

export type MediaGeometry =
  | "full"
  | "pip"
  | "card_center"
  | "card_side"
  | "split"
  | "blurred_fill"
  | "floating"
  | "masked_circle"
  | "phone_frame"
  | "browser_frame";

const IMAGE_GEOMETRY: Record<ImageLayout, MediaGeometry> = {
  picture_in_picture: "pip",
  full_screen: "full",
  side_card: "card_side",
  rounded_card: "card_center",
  background_blur: "blurred_fill",
  split_screen: "split",
  zoom_card: "card_center",
  floating_card: "floating",
  masked_cutout: "masked_circle",
};

const VIDEO_GEOMETRY: Record<VideoLayout, MediaGeometry> = {
  full_screen: "full",
  picture_in_picture: "pip",
  split_screen: "split",
  background_layer: "full",
  masked_overlay: "masked_circle",
  phone_frame: "phone_frame",
  browser_frame: "browser_frame",
};

export function geometryForImageLayout(layout: ImageLayout): MediaGeometry {
  return IMAGE_GEOMETRY[layout];
}

export function geometryForVideoLayout(layout: VideoLayout): MediaGeometry {
  return VIDEO_GEOMETRY[layout];
}

/** Only `split` repositions the source video; every other layout leaves it full-frame. */
export function isSplitGeometry(geometry: MediaGeometry): boolean {
  return geometry === "split";
}

export interface MediaBoxResult {
  /** Positions the outer wrapper; the media element fills 100% of it. */
  container: CSSProperties;
  /** Extra styling for the media element itself (object-fit, border-radius, filter). */
  media: CSSProperties;
  /** Present only for geometries that render a second, blurred copy behind the sharp one. */
  hasBlurBackdrop?: boolean;
}

const SAFE_TOP = "8%";
const SAFE_BOTTOM = "18%"; // clear of the caption band, which sits low by default

/**
 * Resolves a geometry into concrete CSS. `scale` follows the same 1080px
 * calibration convention as every other overlay in the renderer.
 */
export function resolveMediaBox(geometry: MediaGeometry, scale: number): MediaBoxResult {
  switch (geometry) {
    case "full":
      return {
        container: { position: "absolute", inset: 0 },
        media: { width: "100%", height: "100%", objectFit: "cover" },
      };

    case "pip":
      return {
        container: {
          position: "absolute",
          right: 32 * scale,
          bottom: `calc(${SAFE_BOTTOM} + ${40 * scale}px)`,
          width: 360 * scale,
          height: 480 * scale,
          borderRadius: 20 * scale,
          overflow: "hidden",
          boxShadow: `0 ${12 * scale}px ${32 * scale}px rgba(0,0,0,0.5)`,
        },
        media: { width: "100%", height: "100%", objectFit: "cover" },
      };

    case "card_center":
      return {
        container: {
          position: "absolute",
          top: SAFE_TOP,
          bottom: SAFE_BOTTOM,
          left: "10%",
          right: "10%",
          borderRadius: 28 * scale,
          overflow: "hidden",
          boxShadow: `0 ${16 * scale}px ${40 * scale}px rgba(0,0,0,0.55)`,
        },
        media: { width: "100%", height: "100%", objectFit: "cover" },
      };

    case "card_side":
      return {
        container: {
          position: "absolute",
          top: SAFE_TOP,
          bottom: SAFE_BOTTOM,
          right: 24 * scale,
          width: "42%",
          borderRadius: 24 * scale,
          overflow: "hidden",
          boxShadow: `0 ${12 * scale}px ${32 * scale}px rgba(0,0,0,0.5)`,
        },
        media: { width: "100%", height: "100%", objectFit: "cover" },
      };

    case "split":
      // The overlay takes the top half; `TimelineVideo` shrinks the source
      // into the bottom half to match. Stacked top/bottom (not side-by-side)
      // because every composition this engine renders is vertical (9:16) —
      // a left/right split would leave each half too narrow to read.
      return {
        container: { position: "absolute", top: 0, left: 0, right: 0, height: "50%" },
        media: { width: "100%", height: "100%", objectFit: "cover" },
      };

    case "blurred_fill":
      return {
        container: { position: "absolute", inset: 0 },
        media: { width: "100%", height: "100%", objectFit: "cover" },
        hasBlurBackdrop: true,
      };

    case "floating":
      return {
        container: {
          position: "absolute",
          right: 60 * scale,
          bottom: `calc(${SAFE_BOTTOM} + ${60 * scale}px)`,
          width: 340 * scale,
          height: 440 * scale,
          borderRadius: 16 * scale,
          overflow: "hidden",
          transform: "rotate(-4deg)",
          boxShadow: `0 ${20 * scale}px ${44 * scale}px rgba(0,0,0,0.6)`,
        },
        media: { width: "100%", height: "100%", objectFit: "cover" },
      };

    case "masked_circle":
      // An approximation, not real subject-aware cutout — that needs an
      // image-segmentation model this build doesn't have (§11 gap, documented
      // in docs/media-providers.md).
      return {
        container: {
          position: "absolute",
          top: "50%",
          left: "50%",
          width: 560 * scale,
          height: 560 * scale,
          transform: "translate(-50%, -50%)",
          borderRadius: "50%",
          overflow: "hidden",
          boxShadow: `0 ${16 * scale}px ${40 * scale}px rgba(0,0,0,0.55)`,
        },
        media: { width: "100%", height: "100%", objectFit: "cover" },
      };

    case "phone_frame":
      return {
        container: {
          position: "absolute",
          top: "50%",
          left: "50%",
          width: 380 * scale,
          height: 760 * scale,
          transform: "translate(-50%, -50%)",
          borderRadius: 44 * scale,
          overflow: "hidden",
          border: `${10 * scale}px solid #1a1a1a`,
          boxShadow: `0 ${20 * scale}px ${48 * scale}px rgba(0,0,0,0.6)`,
        },
        media: { width: "100%", height: "100%", objectFit: "cover" },
      };

    case "browser_frame":
      return {
        container: {
          position: "absolute",
          top: "50%",
          left: "50%",
          width: "76%",
          height: "50%",
          transform: "translate(-50%, -50%)",
          borderRadius: 14 * scale,
          overflow: "hidden",
          border: `${2 * scale}px solid #3a3a3a`,
          boxShadow: `0 ${16 * scale}px ${40 * scale}px rgba(0,0,0,0.55)`,
        },
        // Leaves room at the top for the chrome bar the renderer draws separately.
        media: { width: "100%", height: "calc(100% - 34px)", objectFit: "cover", marginTop: 34 },
      };
  }
}
