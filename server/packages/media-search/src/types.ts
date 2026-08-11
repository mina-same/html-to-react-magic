/**
 * Media search contracts (§11.1, §12.1).
 *
 * Provider-specific shapes never escape the adapter. Everything downstream —
 * ranking, deduplication, the planner — depends on these normalized types, not
 * on a vendor SDK or a raw HTTP response.
 */

export type Orientation = "portrait" | "landscape" | "square";

export interface MediaSearchOptions {
  orientation?: Orientation;
  /** Results per query, before ranking. */
  perPage?: number;
}

export interface ImageSearchResult {
  provider: string;
  providerAssetId: string;
  /** Small preview, safe to show before download. */
  previewUrl: string;
  /** Full-resolution file to download if selected. */
  downloadUrl: string;
  width: number;
  height: number;
  orientation: Orientation;
  photographer?: string;
  sourcePageUrl?: string;
  license: string;
  /** Hex colour, when the provider reports one — used for brightness scoring. */
  dominantColor?: string;
  /** Free-text description, when the provider has one — used for relevance scoring. */
  description?: string;
}

export interface VideoDownloadOption {
  quality: "sd" | "hd" | "uhd";
  width: number;
  height: number;
  url: string;
  fileType: string;
}

export interface VideoSearchResult {
  provider: string;
  providerAssetId: string;
  previewUrl: string;
  downloadOptions: VideoDownloadOption[];
  width: number;
  height: number;
  /** Seconds. */
  duration: number;
  orientation: Orientation;
  license: string;
  creator?: string;
  sourcePageUrl?: string;
}

export interface ImageSearchProvider {
  readonly name: string;
  search(query: string, options?: MediaSearchOptions): Promise<ImageSearchResult[]>;
}

export interface VideoSearchProvider {
  readonly name: string;
  search(query: string, options?: MediaSearchOptions): Promise<VideoSearchResult[]>;
}

export function orientationOf(width: number, height: number): Orientation {
  const ratio = width / height;
  if (ratio > 1.15) return "landscape";
  if (ratio < 0.87) return "portrait";
  return "square";
}

/**
 * Smallest download option that still covers the target resolution — no
 * point paying for a 4K download to fill a 1080px frame. Purely a function of
 * the normalized `VideoDownloadOption[]` shape, so it works for any provider.
 */
export function selectVideoFile(
  options: VideoDownloadOption[],
  targetWidth: number,
  targetHeight: number,
): VideoDownloadOption | undefined {
  const sufficient = options
    .filter((o) => o.width >= targetWidth && o.height >= targetHeight)
    .sort((a, b) => a.width * a.height - b.width * b.height);
  return sufficient[0] ?? [...options].sort((a, b) => b.width * b.height - a.width * a.height)[0];
}

// ─── Download ────────────────────────────────────────────────────────────────

/**
 * Downloads a selected asset to project-controlled storage and returns the
 * URL the timeline is allowed to reference (§21 — never the provider's own
 * CDN link). Implemented in `caption-server`, which has filesystem access;
 * this package only defines the contract, so the planner stays testable with
 * a stub.
 */
export interface MediaDownloader {
  downloadImage(result: ImageSearchResult): Promise<{ localUrl: string }>;
  downloadVideo(result: VideoSearchResult, file: VideoDownloadOption): Promise<{ localUrl: string }>;
}
