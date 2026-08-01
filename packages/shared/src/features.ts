/**
 * Feature flags for unfinished phases (§26 "keep feature flags for unfinished
 * phases").
 *
 * The timeline schema knowingly defines event types that no renderer handles
 * yet — that is what keeps the format unified across phases (§2.2). These
 * flags are what stop a half-built phase from reaching a render: the validator
 * rejects events whose phase is disabled, and the renderer skips them.
 */

export type EnginePhase =
  | "captions" // Phase 0 — foundation
  | "motion_graphics" // Phase 1 — semantic graphics
  | "images" // Phase 2 — stock images
  | "broll" // Phase 3 — stock video
  | "camera" // Phase 4 — reframing / punch-ins
  | "sound" // Phase 5 — SFX and music
  | "branding"; // Phase 6 — style profiles and brand kits

export type FeatureFlags = Record<EnginePhase, boolean>;

/** Phases 0–3 ship enabled. Later milestones flip their own flag on. */
export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  captions: true,
  motion_graphics: true,
  images: true,
  broll: true,
  camera: false,
  sound: false,
  branding: false,
};

const ENV_KEYS: Record<EnginePhase, string> = {
  captions: "FEATURE_CAPTIONS",
  motion_graphics: "FEATURE_MOTION_GRAPHICS",
  images: "FEATURE_IMAGES",
  broll: "FEATURE_BROLL",
  camera: "FEATURE_CAMERA",
  sound: "FEATURE_SOUND",
  branding: "FEATURE_BRANDING",
};

export function resolveFeatureFlags(
  env: Record<string, string | undefined> = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env ?? {},
): FeatureFlags {
  const flags = { ...DEFAULT_FEATURE_FLAGS };
  for (const phase of Object.keys(ENV_KEYS) as EnginePhase[]) {
    const raw = env[ENV_KEYS[phase]];
    if (raw !== undefined) flags[phase] = raw === "1" || raw.toLowerCase() === "true";
  }
  return flags;
}
