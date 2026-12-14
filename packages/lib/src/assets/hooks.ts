import { TEXTURETYPE_RGBP } from 'playcanvas';
import type { Asset } from 'playcanvas';
import { use, useCallback, useLayoutEffect, useSyncExternalStore } from 'react';

import { useApp } from '../hooks/index.ts';

import { getAssetCache } from './cache.ts';
import type { AssetEntry, AssetOptions, AssetSource, AssetStatus } from './cache.ts';

export interface AssetRequest {
    readonly src: AssetSource;
    readonly type: string;
    readonly options?: AssetOptions;
}

function useAssetEntry(src: AssetSource, type: string, options?: AssetOptions): AssetEntry {
    const cache = getAssetCache(useApp());
    const entry = cache.acquire(src, type, options);

    useLayoutEffect(() => {
        cache.retain(entry.key);
        return () => cache.release(entry.key);
    }, [cache, entry.key]);

    return entry;
}

/**
 * Loads any PlayCanvas asset type via the per-app `AssetCache`.
 * Suspends with React 19 `use()` and returns the `Asset` directly unless
 * `{ lazy: true }` is passed, in which case the asset is registered with
 * `preload = false` and returned synchronously without suspending.
 */
export function useAsset(src: AssetSource, type: string, options?: AssetOptions): Asset {
    const entry = useAssetEntry(src, type, options);
    return options?.lazy ? entry.asset : use(entry.promise);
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
    return useTexture(src, {
        ...options,
        data: {
            ...(!options?.encoding && { type: TEXTURETYPE_RGBP }),
            mipmaps: false,
            ...options?.data
        }
    });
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

    // canonicalCacheKey is JSON-serialized so `\0` never appears inside a key.
    const leaseSignature = entries.map((entry) => entry.key).join('\0');

    useLayoutEffect(() => {
        if (leaseSignature.length === 0) {
            return undefined;
        }
        const retainedKeys = leaseSignature.split('\0');
        for (const key of retainedKeys) {
            cache.retain(key);
        }
        return () => {
            for (const key of retainedKeys) {
                cache.release(key);
            }
        };
    }, [cache, leaseSignature]);

    const assets: Asset[] = [];
    for (let i = 0; i < entries.length; i++) {
        const req = requests[i];
        const entry = entries[i];
        assets.push(req.options?.lazy ? entry.asset : use(entry.promise));
    }
    return assets;
}

/**
 * Subscribes to an asset's loading status and progress without suspending.
 */
export function useAssetStatus(src: AssetSource, type: string, options?: AssetOptions): AssetStatus {
    const entry = useAssetEntry(src, type, options);
    return useSyncExternalStore(entry.subscribe, entry.getStatus, entry.getStatus);
}

/**
 * Subscribes to the per-app `AssetCache` aggregate loading progress (`0..1`).
 */
export function useLoadingProgress(): number {
    const cache = getAssetCache(useApp());

    const subscribe = useCallback((listener: () => void) => cache.subscribeProgress(listener), [cache]);
    const getSnapshot = useCallback(() => cache.getProgress(), [cache]);

    return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
