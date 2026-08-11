import { apiFetch } from "./api";

export type AIFeature =
  | "content-generation"
  | "tts"
  | "image-generation"
  | "brand-extraction"
  | "profile-analysis"
  | "caption-transcription";

/**
 * Fire-and-forget log of a single AI call. Never throws — usage tracking
 * must not break the feature that used AI. `tokensUsed` is 0 for services
 * that don't report tokens (TTS, DALL-E, Whisper). The server attributes the
 * call to the signed-in user from the session, so no id needs to be passed.
 */
export function trackAIUsage(feature: AIFeature, model: string, tokensUsed = 0): void {
  apiFetch("/api/ai-usage", {
    method: "POST",
    body: JSON.stringify({ feature, model, tokensUsed: Math.max(0, tokensUsed | 0) }),
  }).catch((err) => console.warn("[trackAIUsage] failed:", err));
}

export interface AIUsageStats {
  totalTokens: number;
  callCount: number;
  lastUsed: string | null;
}

export async function getAIUsageStats(assocId: string): Promise<AIUsageStats> {
  return apiFetch(`/api/ai-usage?assocId=${assocId}`);
}
