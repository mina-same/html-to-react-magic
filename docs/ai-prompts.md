# AI prompts and the two-step design

`packages/ai-engine` — implemented (Milestone 2).

## Two steps, kept apart

**Step A — semantic analysis (a model).** The model explains the transcript:
categories, sentiment, emotion, importance, energy, keywords, visual concepts,
numbers worth showing, emphasis words, recommended treatment, confidence. It is
explicitly told not to mention assets, animations, colours, positions or timing.

**Step B — planning (code).** `packages/timeline-planner` converts that
understanding into timeline events.

Keeping them apart is what makes a bad result diagnosable: when a wrong icon
appears you can tell whether the model misread the sentence or the planner
misapplied a correct reading.

## Deviation: Step B is code, not a second model call

§18.1 describes Step B as a second LLM call driven by a planner prompt. It is
implemented in code instead. Three reasons:

1. **§18.2 already requires deterministic code for every constraint the planner
   touches** — timing, asset existence, density, conflicts, safe zones. Once
   those are code, the model's remaining job is arithmetic.
2. **It is testable.** `tests/unit/planner.test.ts` asserts the density and
   selection rules directly; a prompt could only be sampled.
3. **It halves cost and latency**, and removes a failure mode.

The semantic *judgement* — what a sentence means, what matters, what is
picturable — remains the model's, because that is the part that genuinely needs
it. The planner's output shape is identical to what an LLM planner would have to
produce, so reinstating one is a swap behind the same interface. If you do,
§10.7's requirements still apply: the prompt must carry allowed asset IDs,
allowed animation IDs, timestamps, style profile, existing events, density
limits, safe zones, examples, and a strict schema.

## Prompt versioning

Prompts live in `src/prompts/*.v1.ts`, never inline in business logic. The
version string (`semantic-analysis@1`) is:

- recorded on the analysis document
- recorded in `timeline.generation.promptVersion`
- part of the analysis cache key

Editing a prompt therefore invalidates cached analyses instead of silently
mixing outputs from two prompt generations.

## What the prompt enforces

The system prompt carries the rules that make output usable:

```
Return JSON only. No markdown, no fences, no commentary.
emphasisWords MUST be copied verbatim from the sentence. Never invent a word.
At most 2 emphasisWords per sentence; 3 only for an exceptional line.
importance is comparative across THIS video. Most sentences stay below 0.5.
recommendedTreatment must be "none" for most sentences.
numbers: only figures a viewer should remember.
visualConcepts must be concrete and picturable.
confidence must be honest.
Work in the transcript's own language. Do not translate.
```

## Output is never trusted

```
model → extractJson → per-sentence schema validation → reconcile → neutral fallback
```

- **`extractJson`** strips fences and recovers a balanced object, because models
  wrap JSON in prose despite instructions.
- **Per-sentence validation.** If the whole response fails to parse, individually
  valid sentences are salvaged rather than discarding the batch.
- **`reconcileEmphasisWords`** matches each candidate against the transcript's
  actual words and, when found, **returns the transcript's own spelling** —
  never the model's. Matching goes through `matchTier` (`packages/shared`),
  which folds case/punctuation/diacritics and strips Arabic clitics (`و`, `ال`,
  `بي`, …) before comparing, because those attach directly to the word:
  `والتبرع` and `تبرع` are the same noun, "donation", with and without "and"
  attached. A candidate that still doesn't resolve is dropped — the model does
  paraphrase and invent words, and a highlight referencing one that was never
  spoken can never be rendered. `selectIcon` in `packages/asset-library` uses
  the same tiering to match keywords against icon tags for the same reason.
- **Neutral fallback.** A sentence that fails everything gets
  `neutralAnalysis()` — importance 0, no treatment. An unanalysed sentence
  simply gets no graphics, which is an acceptable edit.

## Batching and repair

Sentences are analysed in batches of 25, so one malformed response cannot cost
the whole video and requests stay inside output-token limits.

Each batch gets one repair attempt (§18.3): the failure reason is sent back with
only the failed sentences and corrected JSON is requested. After that the batch
degrades to neutral. **A whole project is never regenerated because of one bad
sentence.**

## Failure is non-critical

`OpenAILLMProvider` raises `EditingError` with `critical: false`. If analysis
fails entirely — no API key, rate limited, model down — the pipeline logs
`semantic_analysis.skipped` and continues. The result is a correctly captioned
video with no graphics, not a failed job.

## Number parsing is not the model's job

`numbers.ts` is deterministic. Distinguishing `90%` from `$500` from `24 hours`
from `2027` is pattern matching, and it decides importance too — rejecting phone
numbers, product codes and URLs. The model only says whether a figure *matters*;
code decides what it *is* and how to format it.

## Caching

`analysisCacheKey` combines transcript identity with prompt version.
`getAnalysis` treats a mismatch on either as a cache miss rather than reusing
stale output.
