import * as fsp from "fs/promises";
import * as path from "path";
import { EditingError, logger } from "@engine/shared";
import type {
  ImageSearchResult,
  MediaDownloader,
  VideoDownloadOption,
  VideoSearchResult,
} from "@engine/media-search";
import { projectDir } from "./project-service.js";

/**
 * Downloads and validates third-party media (§11.7, §21).
 *
 * A timeline may never reference a provider URL directly — §21 forbids the
 * renderer from fetching arbitrary remote hosts, and a provider's CDN link can
 * change or expire out from under a stored project. Everything selected by
 * the planner is downloaded here first and referenced by a local,
 * server-controlled URL from then on.
 */

const MAX_IMAGE_BYTES = Number(process.env.MAX_IMAGE_SIZE_MB ?? "20") * 1024 * 1024;
const MAX_VIDEO_BYTES = Number(process.env.MAX_VIDEO_SIZE_MB ?? "150") * 1024 * 1024;

export type MediaKind = "images" | "videos";

export interface DownloadedMedia {
  /** Absolute path on disk. */
  localPath: string;
  /** Server-controlled URL the renderer and validator may reference. */
  localUrl: string;
  sizeBytes: number;
  contentType: string;
}

export function mediaDir(projectId: string, kind: MediaKind): string {
  return path.join(projectDir(projectId), "media", kind);
}

/** Filenames are `<providerAssetId><ext>` — safe by construction, checked anyway (§21). */
const SAFE_FILENAME = /^[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/;

/**
 * Origin-relative on purpose: this URL is persisted in the timeline and later
 * loaded by a browser, which resolves it against whatever host is serving the
 * app. An absolute `http://localhost:PORT` URL pointed the *viewer's* machine
 * at a port nothing was listening on, so media never loaded anywhere except a
 * developer's own laptop. The renderer, which has no page origin, converts
 * these back to absolute — see `absolutizeTimelineUrls` in render-service.
 */
export function mediaUrlFor(projectId: string, kind: MediaKind, filename: string): string {
  return `/api/projects/${projectId}/media/${kind}/${filename}`;
}

export interface DownloadOptions {
  projectId: string;
  kind: MediaKind;
  url: string;
  /** Used to name the file on disk; typically the provider's asset ID. */
  providerAssetId: string;
  /** Content-Type prefix the response must match, e.g. "image/" or "video/". */
  expectedContentTypePrefix: string;
}

/**
 * Downloads one asset, validating type and size before it touches disk.
 * Idempotent: a second call for the same provider asset returns the existing
 * file rather than re-downloading it.
 */
export async function downloadMedia(options: DownloadOptions): Promise<DownloadedMedia> {
  const { projectId, kind, url, providerAssetId, expectedContentTypePrefix } = options;
  const log = logger.child({ projectId, stage: "media_search" });
  const maxBytes = kind === "images" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;

  const ext = extensionFromUrl(url, kind);
  const filename = `${sanitizeId(providerAssetId)}${ext}`;
  if (!SAFE_FILENAME.test(filename)) {
    throw new EditingError("MEDIA_DOWNLOAD_FAILED", {
      userMessage: "This media asset could not be saved.",
      technicalMessage: `Unsafe filename derived from provider asset ID: "${filename}"`,
      projectId,
      stage: "media_search",
      critical: false,
    });
  }

  const dir = mediaDir(projectId, kind);
  const localPath = path.join(dir, filename);

  const existing = await fsp.stat(localPath).catch(() => null);
  if (existing) {
    return {
      localPath,
      localUrl: mediaUrlFor(projectId, kind, filename),
      sizeBytes: existing.size,
      contentType: expectedContentTypePrefix + (kind === "images" ? "jpeg" : "mp4"),
    };
  }

  let response: Response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw new EditingError("MEDIA_DOWNLOAD_FAILED", {
      userMessage: "Could not download this media asset.",
      technicalMessage: error instanceof Error ? error.message : String(error),
      projectId,
      stage: "media_search",
      retryable: true,
      critical: false,
      cause: error,
    });
  }

  if (!response.ok || !response.body) {
    throw new EditingError("MEDIA_DOWNLOAD_FAILED", {
      userMessage: "Could not download this media asset.",
      technicalMessage: `${url} → HTTP ${response.status}`,
      projectId,
      stage: "media_search",
      retryable: response.status >= 500,
      critical: false,
    });
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.startsWith(expectedContentTypePrefix)) {
    throw new EditingError("MEDIA_DOWNLOAD_FAILED", {
      userMessage: "The downloaded file was not the expected media type.",
      technicalMessage: `Expected "${expectedContentTypePrefix}*", got "${contentType}" from ${url}`,
      projectId,
      stage: "media_search",
      critical: false,
    });
  }

  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > maxBytes) {
    throw new EditingError("MEDIA_DOWNLOAD_FAILED", {
      userMessage: "This media asset is too large.",
      technicalMessage: `${declaredLength} bytes exceeds the ${maxBytes} byte limit for ${kind}`,
      projectId,
      stage: "media_search",
      critical: false,
    });
  }

  await fsp.mkdir(dir, { recursive: true });
  const tempPath = `${localPath}.tmp`;

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > maxBytes) {
    throw new EditingError("MEDIA_DOWNLOAD_FAILED", {
      userMessage: "This media asset is too large.",
      technicalMessage: `Downloaded ${buffer.byteLength} bytes, exceeding the ${maxBytes} byte limit`,
      projectId,
      stage: "media_search",
      critical: false,
    });
  }
  if (buffer.byteLength === 0) {
    throw new EditingError("MEDIA_DOWNLOAD_FAILED", {
      userMessage: "The downloaded media asset was empty.",
      technicalMessage: `Zero-byte response from ${url}`,
      projectId,
      stage: "media_search",
      critical: false,
    });
  }

  await fsp.writeFile(tempPath, buffer);
  await fsp.rename(tempPath, localPath);

  log.info("media.downloaded", { kind, providerAssetId, bytes: buffer.byteLength });

  return {
    localPath,
    localUrl: mediaUrlFor(projectId, kind, filename),
    sizeBytes: buffer.byteLength,
    contentType,
  };
}

function extensionFromUrl(url: string, kind: MediaKind): string {
  const match = new URL(url).pathname.match(/\.([a-zA-Z0-9]+)$/);
  if (match) return `.${match[1].toLowerCase()}`;
  return kind === "images" ? ".jpg" : ".mp4";
}

function sanitizeId(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, "");
}

/** Real `MediaDownloader` — the only implementation the pipeline uses in production. */
export const projectMediaDownloader = (projectId: string): MediaDownloader => ({
  async downloadImage(result: ImageSearchResult) {
    const downloaded = await downloadMedia({
      projectId,
      kind: "images",
      url: result.downloadUrl,
      providerAssetId: result.providerAssetId,
      expectedContentTypePrefix: "image/",
    });
    return { localUrl: downloaded.localUrl };
  },

  async downloadVideo(result: VideoSearchResult, file: VideoDownloadOption) {
    const downloaded = await downloadMedia({
      projectId,
      kind: "videos",
      url: file.url,
      providerAssetId: result.providerAssetId,
      expectedContentTypePrefix: "video/",
    });
    return { localUrl: downloaded.localUrl };
  },
});

/** Resolves a requested filename to a safe on-disk path, or `undefined` if unsafe (§21). */
export function resolveSafeMediaPath(
  projectId: string,
  kind: MediaKind,
  filename: string,
): string | undefined {
  if (!SAFE_FILENAME.test(filename)) return undefined;
  const dir = mediaDir(projectId, kind);
  const resolved = path.resolve(dir, filename);
  if (!resolved.startsWith(path.resolve(dir) + path.sep)) return undefined;
  return resolved;
}
