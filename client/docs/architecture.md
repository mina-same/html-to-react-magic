# Architecture

## What this is

An AI-powered video editing engine that turns a talking-head video into a
polished social-media reel. It lives inside the `saaid` application rather than
in a separate repository, and reuses that application's Express server, Remotion
setup and React front end.

**Status: Milestones 1–5 complete** (foundation, semantic understanding, motion
graphics, stock images, B-roll). The pipeline runs end to end:

```
upload → inspect → extract audio → transcribe → normalize → segment
       → semantic analysis (AI) → plan (motion graphics + stock media)
       → build timeline → validate → render
```

The output is a captioned video with selectively highlighted words, contextual
icons, animated figures, and real stock images/video pulled from Pexels —
including split-screen layouts that resize the source video itself. Every
later milestone adds *events* to the same timeline rather than a new
rendering path.

## The one rule

> **The AI decides. The renderer executes.**

The renderer reads a validated `TimelineDocument` and nothing else. It never calls
a model, never searches for media, never groups words, and never invents timing.
Given the same document and the same source files it produces the same frames.

Everything else in this document follows from that rule.

## Layout

```
packages/                     Engine core — no framework, no vendor SDKs
  shared/                     IDs, structured errors, logger, time, feature flags
  timeline-schema/            THE contract: schema, validator, repair, migrations
  transcript/                 Transcript types, normalization, segmentation
  timeline-builder/           Deterministic timeline construction + subtitle export
  ai-engine/                  LLM interface, semantic analysis, prompts, numbers
  asset-library/              Icon concepts, icon packs, shapes, animation presets
  timeline-planner/           Opportunity scoring → timeline events

caption-server/               Express API and pipeline orchestration
  providers/                  Vendor adapters (Whisper, OpenAI)
  routes/                     HTTP surface
  services/                   Media, project, timeline, render

src/remotion/                 The renderer
  compositions/TimelineVideo  Reads a TimelineDocument, draws it
  timeline/registry.tsx       Event type → renderer component
  timeline/animations.ts      Every animation preset, implemented once
  timeline/IconGlyph.tsx      The only component that knows icon packs exist

tests/                        Vitest: unit tests, fixtures, golden timelines
```

`packages/*` are plain directories wired by the `@engine/*` TypeScript path
alias, not published npm packages. The module boundaries match the layout in the
product specification, so promoting them to real packages later is a directory
move plus a `package.json` each.

The alias is declared in **three** places, because three toolchains resolve
imports independently:

| Toolchain | Where | Notes |
|---|---|---|
| `tsc`, `tsx` | `tsconfig.json`, `caption-server/tsconfig.json` | `paths` |
| Vitest | `vitest.config.ts` | `resolve.alias` |
| Remotion (webpack) | `remotion.config.ts` | `resolve.alias` + `extensionAlias` |

Remotion needs `extensionAlias` as well, because package sources use ESM-style
`./events.js` specifiers that resolve to `.ts` files on disk.

## Data flow

```
video ──► ffprobe ──► ffmpeg ──► TranscriptionProvider ──► TranscriptDocument
                                                                 │
                                                                 ▼
                                                          buildTimeline()
                                                                 │
                                                                 ▼
                                          repairTimeline() ──► validateRules()
                                                                 │
                                                        errors?  │  clean
                                                          ◄──────┴──────►
                                                       reject          render
                                                                         │
                                                                         ▼
                                                          Remotion TimelineVideo
```

`TranscriptDocument` and `TimelineDocument` are the two durable artefacts. Both
are written to project storage; both can be re-read and re-rendered later.

## Module responsibilities

### `packages/shared`

IDs, errors, logging, time maths, feature flags.

Two ID flavours exist deliberately: `newId()` for genuinely new things (a
project, a job), and `sequentialId()` for anything that must be reproducible
across runs. Random IDs in a transcript would break determinism immediately.

`EditingError` carries a code, a user-safe message, a technical message, a stage,
and a `critical` flag. A non-critical failure (one missing stock image) must not
fail a project.

### `packages/timeline-schema`

The contract, and the most important package here.

- **`events.ts`** — all 19 event types as a Zod discriminated union. Types
  belonging to unbuilt phases are defined *now*, on purpose: that is what keeps
  the format unified across phases. `EVENT_PHASE` maps each type to the feature
  flag that gates it.
- **`validators.ts`** — schema parse plus every business rule: timing, safe
  zones, density, registries, URL allowlist, feature flags. Pure; never mutates.
- **`repair.ts`** — deterministic fixes. Clamps, drops, renames, fills defaults,
  resolves density conflicts by priority. Never invents content. Idempotent.
- **`migrations.ts`** — upgrades stored documents on read. Empty at 1.0.0.

### `packages/transcript`

Provider output is routinely malformed — overlapping timestamps, zero-length
words, tokens duplicated across chunk boundaries. `normalizeWords` establishes
the invariant everything downstream assumes: a strictly ordered, non-overlapping,
positive-duration word list with stable IDs.

`segmentSentences` splits on punctuation **and** pauses **and** a hard length
ceiling. Punctuation alone fails on unpunctuated STT output; pauses alone fail
because people pause mid-thought.

### `packages/timeline-builder`

Turns a transcript into a timeline. Caption grouping lives here — it used to
happen inside the renderer at draw time, which violated the one rule. Moving it
means captions can now be re-timed and restyled per page, and Phase 1 word
highlights can attach to stable token IDs.

### `packages/ai-engine`

Step A of the two-step design: the model *explains* the transcript and nothing
more. Output is never trusted — see [ai-prompts.md](./ai-prompts.md). Number
detection is deterministic and lives here too, because classifying `90%` versus
`$500` versus `2027` is pattern matching, not judgement.

### `packages/asset-library`

Separates what an icon *means* from how it is *drawn*: one semantic catalogue,
three interchangeable packs. See [asset-library.md](./asset-library.md).

### `packages/timeline-planner`

Step B: scores editing opportunities and materialises the winners as events.
Deterministic. Enforces one treatment per sentence, a per-video event budget,
and visual rest between overlays — the rules that separate "edited" from
"decorated".

### `caption-server`

Orchestration. `timeline-service.ts` owns the **validation gate**:
`validateOrThrow()` is the only sanctioned way to obtain a render-ready timeline,
and it treats a human edit exactly as suspiciously as an AI response. It also
wires the real asset and animation registries into validation, which is what
enforces "only registered IDs".

### `src/remotion`

`TimelineVideo` walks the event list and delegates to `timeline/registry.tsx`.
Event types with no renderer yet map to `null` and are skipped rather than
crashing — the validator is the first line of defence, this is the second.

## Provider independence

External vendors sit behind interfaces in `packages/*`, and implementations live
in `caption-server/providers/`.

```ts
export interface TranscriptionProvider {
  readonly name: string;
  transcribe(input: TranscriptionInput): Promise<TranscriptDocument>;
}
```

Changing STT vendor is a one-line change in `routes/transcribe.ts`. Everything
vendor-specific — the SDK, the 25 MB limit, the chunking that limit forces,
Whisper's absent confidence scores — is contained in the adapter.

## Determinism

Verified, not assumed. Rendering the same timeline twice produces byte-identical
decoded frames.

This required one real fix: `<Video>` uses the browser's video element, which
returns slightly different decoded pixels run-to-run when seeking H.264 — every
frame differed between two renders. `<OffthreadVideo>` extracts frames with
FFmpeg instead and is reproducible. See [rendering.md](./rendering.md).

## Extension points

| To add | Do this |
|---|---|
| A new event type | Add a schema to `events.ts`, map it in `EVENT_PHASE`, add a renderer in `registry.tsx`, add validation rules |
| A new STT vendor | Implement `TranscriptionProvider` in `caption-server/providers/` |
| A new density rule | Add a check in `validators.ts` and a repair in `repair.ts` |
| A breaking schema change | Bump `CURRENT_SCHEMA_VERSION`, add a `Migration` |

## What is deliberately absent

No camera work, no sound design, no brand kits, no real shot/motion detection for
B-roll clip selection (a documented heuristic stands in — see
[media-providers.md](./media-providers.md)), no computer vision for image ranking
or masked cutouts. Those event types and refinements exist in the schema or are
noted as gaps — that is what keeps the format unified — but their feature flags
are off (camera/sound/branding) or their implementation is intentionally
simplified (B-roll clip selection, image ranking).

Milestone 6 (smart camera) is the next step.
