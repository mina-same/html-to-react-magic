/**
 * LLM provider interface (§2.3).
 *
 * The engine depends on this, never on a vendor SDK. Implementations live in
 * `caption-server/providers/`.
 */

export interface LLMCompletionRequest {
  system: string;
  user: string;
  /** Identifies the prompt version in logs and cache keys. */
  promptVersion: string;
  /** Ask the provider to constrain output to JSON where it supports that. */
  json?: boolean;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface LLMCompletionResponse {
  text: string;
  model: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
  };
}

export interface LLMProvider {
  readonly name: string;
  complete(request: LLMCompletionRequest): Promise<LLMCompletionResponse>;
}

/**
 * Extracts a JSON object or array from a model response.
 *
 * Models wrap JSON in prose or fences despite instructions not to, so the raw
 * text is never trusted. This only recovers the payload — validation against
 * the schema still happens afterwards (§2.4).
 */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();

  // Strip ```json … ``` fences.
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    // Fall back to the outermost balanced object or array.
    const start = candidate.search(/[[{]/);
    if (start === -1) throw new Error("No JSON found in model response");

    const opener = candidate[start];
    const closer = opener === "{" ? "}" : "]";
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < candidate.length; i++) {
      const char = candidate[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        continue;
      }
      if (char === '"') inString = !inString;
      if (inString) continue;
      if (char === opener) depth++;
      if (char === closer) depth--;
      if (depth === 0) {
        return JSON.parse(candidate.slice(start, i + 1));
      }
    }
    throw new Error("Unbalanced JSON in model response");
  }
}
