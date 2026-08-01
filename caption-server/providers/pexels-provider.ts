import { EditingError, logger } from "@engine/shared";
import {
  orientationOf,
  type ImageSearchProvider,
  type ImageSearchResult,
  type MediaSearchOptions,
  type VideoDownloadOption,
  type VideoSearchProvider,
  type VideoSearchResult,
} from "@engine/media-search";

/**
 * Pexels adapter (§2.3) — the only implementation of `ImageSearchProvider`
 * and `VideoSearchProvider` today. Shapes below match the live API, verified
 * directly against `api.pexels.com` rather than assumed from documentation.
 *
 * Both providers share one API key and one rate limiter, since Pexels
 * enforces a combined quota across its photo and video endpoints.
 */

const BASE_URL = "https://api.pexels.com";
const DEFAULT_PER_PAGE = 10;
const LICENSE = "pexels-license"; // https://www.pexels.com/license/ — free to use, attribution appreciated

// ─── Rate limiting ───────────────────────────────────────────────────────────

/** Pexels' free tier is 200 requests/hour; this keeps a wide safety margin. */
const MIN_REQUEST_INTERVAL_MS = 400;
let lastRequestAt = 0;

async function throttle(): Promise<void> {
  const wait = lastRequestAt + MIN_REQUEST_INTERVAL_MS - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastRequestAt = Date.now();
}

function apiKey(): string {
  const key = process.env.PEXELS_API_KEY;
  if (!key) {
    throw new EditingError("MEDIA_DOWNLOAD_FAILED", {
      userMessage: "Image search is not configured on this server.",
      technicalMessage: "PEXELS_API_KEY is not set",
      stage: "media_search",
      retryable: false,
      critical: false,
    });
  }
  return key;
}

async function pexelsFetch(path: string): Promise<unknown> {
  await throttle();
  const response = await fetch(`${BASE_URL}${path}`, {
    headers: { Authorization: apiKey() },
  });

  if (!response.ok) {
    throw new EditingError("MEDIA_DOWNLOAD_FAILED", {
      userMessage: "Media search failed.",
      technicalMessage: `Pexels ${path} → HTTP ${response.status}`,
      stage: "media_search",
      retryable: response.status === 429 || response.status >= 500,
      critical: false,
    });
  }

  return response.json();
}

// ─── Images ──────────────────────────────────────────────────────────────────

interface PexelsPhoto {
  id: number;
  width: number;
  height: number;
  url: string;
  photographer: string;
  avg_color: string | null;
  alt: string | null;
  src: { original: string; large2x: string };
}

export class PexelsImageProvider implements ImageSearchProvider {
  readonly name = "pexels";

  async search(query: string, options?: MediaSearchOptions): Promise<ImageSearchResult[]> {
    const params = new URLSearchParams({
      query,
      per_page: String(options?.perPage ?? DEFAULT_PER_PAGE),
    });
    if (options?.orientation) params.set("orientation", options.orientation);

    const log = logger.child({ stage: "media_search", provider: this.name });
    try {
      const data = (await pexelsFetch(`/v1/search?${params}`)) as { photos: PexelsPhoto[] };
      return data.photos.map(toImageResult);
    } catch (error) {
      log.warn("image_search.failed", {
        query,
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }
}

function toImageResult(photo: PexelsPhoto): ImageSearchResult {
  return {
    provider: "pexels",
    providerAssetId: String(photo.id),
    previewUrl: photo.src.large2x,
    downloadUrl: photo.src.original,
    width: photo.width,
    height: photo.height,
    orientation: orientationOf(photo.width, photo.height),
    photographer: photo.photographer,
    sourcePageUrl: photo.url,
    license: LICENSE,
    dominantColor: photo.avg_color ?? undefined,
    description: photo.alt ?? undefined,
  };
}

// ─── Videos ──────────────────────────────────────────────────────────────────

interface PexelsVideoFile {
  quality: string;
  width: number;
  height: number;
  file_type: string;
  link: string;
}

interface PexelsVideo {
  id: number;
  width: number;
  height: number;
  duration: number;
  url: string;
  image: string;
  user: { name: string };
  video_files: PexelsVideoFile[];
}

const KNOWN_QUALITIES = new Set(["sd", "hd", "uhd"]);

export class PexelsVideoProvider implements VideoSearchProvider {
  readonly name = "pexels";

  async search(query: string, options?: MediaSearchOptions): Promise<VideoSearchResult[]> {
    const params = new URLSearchParams({
      query,
      per_page: String(options?.perPage ?? DEFAULT_PER_PAGE),
    });
    if (options?.orientation) params.set("orientation", options.orientation);

    const log = logger.child({ stage: "media_search", provider: this.name });
    try {
      const data = (await pexelsFetch(`/videos/search?${params}`)) as { videos: PexelsVideo[] };
      return data.videos.map(toVideoResult).filter((v) => v.downloadOptions.length > 0);
    } catch (error) {
      log.warn("video_search.failed", {
        query,
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }
}

function toVideoResult(video: PexelsVideo): VideoSearchResult {
  const downloadOptions: VideoDownloadOption[] = video.video_files
    .filter((f) => f.file_type === "video/mp4" && KNOWN_QUALITIES.has(f.quality))
    .map((f) => ({
      quality: f.quality as VideoDownloadOption["quality"],
      width: f.width,
      height: f.height,
      url: f.link,
      fileType: f.file_type,
    }));

  return {
    provider: "pexels",
    providerAssetId: String(video.id),
    previewUrl: video.image,
    downloadOptions,
    width: video.width,
    height: video.height,
    duration: video.duration,
    orientation: orientationOf(video.width, video.height),
    license: LICENSE,
    creator: video.user?.name,
    sourcePageUrl: video.url,
  };
}
