import OpenAI from "openai";
import { EditingError, logger } from "@engine/shared";
import type {
  LLMCompletionRequest,
  LLMCompletionResponse,
  LLMProvider,
} from "@engine/ai-engine";

/**
 * OpenAI chat-completions adapter (§2.3).
 *
 * Everything vendor-specific lives here: the SDK, the JSON response mode, the
 * retry policy for rate limits. The engine depends on `LLMProvider` only.
 */

const DEFAULT_MODEL = process.env.OPENAI_ANALYSIS_MODEL ?? "gpt-4o-mini";
const MAX_ATTEMPTS = 3;

export class OpenAILLMProvider implements LLMProvider {
  readonly name = "openai";

  constructor(private readonly model: string = DEFAULT_MODEL) {}

  async complete(
    request: LLMCompletionRequest,
  ): Promise<LLMCompletionResponse> {
    const client = this.client();
    const log = logger.child({
      stage: "semantic_analysis",
      promptVersion: request.promptVersion,
    });

    let lastError: unknown;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const response = await client.chat.completions.create({
          model: this.model,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user },
          ],
          temperature: request.temperature ?? 0.2,
          max_tokens: request.maxOutputTokens ?? 4000,
          // Constrains the model to syntactically valid JSON. It says nothing
          // about the *shape*, which is still validated against the schema.
          ...(request.json
            ? { response_format: { type: "json_object" as const } }
            : {}),
        });

        const text = response.choices[0]?.message?.content ?? "";
        if (!text.trim()) throw new Error("Model returned an empty response");

        return {
          text,
          model: response.model,
          usage: {
            inputTokens: response.usage?.prompt_tokens,
            outputTokens: response.usage?.completion_tokens,
          },
        };
      } catch (error) {
        lastError = error;
        const status = (error as { status?: number }).status;

        // 4xx other than rate limiting will fail identically on a retry.
        if (status !== undefined && status !== 429 && status < 500) break;

        if (attempt < MAX_ATTEMPTS) {
          const backoffMs = 500 * 2 ** (attempt - 1);
          log.warn("llm.retrying", { attempt, status, backoffMs });
          await new Promise((resolve) => setTimeout(resolve, backoffMs));
        }
      }
    }

    throw new EditingError("AI_RESPONSE_INVALID", {
      userMessage:
        "The AI analysis step failed. The video was captioned without graphics.",
      technicalMessage:
        lastError instanceof Error ? lastError.message : String(lastError),
      stage: "semantic_analysis",
      retryable: true,
      // Analysis is an enhancement: losing it costs graphics, not the video.
      critical: false,
      cause: lastError,
    });
  }

  private client(): OpenAI {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new EditingError("AI_RESPONSE_INVALID", {
        userMessage: "AI analysis is not configured on this server.",
        technicalMessage: "OPENAI_API_KEY is not set",
        stage: "semantic_analysis",
        retryable: false,
        critical: false,
      });
    }
    return new OpenAI({ apiKey });
  }
}
