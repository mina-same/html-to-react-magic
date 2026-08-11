/**
 * Structured pipeline errors (§19).
 *
 * Every failure carries a machine-readable code, a message safe to show a
 * user, and a technical message for logs. Critical and optional failures are
 * distinguished so that one failed stock image cannot fail a whole project.
 */

export type EditingErrorCode =
  | "INVALID_MEDIA"
  | "TRANSCRIPTION_FAILED"
  | "INVALID_TRANSCRIPT"
  | "AI_RESPONSE_INVALID"
  | "TIMELINE_VALIDATION_FAILED"
  | "ASSET_NOT_FOUND"
  | "MEDIA_DOWNLOAD_FAILED"
  | "MEDIA_LICENSE_MISSING"
  | "RENDER_FAILED"
  | "STORAGE_FAILED"
  | "JOB_CANCELLED";

/** Pipeline stage names, aligned with the job state machine. */
export type PipelineStage =
  | "upload"
  | "media_inspection"
  | "transcription"
  | "transcript_normalization"
  | "semantic_analysis"
  | "media_search"
  | "timeline_build"
  | "timeline_validation"
  | "render_preview"
  | "render_final"
  | "export";

export interface EditingErrorOptions {
  /** Message safe to surface to an end user. */
  userMessage: string;
  /** Detailed message for logs and developers. */
  technicalMessage?: string;
  projectId?: string;
  stage?: PipelineStage;
  /** Whether retrying the same stage could plausibly succeed. */
  retryable?: boolean;
  /**
   * `false` means the pipeline can continue without this result — a single
   * missing B-roll clip, for example. Defaults to `true`.
   */
  critical?: boolean;
  cause?: unknown;
  metadata?: Record<string, unknown>;
}

export class EditingError extends Error {
  readonly code: EditingErrorCode;
  readonly userMessage: string;
  readonly technicalMessage: string;
  readonly projectId?: string;
  readonly stage?: PipelineStage;
  readonly retryable: boolean;
  readonly critical: boolean;
  readonly metadata: Record<string, unknown>;

  constructor(code: EditingErrorCode, options: EditingErrorOptions) {
    super(options.technicalMessage ?? options.userMessage, { cause: options.cause });
    this.name = "EditingError";
    this.code = code;
    this.userMessage = options.userMessage;
    this.technicalMessage = options.technicalMessage ?? options.userMessage;
    this.projectId = options.projectId;
    this.stage = options.stage;
    this.retryable = options.retryable ?? false;
    this.critical = options.critical ?? true;
    this.metadata = options.metadata ?? {};
  }

  /** Shape sent to API clients — never includes the cause or stack. */
  toClientJSON() {
    return {
      code: this.code,
      message: this.userMessage,
      stage: this.stage,
      retryable: this.retryable,
    };
  }

  /** Shape written to structured logs. */
  toLogJSON() {
    return {
      code: this.code,
      userMessage: this.userMessage,
      technicalMessage: this.technicalMessage,
      projectId: this.projectId,
      stage: this.stage,
      retryable: this.retryable,
      critical: this.critical,
      metadata: this.metadata,
      cause: this.cause instanceof Error ? this.cause.message : this.cause,
    };
  }
}

export function isEditingError(value: unknown): value is EditingError {
  return value instanceof EditingError;
}

/** Wraps an unknown thrown value into an EditingError without losing detail. */
export function toEditingError(
  error: unknown,
  code: EditingErrorCode,
  options: Omit<EditingErrorOptions, "cause" | "technicalMessage">,
): EditingError {
  if (isEditingError(error)) return error;
  return new EditingError(code, {
    ...options,
    technicalMessage: error instanceof Error ? error.message : String(error),
    cause: error,
  });
}
