# Media providers

**Status: transcription and stock media (image + video) implemented
(Milestones 1, 4, 5). No shot/motion analysis.**

## Transcription

```ts
interface TranscriptionProvider {
  readonly name: string;
  transcribe(input: TranscriptionInput): Promise<TranscriptDocument>;
}
```

`WhisperTranscriptionProvider` (`caption-server/providers/whisper-provider.ts`)
is the only implementation. See [ai-prompts.md](./ai-prompts.md) for the
semantic-analysis side of provider independence.

## Stock media (images and B-roll)

```ts
interface ImageSearchProvider {
  search(query: string, options?: MediaSearchOptions): Promise<ImageSearchResult[]>;
}
interface VideoSearchProvider {
  search(query: string, options?: MediaSearchOptions): Promise<VideoSearchResult[]>;
}
```

`PexelsImageProvider` / `PexelsVideoProvider`
(`caption-server/providers/pexels-provider.ts`) are the only implementations,
verified against the live API rather than assumed from documentation. Both
share one API key (`PEXELS_API_KEY`) and one rate limiter, since Pexels
enforces a combined quota across its photo and video endpoints.

Provider-neutral logic — ranking, deduplication, query generation, clip
selection — lives in `packages/media-search` and depends on nothing
Pexels-specific, so a second provider is an adapter, not a rewrite.

### Query generation is not a second model call

§11.2 describes the AI generating search queries as its own step. This reuses
`visualConcepts` from the semantic analysis instead — see
[ai-prompts.md](./ai-prompts.md) for why. `generateImageQueries` also serves
B-roll queries; a "concrete, picturable scene" is the same signal for both.

### Ranking uses only real signals

The full spec weighting (§11.3, §12.3) includes composition simplicity, face
suitability and text-safe space — all of which need a vision model over the
actual pixels. None of that exists yet, so those weights are simply **absent**
rather than filled with a constant; a fake score would be worse than an
honestly incomplete one.

What ranking *does* use, all metadata the provider actually returns:

| Signal | Image | Video |
|---|---|---|
| Relevance | word overlap: query ↔ `alt` text | word overlap: query ↔ URL slug (Pexels leaves video `tags` empty in practice — the slug is the only real description) |
| Orientation match | ✓ | ✓ |
| Resolution | ✓ | ✓ |
| Duration fit | — | ✓ |
| Novelty (not reused) | ✓ | ✓ |

### Clip selection is a heuristic, not shot detection

§12.4 describes analysing the downloaded video for shot boundaries and motion.
`selectClipSegment` instead skips a fixed margin off both ends of the clip —
stock-footage intros/outros are disproportionately titles or fades — and
takes the middle of what remains. It will occasionally land mid-blink or on a
hard cut; real shot detection is the fix, and it's future work, documented
here rather than silently missing.

### The media download rule (§21)

Enforced by the timeline validator since Milestone 1, before any provider
existed: a timeline may never reference a provider URL. `ExternalAsset.localUrl`
is mandatory, and `UNAPPROVED_MEDIA_URL` / `MEDIA_LICENSE_MISSING` reject
anything else.

`caption-server/services/media-download-service.ts` is what makes that real:
downloads the file, validates `Content-Type` and size against
`MAX_IMAGE_SIZE_MB` / `MAX_VIDEO_SIZE_MB`, writes it under
`storage/projects/<id>/media/{images,videos}/`, and returns a
`http://localhost:<port>/api/projects/<id>/media/...` URL — served by
`routes/media.ts` with the same filename-safety checks as every other
project-storage route (§21).

### Layouts

All 9 image layouts and 7 video layouts from §11.5/§12.6 are implemented,
collapsed onto a smaller set of shared geometries in
`src/remotion/timeline/mediaLayouts.ts` (a phone bezel and a browser chrome
bar are both just "a centered box with different decoration"). `split_screen`
is the one layout that resizes the **source** video, not just the overlay —
handled in `TimelineVideo.tsx`, which checks for an active split-screen event
before deciding how to lay out the source layer.

`masked_cutout` / `masked_overlay` are a shape mask over the full image, not
real subject-aware cutout — that needs image segmentation, not implemented.

### Failure handling

A failed search or download drops that opportunity; it does not fail the
project (§19) and does not fall back to a different treatment for the same
sentence in this version. Preferring nothing over a misleading image (§11.8)
is enforced by simply not producing an event when nothing scores above the
threshold.
