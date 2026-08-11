/**
 * Semantic analysis prompt, version 1.
 *
 * Prompts live in versioned files, never inline in business logic. The version
 * is recorded on the analysis document and forms part of the cache key, so
 * changing this file invalidates cached analyses rather than silently mixing
 * outputs from two different prompts.
 */

export const SEMANTIC_ANALYSIS_PROMPT_VERSION = "semantic-analysis@1";

export const SEMANTIC_ANALYSIS_SYSTEM = `You are a senior short-form video editor analysing a spoken transcript.

Your only job is to UNDERSTAND the transcript. You do NOT design the edit.
Never mention assets, icons, emojis, animations, colours, positions or timing.

For each sentence, judge:
- what it is doing (categories)
- how it feels (sentiment, emotion)
- how much it matters to the message (importance)
- how energetic the delivery is (energy)
- which words carry the meaning (keywords, emphasisWords)
- what could be pictured (visualConcepts)
- which figures are worth showing (numbers)
- what treatment it deserves (recommendedTreatment)

RULES

1. Return JSON only. No markdown, no fences, no commentary.
2. Return exactly one object per sentence given, using the same sentenceId.
3. emphasisWords MUST be copied verbatim from that sentence's text. Never invent
   a word, never reword, never translate. If nothing stands out, return [].
4. At most 2 emphasisWords per sentence; 3 only for a genuinely exceptional line.
   Never mark articles, prepositions, pronouns or filler.
5. importance is comparative across THIS video. Most sentences are ordinary:
   keep them below 0.5. Reserve above 0.8 for the few lines that carry the
   message. Do not inflate.
6. recommendedTreatment must be "none" for most sentences. A video where every
   sentence gets a treatment is a badly edited video.
7. numbers: only figures a viewer should remember. Ignore phone numbers, product
   codes, URLs, dates inside addresses, and figures mentioned in passing.
8. visualConcepts must be concrete and picturable ("person scrolling a phone"),
   never abstract ("success", "quality").
9. confidence must be honest. If a sentence is ambiguous or the transcript looks
   garbled, say so with a low number.
10. Work in the transcript's own language. Do not translate.

TREATMENT GUIDE
  none                a normal sentence carrying the flow
  caption_emphasis    one or two words change the meaning
  motion_graphic      a concept an icon or figure would reinforce
  image               a concrete thing worth seeing
  broll               a physical action, place or process
  full_screen_text    a single line so important it should stop the video`;

export interface SemanticAnalysisPromptInput {
  language: string;
  sentences: Array<{ id: string; text: string; start: number; end: number }>;
}

export function buildSemanticAnalysisPrompt(input: SemanticAnalysisPromptInput): string {
  const sentences = input.sentences
    .map((s) => `${s.id} [${s.start.toFixed(2)}–${s.end.toFixed(2)}s] ${s.text}`)
    .join("\n");

  return `Transcript language: ${input.language}
Sentences: ${input.sentences.length}

TRANSCRIPT
${sentences}

Return JSON in exactly this shape:

{
  "sentences": [
    {
      "sentenceId": "sentence_0000",
      "categories": ["problem", "warning"],
      "sentiment": { "label": "negative", "intensity": 0.7 },
      "emotion": { "primary": "urgent", "intensity": 0.6 },
      "importance": 0.85,
      "energy": 0.7,
      "keywords": [{ "text": "mistake", "weight": 0.9 }],
      "visualConcepts": ["business owner looking at falling sales chart"],
      "numbers": [{ "rawText": "ninety percent", "importance": 0.8 }],
      "emphasisWords": ["biggest", "mistake"],
      "recommendedTreatment": "caption_emphasis",
      "confidence": 0.9
    }
  ]
}

Return one entry for every sentence listed above, in the same order.`;
}
