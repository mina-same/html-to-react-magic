# Testing

```bash
npm test           # vitest run
npm run test:watch
npm run typecheck  # root + caption-server
```

**Current: 248 tests across 14 files, all passing.**

## What is covered

| File | Focus |
|---|---|
| `tests/unit/normalization.test.ts` | Malformed provider output, overlaps, clamping, ID stability, RTL detection |
| `tests/unit/segmentation.test.ts` | Punctuation, pauses, length ceiling, speaker changes, full word coverage |
| `tests/unit/captions.test.ts` | Page grouping, hold behaviour, token↔word links, no words lost |
| `tests/unit/validators.test.ts` | All 32 validation rules |
| `tests/unit/repair.test.ts` | Each repair action, idempotence, no input mutation |
| `tests/unit/golden-timeline.test.ts` | End-to-end characteristics, determinism, subtitle export |
| `tests/unit/migrations.test.ts` | Version comparison, load path, chain integrity |
| `tests/unit/numbers.test.ts` | Number classification, importance scoring, rejection of phone numbers / codes / URLs |
| `tests/unit/asset-library.test.ts` | Pack completeness, fallback, registries, icon selection |
| `tests/unit/planner.test.ts` | Opportunity scoring, one-treatment-per-sentence, event budget, provenance |
| `tests/unit/text-matching.test.ts` | Arabic clitic stripping, match tiers, emphasis-word reconciliation, log redaction |
| `tests/unit/sanitize.test.ts` | Normalizes near-miss model enum values (regression cases from a real API response) |
| `tests/unit/media-search.test.ts` | Query generation, image/video ranking, clip selection, dedup |
| `tests/unit/plan-media.test.ts` | Image/B-roll planner with stub providers — acceptance, budget, graceful search failure |

## Fixtures

`tests/fixtures/transcripts.ts` and `tests/fixtures/timelines.ts`.

Every non-deterministic field is pinned — fixed `createdAt`, fixed
`transcriptId`, fixed `runId`. Without that, golden tests fail on every clock
tick and the team learns to ignore them.

`MALFORMED_WORDS` deliberately contains an empty token, an overlap, an inverted
range, and a word past the media end. Real STT output contains all of these.

## Golden timeline tests

These assert **characteristics**, not byte-for-byte output:

- the timeline passes validation
- exactly one video source, spanning the full duration
- only Phase 0 event types are present
- no event escapes the timeline duration
- density limits are respected
- Arabic input resolves `direction` to `rtl` at build time, never leaving `auto`
  in the document
- the same input produces an identical timeline and hash

Exact-match assertions were avoided on purpose. They break on every harmless
tuning change, and the reflex becomes "regenerate the golden" without reading the
diff.

## Determinism verification

Unit-level determinism is asserted in `golden-timeline.test.ts`.

Render-level determinism is verified manually, because it needs FFmpeg, a real
video and a headless browser:

```bash
# 1. a source video
ffmpeg -f lavfi -i "testsrc=size=1080x1920:rate=30:duration=6" \
       -f lavfi -i "sine=frequency=440:duration=6" \
       -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest -y source.mp4

# 2. serve it WITH RANGE SUPPORT — Remotion cannot seek without it
#    (python -m http.server will not work)

# 3. render twice, compare decoded frames
for i in 1 2; do
  npx remotion render src/remotion/index.tsx TimelineVideo out$i.mp4 --props=props.json
  ffmpeg -i out$i.mp4 -f rawvideo -pix_fmt rgb24 - 2>/dev/null | shasum -a 256
done
```

The two hashes must match. This check is what caught the `<Video>` vs
`<OffthreadVideo>` problem described in [rendering.md](./rendering.md) — it is
worth re-running after any renderer change.

## Not yet covered

- **Visual regression.** No golden-frame comparison exists. Worth adding once
  Milestone 3 introduces animated overlays, where a subtle layout regression is
  easy to miss.
- **HTTP route tests.** The Express routes have no integration tests; they are
  thin, but `validateOrThrow` being reachable on every render path is worth
  asserting directly.
- **React components.** The caption editor UI is untested.
- **Provider adapters.** `WhisperTranscriptionProvider` and `OpenAILLMProvider`
  need mocked-SDK tests, particularly the chunk-merge and retry paths.
- **`analyzeTranscript` end to end.** The batching, salvage and repair paths are
  only exercised indirectly; a stub `LLMProvider` returning malformed JSON would
  cover them directly.

## Adding a test

Put unit tests in `tests/unit/`. Import through the `@engine/*` alias, never a
relative path into `packages/` — the alias is what proves the module boundary
holds.
