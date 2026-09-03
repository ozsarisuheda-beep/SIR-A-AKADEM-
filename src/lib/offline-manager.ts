/**
 * Offline Manager for Sırça Akademi
 * Handles explicit downloading and offline caching of courses, lessons, media, and PDF documents.
 */

const MEDIA_DOCS_CACHE = 'sirca-media-docs-v4';
const RUNTIME_CACHE = 'sirca-runtime-v4';

export interface OfflineDownloadProgress {
  total: number;
  completed: number;
  currentUrl?: string;
  failed: number;
}

/**
 * Downloads and caches a list of URLs (PDFs, media, audio, images, test assets) for true offline access.
 */
export async function downloadAssetsForOffline(
  urls: string[],
  onProgress?: (progress: OfflineDownloadProgress) => void
): Promise<{ success: boolean; cachedCount: number; failedCount: number }> {
  const uniqueUrls = Array.from(new Set(urls.filter(Boolean)));
  if (uniqueUrls.length === 0) {
    return { success: true, cachedCount: 0, failedCount: 0 };
  }

  let completed = 0;
  let failed = 0;

  // Try via Cache API directly first
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await caches.open(MEDIA_DOCS_CACHE);
      for (const url of uniqueUrls) {
        try {
          // Check if already in cache
          const existing = await cache.match(url);
          if (!existing) {
            const res = await fetch(url, { mode: 'cors' });
            if (res.ok || res.type === 'opaque') {
              await cache.put(url, res.clone());
            } else {
              failed++;
            }
          }
          completed++;
        } catch (err) {
          console.warn('[OfflineManager] Asset download error:', url, err);
          failed++;
        }
        onProgress?.({
          total: uniqueUrls.length,
          completed,
          currentUrl: url,
          failed
        });
      }

      return {
        success: failed === 0,
        cachedCount: completed,
        failedCount: failed
      };
    } catch (e) {
      console.warn('[OfflineManager] Direct cache open failed, delegating to Service Worker:', e);
    }
  }

  // Fallback via Service Worker postMessage
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = (event) => {
        resolve({
          success: !!event.data?.success,
          cachedCount: event.data?.count || 0,
          failedCount: 0
        });
      };

      navigator.serviceWorker.controller?.postMessage(
        {
          type: 'CACHE_OFFLINE_URLS',
          urls: uniqueUrls
        },
        [channel.port2]
      );
    });
  }

  return { success: false, cachedCount: 0, failedCount: uniqueUrls.length };
}

/**
 * Checks if a specific URL is available in offline storage
 */
export async function isAssetCachedOffline(url: string): Promise<boolean> {
  if (typeof window === 'undefined' || !('caches' in window)) return false;
  try {
    const mediaCache = await caches.open(MEDIA_DOCS_CACHE);
    const hasMedia = await mediaCache.match(url);
    if (hasMedia) return true;

    const runtimeCache = await caches.open(RUNTIME_CACHE);
    const hasRuntime = await runtimeCache.match(url);
    return !!hasRuntime;
  } catch {
    return false;
  }
}

/**
 * Clear offline cached media & docs to free device storage
 */
export async function clearOfflineMediaCache(): Promise<boolean> {
  if (typeof window === 'undefined' || !('caches' in window)) return false;
  try {
    await caches.delete(MEDIA_DOCS_CACHE);
    return true;
  } catch (e) {
    console.error('[OfflineManager] Clear cache error:', e);
    return false;
  }
}
