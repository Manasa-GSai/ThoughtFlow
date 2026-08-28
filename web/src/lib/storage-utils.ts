/** Approximate localStorage usage in bytes (UTF-16 surrogate pair estimation). */
export function estimateLocalStorageUsage(): number {
  let total = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;
    const value = localStorage.getItem(key) ?? '';
    total += (key.length + value.length) * 2;
  }
  return total;
}

/** localStorage cap assumed to be 5 MB (browser default). */
export const LOCAL_STORAGE_CAPACITY_BYTES = 5 * 1024 * 1024;

/** Warn threshold: 80% of the 5 MB capacity = 4 MB. */
export const STORAGE_WARN_THRESHOLD_BYTES = LOCAL_STORAGE_CAPACITY_BYTES * 0.8;

/**
 * Returns storage usage as a fraction in [0, 1].
 * A value ≥ 0.8 means the warn threshold has been crossed.
 */
export function getStorageUsageFraction(): number {
  return estimateLocalStorageUsage() / LOCAL_STORAGE_CAPACITY_BYTES;
}
