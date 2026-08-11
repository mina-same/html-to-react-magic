# Timeline schema

`packages/timeline-schema` — the contract between the AI engine and the renderer.

Current version: **1.0.0**

## Document shape

```ts
{
  schemaVersion: "1.0.0",
  projectId: string,
  metadata:   { duration, fps, width, height, aspectRatio, language,
                textDirection, createdAt, generatorVersion, title? },
  source:     { videoUrl, audioUrl?, transcriptId },
  style:      { profileId, caption, safeZones, limits, palette, fontFamily, videoFit },
  tracks:     TimelineTrack[],
  events:     TimelineEvent[],
  generation: { runId, model?, promptVersion? }
}
```

Two properties matter more than they look:

**`style` is a snapshot, not a reference.** Every value the renderer needs is
copied in. A timeline must render identically tomorrow even if the style profile
it came from is edited today. `profileId` is kept for provenance only.

**Timestamps are seconds, rounded to 3 decimal places.** The schema *rejects*
extra precision rather than silently rounding it, which keeps the stored document
byte-stable — the render cache key depends on that.

## Events

All events share a base:

```ts
{
  id, type, start, end, trackId,
  zIndex, enabled, opacity?,
  sourceSentenceId?, sourceWordIds?,   // provenance back to the transcript
  confidence?, priority?,
  generatedBy: "system" | "ai" | "user",
  metadata?                             // never read by the renderer
}
```

`sourceSentenceId` / `sourceWordIds` are what let the review UI answer "why is
this here?".

### The 19 types

| Type | Phase | Renderer |
|---|---|---|
| `video_source`, `audio_source` | captions | ✅ built in |
| `caption` | captions | ✅ |
| `caption_highlight`, `emoji`, `icon`, `label`, `callout`, `arrow`, `shape`, `number`, `full_screen_text` | motion_graphics | ⏳ Milestone 3 |
| `image` | images | ⏳ Milestone 4 |
| `video`, `transition` | broll | ⏳ Milestone 5 |
| `camera_effect` | camera | ⏳ Milestone 6 |
| `sound_effect`, `music` | sound | ⏳ Milestone 7 |
| `brand_overlay` | branding | ⏳ Milestone 7 |

Unbuilt types are **defined now on purpose**. Defining them later would mean each
phase inventing its own format, which is exactly what the unified-timeline rule
forbids. They are gated by `EVENT_PHASE` + feature flags: the validator rejects
them and the renderer skips them until their phase ships.

### Classification

`MAJOR_EVENT_TYPES` — dominate the frame; at most **1** concurrent by default.
`MINOR_EVENT_TYPES` — supporting decoration; at most **2** concurrent.
`NON_VISUAL_EVENT_TYPES` — draw nothing; exempt from density rules.

Captions and the source video are exempt from density limits entirely.

## Validation

```ts
const result = validateTimeline(input, {
  assetRegistry, animationRegistry, featureFlags, allowedUrlPrefixes,
});
// → { valid, issues, errors, warnings, timeline? }
```

Errors block a render. Warnings do not.

| Code | Severity | Meaning |
|---|---|---|
| `SCHEMA_INVALID` | error | Failed Zod parse |
| `MISSING_VIDEO_SOURCE` / `MULTIPLE_VIDEO_SOURCES` | error | Exactly one required |
| `DUPLICATE_EVENT_ID`, `UNKNOWN_TRACK` | error | Structural |
| `INVALID_TIME_RANGE`, `EVENT_EXCEEDS_DURATION` | error | Timing |
| `TOKEN_OUTSIDE_EVENT` | error | Caption token outside its page |
| `INVALID_CLIP_RANGE`, `CLIP_TOO_SHORT` | error | B-roll segment cannot fill the event |
| `ASSET_NOT_FOUND`, `ANIMATION_NOT_FOUND`, `ANIMATION_NOT_SUPPORTED` | error | Not in registry |
| `UNAPPROVED_MEDIA_URL`, `MEDIA_LICENSE_MISSING` | error | Media safety |
| `FEATURE_DISABLED` | error | Event from an unshipped phase |
| `TOO_MANY_CONCURRENT_MAJOR` | error | Over the major limit |
| `TOO_MANY_CONCURRENT_MINOR` | warning | Over the minor limit |
| `MAJOR_EVENT_RATE_EXCEEDED`, `MINOR_EVENT_RATE_EXCEEDED`, `FULLSCREEN_RATE_EXCEEDED` | warning | Per-minute burst |
| `INSUFFICIENT_VISUAL_REST` | warning | Majors too close together |
| `EVENT_TOO_SHORT` / `EVENT_TOO_LONG` | warning | Outside the readability window |
| `REPETITIVE_ANIMATION` | warning | Same preset too many times running |
| `SAFE_ZONE_BREACH` | warning / error | Beyond 40px is an error |
| `TIME_PRECISION` | warning | More than 3 decimals |
| `ASPECT_RATIO_MISMATCH` | warning | Resolution contradicts declared ratio |
| `DANGLING_EVENT_REFERENCE` | warning | `linkedEventId` points nowhere |

### Concurrency is checked by boundary sweep

Density checks evaluate every event *start* rather than sampling at a fixed
interval, so a brief pile-up between two samples cannot slip through.

### Safe zones

Percentage insets reserved for platform UI, part of the style profile. The
validator and the renderer share `geometry.ts` — if they disagreed on where an
element lands, the check would be meaningless.

## Deterministic repair

```ts
const { timeline, actions, remainingIssues } = repairTimeline(input, options);
```

Runs before validation on every path, including the builder's own output, so
builder-produced and AI-produced timelines are held to the same standard.

Steps, in order: round timestamps → clamp to duration → drop empty ranges → trim
caption tokens to their event → de-duplicate IDs → fill priorities → drop
disabled phases → clamp durations → resolve density conflicts by priority →
sort.

Repair **never invents content**. It clamps, reorders, drops and fills defaults.
It will not add an event, change an asset, or move an event to a different moment
in the transcript. It is idempotent, and it does not mutate its input.

## Migrations

```ts
const { timeline, applied } = loadTimeline(storedJson);
```

Migrate first, then parse — parsing after migration is what proves the upgraded
document is actually valid. Documents from a newer build are rejected rather than
guessed at.

To add a breaking change: bump `CURRENT_SCHEMA_VERSION`, append a `Migration`
with matching `from`/`to`, and add a fixture at the old version.

## Cache key

`timelineHash(timeline)` — a stable hash used to cache rendered previews.
Deterministic ordering in repair is what makes it meaningful.
