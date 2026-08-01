# Rendering

## Responsibility

The renderer reads a validated `TimelineDocument` and draws it. That is all.

It must never: call a model, search for media, choose an asset, group words,
invent timing, read the clock, use randomness, or fetch an arbitrary URL.

If you find yourself wanting to compute an editing decision inside a Remotion
component, that decision belongs in `packages/timeline-builder` or in the AI
planner instead.

## Composition

`TimelineVideo` (`src/remotion/compositions/TimelineVideo.tsx`) takes one prop:

```ts
{ timeline: TimelineDocument }
```

Duration, fps and resolution come from `timeline.metadata` via
`calculateMetadata`, rather than being passed alongside. A timeline therefore
cannot disagree with its own composition.

The composition splits events into two groups:

- **`video_source` / `audio_source`** — mounted directly, so Remotion manages
  media loading.
- **everything else** — wrapped in a `<Sequence>` and drawn through the registry,
  sorted by `zIndex` then `start` then `id` for a deterministic paint order.

## Event registry

`src/remotion/timeline/registry.tsx` maps event type → component.

```ts
const RENDERERS: Partial<Record<TimelineEventType, EventRenderer>> = {
  caption: (event, context) => <CaptionEventRenderer … />,
};
```

Types with no entry return `null` and are skipped. The validator already rejects
events from unshipped phases; this is the second line of defence, and it is what
guarantees AI output cannot crash the render process.

To add an event type: write the component, add one entry here. Nothing else in
the renderer changes.

## Determinism

**Use `<OffthreadVideo>`, never `<Video>`.**

This is not a style preference. It was measured: rendering the same timeline
twice with `<Video>` produced **180 of 180 differing frames**. The browser's
video element returns slightly different decoded pixels run-to-run when seeking
H.264. `<OffthreadVideo>` extracts each frame with FFmpeg instead.

With `<OffthreadVideo>`, two renders of the same timeline produce byte-identical
decoded frames:

```
video+captions out5: 324d672efebc26337c1c4fa5a272d823c60c00b69538146a7f3cde6cd06e7530
video+captions out6: 324d672efebc26337c1c4fa5a272d823c60c00b69538146a7f3cde6cd06e7530
```

Other determinism rules:

- Derive animation progress from the **event's own timing**, not the absolute
  frame number. `CaptionEventRenderer` computes `frame - activeSince * fps` so a
  word's pop animation is identical wherever the page sits in the video.
- Never call `Date.now()`, `Math.random()`, or read `navigator`.
- Always pass `extrapolateRight: "clamp"` to `interpolate()`.

## Scaling

Style values (font size, padding, offsets) are calibrated for a **1080px-wide**
composition and scaled linearly by `width / 1080`. This is the existing
convention and it is shared with the validator's geometry maths, so a safe-zone
check means what it says at any resolution.

## Media URL policy

Remotion may only load URLs matching the configured allowlist — project storage
served by the API, or `storage://`. The validator enforces this
(`UNAPPROVED_MEDIA_URL`); the renderer never fetches a provider URL directly.

Stock media must be downloaded through the media service first. That service does
not exist yet (Milestone 4) — the policy is enforced from now anyway.

Videos must be served with **HTTP Range support**, or Remotion cannot seek and
the render times out. `caption-server/routes/projects.ts` implements this.

## Webpack configuration

`remotion.config.ts` re-declares the `@engine/*` aliases, because Remotion bundles
with webpack and webpack does not read tsconfig `paths`. It also sets
`extensionAlias` so ESM-style `./events.js` specifiers resolve to `.ts` sources.

`__dirname` inside that file points at Remotion's own dist directory — the config
is eval'd from there — so paths resolve against `process.cwd()` instead.

## Compositions

| ID | Purpose |
|---|---|
| `TimelineVideo` | **The engine's only render target.** |
| `CaptionedVideo` | Legacy. Retained so projects created before the timeline migration still render. Remove once none remain. |
| `ContentVideo`, `LogoVideo`, `BrandedVideo` | Pre-existing `saaid` brand compositions, unrelated to the engine. |

## Rendering manually

```bash
npx remotion studio src/remotion/index.tsx
npx remotion render src/remotion/index.tsx TimelineVideo out.mp4 --props=timeline-props.json
```

where `timeline-props.json` is `{ "timeline": { … } }`.
