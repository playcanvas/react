import { TEXTURETYPE_RGBP } from 'playcanvas';
import type { Asset } from 'playcanvas';
import { use, useCallback, useEffect, useReducer, useRef, useSyncExternalStore } from 'react';

import { useApp } from '../hooks/index.ts';

import { getAssetCache } from './cache.ts';
import type { AssetCache, AssetEntry, AssetOptions, AssetSource, AssetStatus } from './cache.ts';

export interface AssetRequest {
    readonly src: AssetSource;
    readonly type: string;
    readonly options?: AssetOptions;
}

/** Keeps `entries` loaded while the calling component is mounted. */
function useLeases(cache: AssetCache, entries: readonly AssetEntry[]): void {
    const [, reload] = useReducer((count: number) => count + 1, 0);
    const latest = useRef(entries);
    const signature = entries.map((entry) => entry.id).join();

    // Not a layout effect: React runs the cleanup of those when a mounted component suspends again, for as
    // long as it does, and the asset is still on screen or about to be
    useEffect(() => {
        latest.current = entries;
    });

    useEffect(() => {
        const held = latest.current.filter((entry) => cache.retain(entry));
        if (held.length < latest.current.length) {
            // Unloaded while the component was hidden: render again, which asks for it again
            reload();
        }
        return () => {
            held.forEach((entry) => cache.release(entry));
        };
    }, [cache, signature]);
}

/**
 * Loads any PlayCanvas asset type via the per-app `AssetCache`.
 * Suspends with React 19 `use()` and returns the `Asset` directly unless
 * `{ lazy: true }` is passed, in which case the asset is registered with
 * `preload = false` and returned synchronously without suspending.
 */
export function useAsset(src: AssetSource, type: string, options?: AssetOptions): Asset {
    return useAssets([{ src, type, options }])[0];
}

/**
 * Loads a 3D model container asset (`'container'`, e.g. GLB/glTF).
 */
export function useModel(src: string, options?: AssetOptions): Asset {
    return useAsset(src, 'container', options);
}

/**
 * Loads a Gaussian splat asset (`'gsplat'`, supporting URL strings and `SogsDescriptor` objects).
 */
export function useSplat(src: AssetSource, options?: AssetOptions): Asset {
    return useAsset(src, 'gsplat', options);
}

/**
 * Loads a texture asset (`'texture'`). Supports `encoding: 'rgbe' | 'rgbp'` for HDR textures.
 */
export function useTexture(src: string, options?: AssetOptions): Asset {
    return useAsset(src, 'texture', options);
}

/**
 * Loads an environment atlas texture (`'texture'`) with `mipmaps: false` and
 * `type: TEXTURETYPE_RGBP` defaults unless overridden.
 */
export function useEnvAtlas(src: string, options?: AssetOptions): Asset {
    const mergedOptions: AssetOptions = options?.encoding
        ? {
              ...options,
              data: {
                  mipmaps: false,
                  ...options.data
              }
          }
        : {
              ...options,
              data: {
                  type: TEXTURETYPE_RGBP,
                  mipmaps: false,
                  ...options?.data
              }
          };
    return useAsset(src, 'texture', mergedOptions);
}

/**
 * Loads an audio asset (`'audio'`).
 */
export function useAudio(src: string, options?: AssetOptions): Asset {
    return useAsset(src, 'audio', options);
}

/**
 * Loads a font asset (`'font'`).
 */
export function useFont(src: string, options?: AssetOptions): Asset {
    return useAsset(src, 'font', options);
}

/**
 * Loads a JSON asset (`'json'`).
 */
export function useJson(src: string, options?: AssetOptions): Asset {
    return useAsset(src, 'json', options);
}

/**
 * Loads a binary asset (`'binary'`).
 */
export function useBinary(src: string, options?: AssetOptions): Asset {
    return useAsset(src, 'binary', options);
}

/**
 * Loads an animation asset (`'animation'`).
 */
export function useAnimation(src: string, options?: AssetOptions): Asset {
    return useAsset(src, 'animation', options);
}

/**
 * Loads a texture atlas asset (`'textureatlas'`).
 */
export function useTextureAtlas(src: string, options?: AssetOptions): Asset {
    return useAsset(src, 'textureatlas', options);
}

/**
 * Loads a sprite asset (`'sprite'`).
 */
export function useSprite(src: string, options?: AssetOptions): Asset {
    return useAsset(src, 'sprite', options);
}

/**
 * Loads multiple assets in parallel without sequential Suspense waterfalls.
 * All cache acquisitions start before any promise is unwrapped with `use()`.
 */
export function useAssets(requests: readonly AssetRequest[]): Asset[] {
    const cache = getAssetCache(useApp());
    const entries = requests.map(({ src, type, options }) => cache.acquire(src, type, options));
    useLeases(cache, entries);
    return entries.map((entry, i) => (requests[i].options?.lazy ? entry.asset : use(entry.promise)));
}

/**
 * Subscribes to an asset's loading status and progress without suspending.
 */
export function useAssetStatus(src: AssetSource, type: string, options?: AssetOptions): AssetStatus {
    const cache = getAssetCache(useApp());
    // Without a retry: a failed file would load again each time this component renders
    const entry = cache.acquire(src, type, options, false);
    useLeases(cache, [entry]);
    return useSyncExternalStore(entry.subscribe, entry.getStatus, entry.getStatus);
}

/**
 * Subscribes to the per-app `AssetCache` aggregate loading progress (`0..1`).
 */
export function useLoadingProgress(): number {
    const app = useApp();
    const cache = getAssetCache(app);

    const subscribe = useCallback((listener: () => void) => cache.subscribeProgress(listener), [cache]);
    const getSnapshot = useCallback(() => cache.getProgress(), [cache]);

    return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
