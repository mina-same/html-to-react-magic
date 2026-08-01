# Operations

## Running locally

```bash
npm install
cp .env.example .env      # set OPENAI_API_KEY
npm run caption-server    # API on :3001
npm run dev               # web app
```

Health check: `GET http://localhost:3001/health`

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | — | Whisper transcription and semantic analysis. Server-side only; never prefix with `VITE_`. |
| `OPENAI_ANALYSIS_MODEL` | `gpt-4o-mini` | Model for semantic analysis. Transcription always uses `whisper-1`. |
| `PEXELS_API_KEY` | — | Stock image and B-roll search. Get one free at pexels.com/api. |
| `MAX_IMAGE_SIZE_MB` | `20` | Downloaded stock image size limit |
| `MAX_VIDEO_SIZE_MB` | `150` | Downloaded stock video size limit |
| `CAPTION_SERVER_PORT` | `3001` | API port. Also forms the renderer's media allowlist. |
| `PROJECT_STORAGE_DIR` | `./storage/projects` | Project artefacts |
| `MAX_UPLOAD_SIZE_MB` | `500` | Upload limit |
| `PROJECT_RETENTION_HOURS` | `24` | Cleanup age |
| `MAX_CONCURRENT_TRANSCRIPTIONS` | `2` | STT admission control |
| `MAX_CONCURRENT_RENDERS` | `1` | Render slots |
| `LOG_LEVEL` | `info` | `debug` \| `info` \| `warn` \| `error` |
| `FFMPEG_PATH`, `FFPROBE_PATH` | auto | Override bundled binaries |

### Feature flags

Phases 0–3 ship enabled. Each flag admits its phase's event types through the
validator and renderer.

| Variable | Phase | Default |
|---|---|---|
| `FEATURE_CAPTIONS` | Phase 0 | on |
| `FEATURE_MOTION_GRAPHICS` | Phase 1 | **on** |
| `FEATURE_IMAGES` | Phase 2 | **on** |
| `FEATURE_BROLL` | Phase 3 | **on** |
| `FEATURE_CAMERA` | Phase 4 | off |
| `FEATURE_SOUND` | Phase 5 | off |
| `FEATURE_BRANDING` | Phase 6 | off |

Set to `1` or `true` to enable. Turning one on before its renderer exists
produces events that validate but draw nothing.

## Storage layout

```
storage/projects/<projectId>/
  project.json              Project record
  timeline.json             ← the durable edit
  source/video.<ext>
  audio/audio.mp3
  audio/chunks/             Only for files over 25 MB
  captions/transcript.json  ← the durable transcript
  captions/semantic-analysis.json  ← cached AI analysis
  captions/raw-transcription.json
  media/images/<providerAssetId>.jpg    ← downloaded stock images
  media/videos/<providerAssetId>.mp4    ← downloaded stock B-roll
  renders/final.mp4
```

`timeline.json` is written via a temp file and renamed, so a crash mid-write
cannot leave a truncated document that fails to parse on next read.

## API

| Method | Path | Notes |
|---|---|---|
| `POST` | `/api/projects` | Upload |
| `GET` | `/api/projects` | List |
| `GET/DELETE` | `/api/projects/:id` | |
| `GET` | `/api/projects/:id/video` | Range-capable; the renderer's source |
| `POST` | `/api/transcribe/:id` | Async: audio → STT → timeline |
| `GET` | `/api/projects/:id/timeline` | Read |
| `PUT` | `/api/projects/:id/timeline` | Replace; validated |
| `POST` | `/api/projects/:id/timeline/validate` | Dry-run |
| `POST` | `/api/projects/:id/timeline/rebuild` | Rebuild from transcript, discarding edits |
| `POST` | `/api/projects/:id/render` | Validates, then queues |
| `GET` | `/api/render-jobs/:jobId` | Progress |
| `GET` | `/api/projects/:id/download/video\|srt` | Export |
| `GET` | `/api/projects/:id/media/:kind/:filename` | Serves downloaded stock media (`kind` = `images`\|`videos`) |

A rejected timeline returns **422** with a `code` and the failing issues.

## Job states

`uploaded → extracting-audio → transcribing → analyzing → building-timeline →
ready → rendering → completed`, or `failed` at any point with an error recorded
on the project.

`analyzing` is skipped when `FEATURE_MOTION_GRAPHICS` is off. A failure there is
**non-critical**: it logs `semantic_analysis.skipped` and the project completes
as a captioned video with no graphics.

## Logging

Single-line JSON. Keys matching `api_key`, `authorization`, `secret`, `token`,
`password` or `signed_url` are redacted before serialisation.

Correlation fields: `projectId`, `jobId`, `runId`, `stage`. `logger.stage()`
wraps a pipeline stage and emits `stage.start` / `stage.ok` / `stage.failed` with
a duration.

Useful events: `transcript.built` (word/sentence counts, repair histogram),
`semantic_analysis.completed` (analysed, degraded, repair attempts, invalid
emphasis words, token usage), `planner.completed` (considered / accepted /
rejected), `timeline.built` (event count, hash), `timeline.repaired`,
`timeline.validation_failed`, `render.started`, `render.completed`.

The repair histogram on `transcript.built` is the fastest signal of a degrading
STT provider.

## Known operational limits

These are acceptable for a local/single-node MVP and are the first things to
replace when this needs to scale:

- **Render and transcription queues are in-memory.** Jobs are lost on restart.
- **Admission control is a polling loop**, not a real queue.
- **Storage is the local filesystem.** No object store.
- **Project state is JSON on disk.** No database, so no concurrent-write safety
  beyond the atomic timeline rename.
- **CORS allows any localhost origin.** Tighten before any non-local deployment.

## Troubleshooting

**Render times out with `delayRender()` … not cleared**
The video is not being served with Range support. Remotion cannot seek without
it.

**`Cannot find module '@engine/…'` during render**
`remotion.config.ts` declares those aliases separately from tsconfig. Check both.

**Timeline rejected with `FEATURE_DISABLED`**
Events from a phase whose flag is off. Enable the flag, or rebuild the timeline.

**No graphics appear, only captions**
Either `FEATURE_MOTION_GRAPHICS` is off, analysis failed (check for
`semantic_analysis.skipped`), or the planner rejected every opportunity — check
`planner.completed` and the stored `semantic-analysis.json`. A short clip has a
small event budget by design: 12 minor events per minute means a 10-second clip
gets 2.

**Two renders differ**
Something non-deterministic entered the renderer. Check for `<Video>` in place of
`<OffthreadVideo>`, or an animation driven by absolute frame number.
