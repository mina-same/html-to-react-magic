/**
 * Deduplication (§11.4).
 *
 * Exact-ID dedup is real: the same provider asset must never appear twice in
 * one video. "Near-duplicate" detection is not — real perceptual hashing
 * needs the decoded pixels, which means downloading every candidate before
 * comparing them. This only tracks exact provider-asset repeats and repeated
 * *concepts* (the same query string reused), which is a real, if coarser,
 * proxy for "the same idea shown twice."
 */

export class MediaUsageTracker {
  private readonly usedAssetIds = new Set<string>();
  private readonly usedQueries = new Set<string>();

  hasUsedAsset(providerAssetId: string): boolean {
    return this.usedAssetIds.has(providerAssetId);
  }

  hasUsedQuery(query: string): boolean {
    return this.usedQueries.has(normalizeQuery(query));
  }

  recordAsset(providerAssetId: string): void {
    this.usedAssetIds.add(providerAssetId);
  }

  recordQuery(query: string): void {
    this.usedQueries.add(normalizeQuery(query));
  }

  get usedAssetIdSet(): ReadonlySet<string> {
    return this.usedAssetIds;
  }
}

function normalizeQuery(query: string): string {
  return query.toLowerCase().trim().replace(/\s+/g, " ");
}
