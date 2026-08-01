import OpenAI from "openai";
import * as fsp from "fs/promises";
import * as path from "path";
import {
  buildTranscript,
  mergeChunkedWords,
  type RawTranscriptWord,
  type TranscriptDocument,
  type TranscriptionInput,
  type TranscriptionProvider,
} from "@engine/transcript";
import { EditingError, logger } from "@engine/shared";
import { splitAudio } from "../services/media-service.js";

/**
 * OpenAI Whisper adapter (§2.3).
 *
 * Everything vendor-specific is contained here: the SDK, the 25 MB request
 * limit, the chunking that limit forces, and Whisper's lack of per-word
 * confidence scores. Callers depend on `TranscriptionProvider` and can swap in
 * Deepgram or AssemblyAI without touching the pipeline.
 */

const OPENAI_MAX_BYTES = 25 * 1024 * 1024;
const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT_TRANSCRIPTIONS ?? "2");

/** Whisper reports no confidence, so a neutral-high default is assumed. */
const ASSUMED_CONFIDENCE = 0.9;

interface WhisperWord {
  word: string;
  start: number;
  end: number;
}

let activeTranscriptions = 0;

export class WhisperTranscriptionProvider implements TranscriptionProvider {
  readonly name = "openai-whisper";
  private readonly model = "whisper-1";

  constructor(private readonly chunkDirFor: (projectId: string) => string) {}

  async transcribe(input: TranscriptionInput): Promise<TranscriptDocument> {
    const log = logger.child({ projectId: input.projectId, stage: "transcription" });

    // Crude admission control. A real queue replaces this when the worker
    // process lands; until then it stops a burst of uploads from exhausting
    // the rate limit.
    while (activeTranscriptions >= MAX_CONCURRENT) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    activeTranscriptions++;

    try {
      const client = this.client();
      const stat = await fsp.stat(input.audioPath);
      const rawWords =
        stat.size <= OPENAI_MAX_BYTES
          ? await this.transcribeFile(client, input.audioPath, 0, input)
          : await this.transcribeChunked(client, input, log);

      const { transcript, repairs } = buildTranscript({
        projectId: input.projectId,
        words: rawWords,
        duration: input.duration,
        language: input.language ?? "en",
        provider: this.name,
        model: this.model,
      });

      log.info("transcript.built", {
        words: transcript.words.length,
        sentences: transcript.sentences.length,
        repairs,
      });

      return transcript;
    } catch (error) {
      if (error instanceof EditingError) throw error;
      throw new EditingError("TRANSCRIPTION_FAILED", {
        userMessage: "We could not transcribe this video. Please try again.",
        technicalMessage: error instanceof Error ? error.message : String(error),
        projectId: input.projectId,
        stage: "transcription",
        retryable: true,
        cause: error,
      });
    } finally {
      activeTranscriptions--;
    }
  }

  private client(): OpenAI {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new EditingError("TRANSCRIPTION_FAILED", {
        userMessage: "Transcription is not configured on this server.",
        technicalMessage: "OPENAI_API_KEY is not set",
        stage: "transcription",
        retryable: false,
      });
    }
    return new OpenAI({ apiKey });
  }

  /** Transcribes one file, shifting timestamps by `offsetSeconds`. */
  private async transcribeFile(
    client: OpenAI,
    filePath: string,
    offsetSeconds: number,
    input: TranscriptionInput,
    previousText?: string,
  ): Promise<RawTranscriptWord[]> {
    const buffer = await fsp.readFile(filePath);
    const response = await client.audio.transcriptions.create({
      file: new File([new Uint8Array(buffer)], path.basename(filePath), { type: "audio/mpeg" }),
      model: this.model,
      response_format: "verbose_json",
      timestamp_granularities: ["word", "segment"],
      language: input.language || undefined,
      // Feeding the tail of the previous chunk keeps proper nouns and jargon
      // consistent across a chunk boundary.
      prompt:
        [previousText, input.prompt].filter(Boolean).join(" ").slice(-500) || undefined,
    });

    const words = (response as unknown as { words?: WhisperWord[] }).words ?? [];
    return words.map((word) => ({
      text: word.word,
      start: word.start + offsetSeconds,
      end: word.end + offsetSeconds,
      confidence: ASSUMED_CONFIDENCE,
    }));
  }

  /** Splits oversized audio, transcribes sequentially, then merges. */
  private async transcribeChunked(
    client: OpenAI,
    input: TranscriptionInput,
    log: ReturnType<typeof logger.child>,
  ): Promise<RawTranscriptWord[]> {
    const chunkDir = this.chunkDirFor(input.projectId);
    const chunks = await splitAudio(input.audioPath, chunkDir);
    log.info("transcription.chunked", { chunks: chunks.length });

    const results: RawTranscriptWord[][] = [];
    let previousText = "";

    for (const chunk of chunks) {
      const words = await this.transcribeFile(
        client,
        chunk.path,
        chunk.startMs / 1000,
        input,
        previousText,
      );
      results.push(words);
      previousText = words
        .slice(-10)
        .map((w) => w.text)
        .join(" ");
    }

    return mergeChunkedWords(results);
  }
}
