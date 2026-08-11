import type { CSSProperties } from "react";
import { interpolate, spring } from "remotion";

/**
 * Animation primitives.
 *
 * Every preset in the animation registry is implemented here, once. Components
 * ask for a preset by ID and receive CSS — they never hand-roll motion, so the
 * same preset looks identical wherever it appears.
 *
 * All timing is derived from frames elapsed since the event started, never from
 * the absolute frame number, so an animation is identical wherever the event
 * sits in the video (required for determinism, §2.1).
 */

export interface AnimationInput {
  /** Frames since the event began. */
  frame: number;
  fps: number;
  /** Total event length in frames, used to time the exit. */
  durationInFrames: number;
  /** Preset's own duration in seconds. */
  duration: number;
  /** 0–1; scales the amount of movement. */
  intensity: number;
}

/** Enter progress, 0 → 1, eased with a spring. */
function enterProgress(input: AnimationInput, damping = 12): number {
  return spring({
    frame: input.frame,
    fps: input.fps,
    config: { damping, stiffness: 180, mass: 0.8 },
    durationInFrames: Math.max(1, Math.round(input.duration * input.fps)),
  });
}

/** Linear enter progress, for presets that should not overshoot. */
function linearEnter(input: AnimationInput): number {
  return interpolate(input.frame, [0, Math.max(1, input.duration * input.fps)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

/**
 * Exit fade over the last 0.3s. Applied on top of every preset so overlays
 * never disappear on a hard cut.
 */
function exitOpacity(input: AnimationInput): number {
  const exitFrames = Math.min(Math.round(0.3 * input.fps), Math.floor(input.durationInFrames / 3));
  if (exitFrames <= 0) return 1;
  return interpolate(
    input.frame,
    [input.durationInFrames - exitFrames, input.durationInFrames],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
}

/** CSS for a named preset. Unknown presets fall back to a plain fade. */
export function animationStyle(preset: string, input: AnimationInput): CSSProperties {
  const exit = exitOpacity(input);
  const amount = 0.4 + input.intensity * 0.6;

  switch (preset) {
    case "pop": {
      const p = enterProgress(input, 10);
      return { transform: `scale(${interpolate(p, [0, 1], [0.4, 1])})`, opacity: Math.min(p * 2, 1) * exit };
    }
    case "spring_in": {
      const p = enterProgress(input, 14);
      return {
        transform: `scale(${interpolate(p, [0, 1], [0.7, 1])}) translateY(${interpolate(p, [0, 1], [40 * amount, 0])}px)`,
        opacity: Math.min(p * 2, 1) * exit,
      };
    }
    case "scale": {
      const p = linearEnter(input);
      return { transform: `scale(${interpolate(p, [0, 1], [0.85, 1])})`, opacity: p * exit };
    }
    case "slide_up": {
      const p = enterProgress(input);
      return { transform: `translateY(${interpolate(p, [0, 1], [90 * amount, 0])}px)`, opacity: Math.min(p * 2, 1) * exit };
    }
    case "slide_down": {
      const p = enterProgress(input);
      return { transform: `translateY(${interpolate(p, [0, 1], [-90 * amount, 0])}px)`, opacity: Math.min(p * 2, 1) * exit };
    }
    case "slide_left": {
      const p = enterProgress(input);
      return { transform: `translateX(${interpolate(p, [0, 1], [110 * amount, 0])}px)`, opacity: Math.min(p * 2, 1) * exit };
    }
    case "slide_right": {
      const p = enterProgress(input);
      return { transform: `translateX(${interpolate(p, [0, 1], [-110 * amount, 0])}px)`, opacity: Math.min(p * 2, 1) * exit };
    }
    case "rotate": {
      const p = enterProgress(input);
      return {
        transform: `rotate(${interpolate(p, [0, 1], [-25 * amount, 0])}deg) scale(${interpolate(p, [0, 1], [0.6, 1])})`,
        opacity: Math.min(p * 2, 1) * exit,
      };
    }
    case "bounce": {
      const p = enterProgress(input, 7);
      return { transform: `translateY(${interpolate(p, [0, 1], [-70 * amount, 0])}px)`, opacity: Math.min(p * 3, 1) * exit };
    }
    case "pulse": {
      const p = enterProgress(input, 12);
      // A slow breathing cycle after the entrance, driven by elapsed frames.
      const cycle = Math.sin((input.frame / input.fps) * Math.PI * 1.6);
      return {
        transform: `scale(${interpolate(p, [0, 1], [0.8, 1]) + cycle * 0.05 * amount})`,
        opacity: Math.min(p * 2, 1) * exit,
      };
    }
    case "shake": {
      const decay = Math.max(0, 1 - input.frame / Math.max(1, input.duration * input.fps));
      const offset = Math.sin((input.frame / input.fps) * Math.PI * 14) * 14 * amount * decay;
      return { transform: `translateX(${offset}px)`, opacity: exit };
    }
    case "flash": {
      const cycles = Math.floor(input.frame / Math.max(1, Math.round(0.08 * input.fps)));
      const visible = cycles % 2 === 0 || input.frame > input.duration * input.fps;
      return { opacity: (visible ? 1 : 0.25) * exit };
    }
    case "glow": {
      const p = enterProgress(input);
      const cycle = (Math.sin((input.frame / input.fps) * Math.PI * 1.2) + 1) / 2;
      return {
        opacity: Math.min(p * 2, 1) * exit,
        filter: `drop-shadow(0 0 ${8 + cycle * 18 * amount}px currentColor)`,
      };
    }
    case "slow_zoom": {
      // A continuous Ken Burns drift across the WHOLE event, not a quick
      // entrance — driven by `durationInFrames` (the event's length) rather
      // than `duration` (which every other preset uses for its own, much
      // shorter, enter/exit motion).
      const p = interpolate(input.frame, [0, input.durationInFrames], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const zoomScale = interpolate(p, [0, 1], [1, 1 + 0.12 * input.intensity]);
      return { transform: `scale(${zoomScale})`, opacity: exit };
    }
    case "fade":
    default: {
      return { opacity: linearEnter(input) * exit };
    }
  }
}

/**
 * Progress of a "draw" animation, 0 → 1. Used with SVG stroke-dashoffset so a
 * line appears to be drawn rather than to fade in.
 */
export function drawProgress(input: AnimationInput): number {
  return interpolate(input.frame, [0, Math.max(1, input.duration * input.fps)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

/**
 * Current value of a counting animation. Eased out so the figure decelerates
 * into its final value instead of stopping dead.
 */
export function countUpValue(
  target: number,
  from: number,
  input: AnimationInput,
): number {
  const p = interpolate(input.frame, [0, Math.max(1, input.duration * input.fps)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const eased = 1 - (1 - p) ** 3;
  return from + (target - from) * eased;
}

/** Number of characters revealed by a typewriter animation. */
export function typewriterLength(text: string, input: AnimationInput): number {
  const p = linearEnter(input);
  return Math.round(text.length * p);
}
