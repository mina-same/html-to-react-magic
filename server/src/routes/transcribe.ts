import { Router } from "express";
import * as fsp from "fs/promises";
import { logger, resolveFeatureFlags, toEditingError } from "@engine/shared";
import { analyzeTranscript, type SemanticAnalysisDocument } from "@engine/ai-engine";
import {
  getProject,
  updateProject,
  getAudioPath,
  getChunkDir,
  getRawTranscriptionPath,
} from "../services/project-service.js";
import { extractAudio } from "../services/media-service.js";
import { WhisperTranscriptionProvider } from "../providers/whisper-provider.js";
import { OpenAILLMProvider } from "../providers/openai-llm-provider.js";
import { PexelsImageProvider, PexelsVideoProvider } from "../providers/pexels-provider.js";
import { projectMediaDownloader } from "../services/media-download-service.js";
import {
  generateTimeline,
  saveAnalysis,
  saveTranscript,
} from "../services/timeline-service.js";
import { videoUrlFor } from "../services/render-service.js";
import type { TranscribeOptions } from "../types.js";
import { requireProjectAccess } from "../middleware/project-access.js";

const router = Router();

// Every `:id` here is a project id — authorize it once, for every route.
router.param("id", requireProjectAccess);

// Swapping these lines is the whole cost of changing vendor (§2.3).
const transcriptionProvider = new WhisperTranscriptionProvider(getChunkDir);
const llmProvider = new OpenAILLMProvider();
const imageProvider = new PexelsImageProvider();
const videoProvider = new PexelsVideoProvider();

router.post("/:id", async (req, res) => {
  const project = await getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  if (project.status === "transcribing" || project.status === "extracting-audio") {
    res.status(409).json({ error: "Transcription already in progress" });
    return;
  }

  const { language, prompt } = req.body as TranscribeOptions;

  // Long-running work continues after the response; the client polls status.
  res.json({ message: "Transcription started", projectId: project.id });
  void runPipeline(project.id, language, prompt);
});

/**
 * Audio extraction → transcription → timeline.
 *
 * The stages are sequential and each one records its outcome on the project,
 * so a failure is attributable to a specific stage rather than to "processing".
 */
async function runPipeline(
  projectId: string,
  language?: string,
  prompt?: string,
): Promise<void> {
  const log = logger.child({ projectId });

  try {
    const project = await getProject(projectId);
    if (!project) return;

    // ─── Audio ───────────────────────────────────────────────────────────────
    await updateProject(projectId, { status: "extracting-audio", error: undefined });
    const audioPath = getAudioPath(projectId);
    await log.stage("audio_extraction", () =>
      extractAudio(project.sourceVideoPath, audioPath),
    );

    // ─── Transcription ───────────────────────────────────────────────────────
    await updateProject(projectId, { status: "transcribing" });
    const transcript = await log.stage("transcription", () =>
      transcriptionProvider.transcribe({
        projectId,
        audioPath,
        duration: project.durationMs / 1000,
        language,
        prompt,
      }),
    );

    await saveTranscript(projectId, transcript);
    await fsp.writeFile(
      await getRawTranscriptionPath(projectId),
      JSON.stringify({ provider: transcript.provider, model: transcript.model }, null, 2),
    );

    // ─── Semantic analysis ───────────────────────────────────────────────────
    // Optional by design: if the model is unavailable or returns nonsense, the
    // project still completes as a captioned video (§19 critical vs optional).
    let analysis: SemanticAnalysisDocument | undefined;
    const flags = resolveFeatureFlags();
    if (flags.motion_graphics || flags.images || flags.broll) {
      await updateProject(projectId, { status: "analyzing" });
      try {
        const result = await log.stage("semantic_analysis", () =>
          analyzeTranscript({ provider: llmProvider, transcript }),
        );
        analysis = result.analysis;
        await saveAnalysis(projectId, analysis);
      } catch (error) {
        log.warn("semantic_analysis.skipped", {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    // ─── Timeline ────────────────────────────────────────────────────────────
    await updateProject(projectId, { status: "building-timeline" });
    const { issues } = await log.stage("timeline_build", async () =>
      generateTimeline({
        projectId,
        transcript,
        analysis,
        videoUrl: videoUrlFor(projectId),
        duration: project.durationMs / 1000,
        fps: project.fps,
        width: project.width,
        height: project.height,
        imageProvider,
        videoProvider,
        downloader: projectMediaDownloader(projectId),
      }),
    );

    // Captions are mirrored onto the project so the existing editor UI keeps
    // working while it is migrated to the timeline.
    await updateProject(projectId, {
      status: "ready",
      language: transcript.language,
      transcriptionPrompt: prompt,
      captions: transcript.words.map((word) => ({
        id: word.id,
        text: word.text,
        startMs: Math.round(word.start * 1000),
        endMs: Math.round(word.end * 1000),
        timestampMs: Math.round(word.start * 1000),
        confidence: word.confidence,
      })),
      captionStyle: {
        ...project.captionStyle,
        direction: transcript.textDirection,
      },
    });

    log.info("pipeline.completed", { warnings: issues.length });
  } catch (error) {
    const editingError = toEditingError(error, "TRANSCRIPTION_FAILED", {
      userMessage: "Processing failed for this video.",
      projectId,
    });
    log.error("pipeline.failed", editingError.toLogJSON());
    await updateProject(projectId, {
      status: "failed",
      error: editingError.userMessage,
    });
  }
}

export default router;
