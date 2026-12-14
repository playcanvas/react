import { Asset, TEXTURETYPE_RGBE, TEXTURETYPE_RGBP, http } from 'playcanvas';
import type { AppBase } from 'playcanvas';
import { Component, Suspense, createElement, useEffect } from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ensureDecodersForType, resetDecodersForTests } from '../assets/decoders.ts';
import type { AssetOptions, AssetStatus } from '../core.ts';
import {
    AssetCache,
    canonicalCacheKey,
    configureDecoders,
    getAssetCache,
    preloadAsset,
    useAnimation,
    useAsset,
    useAssetStatus,
    useAssets,
    useAudio,
    useBinary,
    useEnvAtlas,
    useFont,
    useJson,
    useLoadingProgress,
    useModel,
    useSplat,
    useSprite,
    useTexture,
    useTextureAtlas
} from '../core.ts';
import { act, createTestRoot } from '../testing.ts';

interface ControlledAssetLoader {
    readonly loads: Asset[];
    readonly resolve: (asset: Asset, resource?: unknown) => void;
    readonly reject: (asset: Asset, error?: unknown) => void;
    readonly progress: (asset: Asset, received: number, total?: number) => void;
    readonly findByUrl: (url: string) => Asset | undefined;
    readonly restore: () => void;
}

/**
 * Intercepts `app.assets.load` on a real PlayCanvas `AppBase` so tests can drive
 * progress, resolution, and PlayCanvas 2.24's `loaded = true, resource = null` error
 * behavior deterministically without mocking `'playcanvas'`.
 */
function createControlledLoader(app: AppBase): ControlledAssetLoader {
    const loads: Asset[] = [];
    const spy = vi.spyOn(app.assets, 'load').mockImplementation((asset: Asset) => {
        if (asset.loading || asset.loaded) {
            return;
        }
        asset.loading = true;
        loads.push(asset);
    });

    return {
        loads,
        resolve(asset: Asset, resource: unknown = { mockResource: asset.name }) {
            asset.loading = false;
            asset.loaded = true;
            asset.resource = resource;
            asset.fire('load', asset);
        },
        reject(asset: Asset, error: unknown = new Error(`Failed to load ${asset.name}`)) {
            // Mirror PlayCanvas 2.24 AssetRegistry._loaded(err) exact behavior:
            // marks asset.loaded = true while leaving asset.resource = null.
            asset.loading = false;
            asset.loaded = true;
            asset.resource = null;
            asset.fire('error', error, asset);
        },
        progress(asset: Asset, received: number, total?: number) {
            if (total === undefined) {
                asset.fire('progress', received);
            } else {
                asset.fire('progress', received, total);
            }
        },
        findByUrl(url: string) {
            return loads.find((a) => a.file?.url === url);
        },
        restore() {
            spy.mockRestore();
        }
    };
}

interface ErrorBoundaryProps {
    onError?: (error: unknown) => void;
    children?: ReactNode;
}

interface ErrorBoundaryState {
    error: unknown;
}

class TestErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
    constructor(props: ErrorBoundaryProps) {
        super(props);
        this.state = { error: null };
    }

    static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
        return { error };
    }

    override componentDidCatch(error: unknown): void {
        this.props.onError?.(error);
    }

    override render(): ReactNode {
        if (this.state.error !== null) {
            return null;
        }
        return this.props.children ?? null;
    }
}

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetDecodersForTests();
});

describe('Phase 3 Assets — canonicalCacheKey & Lazy Decoders', () => {
    it('recursively canonicalizes nested data options and distinguishes Sogs mapUrl by function identity', () => {
        const k1 = canonicalCacheKey('/model.glb', 'container', {
            data: { a: 1, b: 2, nested: { x: true, y: [1, 2] } }
        });
        const k2 = canonicalCacheKey('/model.glb', 'container', {
            data: { nested: { y: [1, 2], x: true }, b: 2, a: 1, omitted: undefined }
        });
        const kDiffVal = canonicalCacheKey('/model.glb', 'container', {
            data: { a: 2, b: 2, nested: { x: true, y: [1, 2] } }
        });
        const kDiffNested = canonicalCacheKey('/model.glb', 'container', {
            data: { a: 1, b: 2, nested: { x: false, y: [1, 2] } }
        });
        const kDiffArrOrder = canonicalCacheKey('/model.glb', 'container', {
            data: { a: 1, b: 2, nested: { x: true, y: [2, 1] } }
        });

        expect(k1).toBe(k2);
        expect(k1).not.toBe(kDiffVal);
        expect(k1).not.toBe(kDiffNested);
        expect(k1).not.toBe(kDiffArrOrder);

        // Sogs mapUrl callbacks keyed by function reference identity
        const mapUrlA = (u: string) => `/cdn-a/${u}`;
        const mapUrlB = (u: string) => `/cdn-a/${u}`;
        const sogsKeyA1 = canonicalCacheKey({ url: '/scene.sog', mapUrl: mapUrlA }, 'gsplat');
        const sogsKeyA2 = canonicalCacheKey({ url: '/scene.sog', mapUrl: mapUrlA }, 'gsplat');
        const sogsKeyB = canonicalCacheKey({ url: '/scene.sog', mapUrl: mapUrlB }, 'gsplat');

        expect(sogsKeyA1).toBe(sogsKeyA2);
        expect(sogsKeyA1).not.toBe(sogsKeyB);

        // Non-plain binary payloads (Uint8Array) keyed by reference identity
        const bytesA = new Uint8Array([1, 2, 3]);
        const bytesB = new Uint8Array([1, 2, 3]);
        expect(canonicalCacheKey({ url: '/buf.sog', contents: bytesA }, 'gsplat')).toBe(
            canonicalCacheKey({ url: '/buf.sog', contents: bytesA }, 'gsplat')
        );
        expect(canonicalCacheKey({ url: '/buf.sog', contents: bytesA }, 'gsplat')).not.toBe(
            canonicalCacheKey({ url: '/buf.sog', contents: bytesB }, 'gsplat')
        );

        // Circular object options do not throw
        const circular: Record<string, unknown> = { tag: 'loop' };
        circular.self = circular;
        expect(() => canonicalCacheKey('/loop.json', 'json', { data: circular })).not.toThrow();
    });

    it('triggers zero decoder init at import/configure time and initializes lazily only when an asset type needs it', () => {
        const httpGetSpy = vi.spyOn(http, 'get').mockImplementation(() => undefined as never);
        const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

        // Configuring decoders stores config only — zero PlayCanvas decoder calls or network fetches
        configureDecoders({
            draco: { jsUrl: '/draco.wasm.js', wasmUrl: '/draco.wasm.wasm', lazyInit: false },
            basis: { glueUrl: '/basis.wasm.js', wasmUrl: '/basis.wasm.wasm', lazyInit: true },
            meshopt: { url: '/meshopt.js' }
        });
        expect(httpGetSpy).not.toHaveBeenCalled();

        // Asset types that do not require Draco/Meshopt/Basis must not trigger Draco download
        ensureDecodersForType('json');
        ensureDecodersForType('audio');
        ensureDecodersForType('binary');
        ensureDecodersForType('texture');
        expect(httpGetSpy).not.toHaveBeenCalled();

        // First 'container' asset load lazily triggers Draco init (configured with lazyInit: false here to observe)
        ensureDecodersForType('container');
        expect(httpGetSpy).toHaveBeenCalledTimes(1);
        expect(httpGetSpy.mock.calls[0]?.[0]).toBe('/draco.wasm.js');

        // Subsequent 'container' calls are idempotent — never re-initializes Draco
        ensureDecodersForType('container');
        expect(httpGetSpy).toHaveBeenCalledTimes(1);

        consoleWarnSpy.mockRestore();
        consoleErrorSpy.mockRestore();
    });

    it('defaults Draco and Basis to lazyInit: true so container/texture loads trigger zero eager fetches', () => {
        const httpGetSpy = vi.spyOn(http, 'get').mockImplementation(() => undefined as never);

        configureDecoders({
            draco: { jsUrl: '/lazy-draco.js', wasmUrl: '/lazy-draco.wasm' },
            basis: { glueUrl: '/lazy-basis.js', wasmUrl: '/lazy-basis.wasm' }
        });

        ensureDecodersForType('texture');
        ensureDecodersForType('container');
        expect(httpGetSpy).not.toHaveBeenCalled();
    });
});

describe.each([
    { label: 'normal', strictMode: false },
    { label: 'StrictMode', strictMode: true }
])('Phase 3 Assets — AssetCache & Hooks ($label)', ({ strictMode }) => {
    it('shares a single PlayCanvas Asset across concurrent consumers and ref-counts leases', async () => {
        vi.useFakeTimers();
        const t = createTestRoot({ strictMode });
        const loader = createControlledLoader(t.app);

        const seen: Record<string, Asset | null> = { a: null, b: null };

        function Consumer({ id }: { id: 'a' | 'b' }) {
            const asset = useAsset('/shared.json', 'json', { gcTime: 200 });
            useEffect(() => {
                seen[id] = asset;
            }, [asset, id]);
            return null;
        }

        function Scene({ showA, showB }: { showA: boolean; showB: boolean }) {
            return createElement(
                Suspense,
                { fallback: null },
                showA ? createElement(Consumer, { id: 'a' }) : null,
                showB ? createElement(Consumer, { id: 'b' }) : null
            );
        }

        await t.render(createElement(Scene, { showA: true, showB: true }));
        expect(loader.loads).toHaveLength(1);

        const sharedAsset = loader.loads[0];
        const unloadSpy = vi.spyOn(sharedAsset, 'unload');
        const removeSpy = vi.spyOn(t.app.assets, 'remove');

        await act(async () => {
            loader.resolve(sharedAsset, { value: 42 });
        });

        expect(seen.a).toBe(sharedAsset);
        expect(seen.b).toBe(sharedAsset);

        // Unmount first consumer: refCount drops from 2 -> 1, asset MUST remain cached past gcTime
        await t.render(createElement(Scene, { showA: false, showB: true }));
        vi.advanceTimersByTime(500);
        expect(unloadSpy).not.toHaveBeenCalled();
        expect(removeSpy).not.toHaveBeenCalled();
        expect(getAssetCache(t.app).has(canonicalCacheKey('/shared.json', 'json'))).toBe(true);

        // Unmount second consumer: refCount drops to 0, evicted after gcTime
        await t.render(createElement(Scene, { showA: false, showB: false }));
        vi.advanceTimersByTime(199);
        expect(unloadSpy).not.toHaveBeenCalled();

        vi.advanceTimersByTime(1);
        expect(unloadSpy).toHaveBeenCalledTimes(1);
        expect(removeSpy).toHaveBeenCalledWith(sharedAsset);
        expect(getAssetCache(t.app).has(canonicalCacheKey('/shared.json', 'json'))).toBe(false);

        await t.unmount();
    });

    it('survives StrictMode unmount->remount and quick remount within grace gcTime without reloading', async () => {
        vi.useFakeTimers();
        const t = createTestRoot({ strictMode });
        const loader = createControlledLoader(t.app);

        let received: Asset | null = null;
        function LoaderComp() {
            const asset = useAsset('/grace.glb', 'container', { gcTime: 500 });
            useEffect(() => {
                received = asset;
            }, [asset]);
            return null;
        }

        await t.render(createElement(Suspense, { fallback: null }, createElement(LoaderComp)));
        expect(loader.loads).toHaveLength(1);

        const asset = loader.loads[0];
        const unloadSpy = vi.spyOn(asset, 'unload');
        const removeSpy = vi.spyOn(t.app.assets, 'remove');

        await act(async () => {
            loader.resolve(asset, { kind: 'container' });
        });

        expect(received).toBe(asset);
        // StrictMode simulated unmount->remount already happened during mount above: zero unload/remove
        expect(unloadSpy).not.toHaveBeenCalled();
        expect(removeSpy).not.toHaveBeenCalled();

        // Explicit unmount followed by remount within gcTime grace window
        await t.render(null);
        vi.advanceTimersByTime(250);
        expect(unloadSpy).not.toHaveBeenCalled();
        expect(removeSpy).not.toHaveBeenCalled();

        received = null;
        await t.render(createElement(Suspense, { fallback: null }, createElement(LoaderComp)));
        expect(received).toBe(asset);
        expect(loader.loads).toHaveLength(1);

        // Advancing well past original grace deadline does NOT evict while re-retained
        vi.advanceTimersByTime(1000);
        expect(unloadSpy).not.toHaveBeenCalled();
        expect(removeSpy).not.toHaveBeenCalled();

        await t.unmount();
    });

    it('evicts after real unmount + gcTime calling asset.unload() strictly BEFORE app.assets.remove(asset)', async () => {
        vi.useFakeTimers();
        const t = createTestRoot({ strictMode });
        const loader = createControlledLoader(t.app);

        function Consumer() {
            useAsset('/evict-order.bin', 'binary', { gcTime: 100 });
            return null;
        }

        await t.render(createElement(Suspense, { fallback: null }, createElement(Consumer)));
        const asset = loader.loads[0];

        await act(async () => {
            loader.resolve(asset, new ArrayBuffer(8));
        });

        const callOrder: string[] = [];
        const origUnload = asset.unload.bind(asset);
        const origRemove = t.app.assets.remove.bind(t.app.assets);
        vi.spyOn(asset, 'unload').mockImplementation(() => {
            callOrder.push('unload');
            // Asset must still be registered on app.assets when unload() executes
            expect(t.app.assets.get(asset.id)).toBe(asset);
            origUnload();
        });
        vi.spyOn(t.app.assets, 'remove').mockImplementation((a: Asset) => {
            if (a === asset) {
                callOrder.push('remove');
            }
            return origRemove(a);
        });

        await t.render(null);
        expect(callOrder).toEqual([]);

        vi.advanceTimersByTime(100);
        expect(callOrder).toEqual(['unload', 'remove']);
        expect(t.app.assets.get(asset.id)).toBeUndefined();

        await t.unmount();
    });

    it('supports HDR encoding: rgbe | rgbp on useTexture, useEnvAtlas, and useAsset', async () => {
        const t = createTestRoot({ strictMode });
        const loader = createControlledLoader(t.app);

        let texRgbe: Asset | null = null;
        let texRgbp: Asset | null = null;
        let envDefault: Asset | null = null;
        let envRgbe: Asset | null = null;
        let genericRgbe: Asset | null = null;

        function HdrConsumer() {
            const a = useTexture('/sky.hdr', { encoding: 'rgbe' });
            const b = useTexture('/sky.hdr', { encoding: 'rgbp' });
            const c = useEnvAtlas('/atlas.png');
            const d = useEnvAtlas('/atlas-hdr.hdr', { encoding: 'rgbe' });
            const e = useAsset('/sky.hdr', 'texture', { encoding: 'rgbe' });
            useEffect(() => {
                texRgbe = a;
                texRgbp = b;
                envDefault = c;
                envRgbe = d;
                genericRgbe = e;
            }, [a, b, c, d, e]);
            return null;
        }

        // Warm all 4 distinct keys via acquire so Suspense doesn't waterfall them during test setup
        const cache = getAssetCache(t.app);
        const e1 = cache.acquire('/sky.hdr', 'texture', { encoding: 'rgbe' });
        const e2 = cache.acquire('/sky.hdr', 'texture', { encoding: 'rgbp' });
        const e3 = cache.acquire('/atlas.png', 'texture', { data: { type: TEXTURETYPE_RGBP, mipmaps: false } });
        const e4 = cache.acquire('/atlas-hdr.hdr', 'texture', { encoding: 'rgbe', data: { mipmaps: false } });

        loader.resolve(e1.asset, { hdr: 'rgbe' });
        loader.resolve(e2.asset, { hdr: 'rgbp' });
        loader.resolve(e3.asset, { atlas: 'default' });
        loader.resolve(e4.asset, { atlas: 'rgbe' });

        await t.render(createElement(Suspense, { fallback: null }, createElement(HdrConsumer)));

        // rgbe and rgbp for the same URL must be distinct assets
        expect(texRgbe).not.toBeNull();
        expect(texRgbp).not.toBeNull();
        expect(texRgbe).not.toBe(texRgbp);
        // useAsset('/sky.hdr', 'texture', { encoding: 'rgbe' }) shares cache entry with useTexture
        expect(genericRgbe).toBe(texRgbe);

        const rgbeData = texRgbe!.data as Record<string, unknown>;
        expect(rgbeData.type).toBe(TEXTURETYPE_RGBE);
        expect(rgbeData.mipmaps).toBe(false);
        expect(rgbeData.minfilter).toBe('nearest');
        expect(rgbeData.magfilter).toBe('nearest');
        expect(rgbeData.srgb).toBe(false);
        expect(rgbeData.addressv).toBe('clamp');

        const rgbpData = texRgbp!.data as Record<string, unknown>;
        expect(rgbpData.type).toBe(TEXTURETYPE_RGBP);
        expect(rgbpData.mipmaps).toBe(false);

        const envDefaultData = envDefault!.data as Record<string, unknown>;
        expect(envDefaultData.type).toBe(TEXTURETYPE_RGBP);
        expect(envDefaultData.mipmaps).toBe(false);

        const envRgbeData = envRgbe!.data as Record<string, unknown>;
        expect(envRgbeData.type).toBe(TEXTURETYPE_RGBE);
        expect(envRgbeData.mipmaps).toBe(false);
        expect(envRgbeData.addressv).toBe('clamp');

        await t.unmount();
    });

    it('waits for a load started by the registry during asset registration', async () => {
        const t = createTestRoot({ strictMode });
        const cache = getAssetCache(t.app);
        const loader = createControlledLoader(t.app);
        t.app.assets.once('add', (asset: Asset) => {
            t.app.assets.load(asset);
            loader.progress(asset, 2, 10);
        });

        const entry = cache.acquire('/external.json', 'json');
        const ready = vi.fn();
        const pending = entry.promise.then(ready);
        loader.progress(entry.asset, 5, 10);
        await Promise.resolve();
        expect(ready).not.toHaveBeenCalled();
        expect(entry.getStatus().progress).toBe(0.5);
        expect(loader.loads).toHaveLength(1);
        loader.resolve(entry.asset);
        await pending;
        expect(ready).toHaveBeenCalledWith(entry.asset);
        await t.unmount();
    });

    it('supports { lazy: true } non-suspending registration and transitions cleanly to eager load', async () => {
        const t = createTestRoot({ strictMode });
        const loader = createControlledLoader(t.app);

        let fallbackRendered = 0;
        let lazyAsset: Asset | null = null;
        let statusSnapshot: AssetStatus | null = null;
        let eagerAsset: Asset | null = null;

        function Fallback() {
            useEffect(() => {
                fallbackRendered++;
            }, []);
            return null;
        }

        function LazyConsumer() {
            const asset = useAudio('/bgm.mp3', { lazy: true });
            const status = useAssetStatus('/bgm.mp3', 'audio', { lazy: true });
            useEffect(() => {
                lazyAsset = asset;
                statusSnapshot = status;
            }, [asset, status]);
            return null;
        }

        function EagerConsumer() {
            const asset = useAudio('/bgm.mp3');
            useEffect(() => {
                eagerAsset = asset;
            }, [asset]);
            return null;
        }

        await t.render(createElement(Suspense, { fallback: createElement(Fallback) }, createElement(LazyConsumer)));

        // Did NOT suspend and did NOT trigger app.assets.load
        expect(fallbackRendered).toBe(0);
        expect(loader.loads).toHaveLength(0);
        expect(lazyAsset).toBeInstanceOf(Asset);
        expect(lazyAsset!.preload).toBe(false);
        expect(t.app.assets.get(lazyAsset!.id)).toBe(lazyAsset);
        expect(statusSnapshot).toEqual({
            status: 'idle',
            progress: 0,
            asset: null,
            error: null
        });

        // Mounting an eager consumer upgrades the same Asset entry to eager loading
        await t.render(
            createElement(
                Suspense,
                { fallback: createElement(Fallback) },
                createElement(LazyConsumer),
                createElement(EagerConsumer)
            )
        );
        expect(loader.loads).toHaveLength(1);
        expect(loader.loads[0]).toBe(lazyAsset);

        await act(async () => {
            loader.resolve(lazyAsset!, { audioBuffer: true });
        });

        expect(eagerAsset).toBe(lazyAsset);
        expect(statusSnapshot?.status).toBe('loaded');
        expect(statusSnapshot?.asset).toBe(lazyAsset);

        await t.unmount();
    });

    it('useAssets loads multiple assets in parallel without sequential Suspense waterfalls', async () => {
        vi.useFakeTimers();
        const t = createTestRoot({ strictMode });
        const loader = createControlledLoader(t.app);

        let loadedAssets: Asset[] | null = null;

        function MultiLoader() {
            const assets = useAssets([
                { src: '/a.json', type: 'json', options: { gcTime: 50 } },
                { src: '/b.bin', type: 'binary', options: { gcTime: 50 } },
                { src: '/c.png', type: 'texture', options: { gcTime: 50 } }
            ]);
            useEffect(() => {
                loadedAssets = assets;
            }, [assets]);
            return null;
        }

        await t.render(createElement(Suspense, { fallback: null }, createElement(MultiLoader)));

        // All 3 loads MUST start simultaneously BEFORE any single asset resolves
        expect(loader.loads).toHaveLength(3);
        expect(loader.loads.map((a) => a.file?.url)).toEqual(['/a.json', '/b.bin', '/c.png']);
        expect(loadedAssets).toBeNull();

        // Resolve out of order (c -> a -> b)
        await act(async () => {
            loader.resolve(loader.loads[2], { tex: true });
        });
        expect(loadedAssets).toBeNull();

        await act(async () => {
            loader.resolve(loader.loads[0], { json: true });
            loader.resolve(loader.loads[1], new ArrayBuffer(4));
        });

        expect(loadedAssets).not.toBeNull();
        expect(loadedAssets!).toHaveLength(3);
        expect(loadedAssets![0].file?.url).toBe('/a.json');
        expect(loadedAssets![1].file?.url).toBe('/b.bin');
        expect(loadedAssets![2].file?.url).toBe('/c.png');

        // Unmounting releases all 3 leases and evicts all 3 after gcTime
        const cache = getAssetCache(t.app);
        await t.render(null);
        vi.advanceTimersByTime(50);
        expect(cache.has(canonicalCacheKey('/a.json', 'json'))).toBe(false);
        expect(cache.has(canonicalCacheKey('/b.bin', 'binary'))).toBe(false);
        expect(cache.has(canonicalCacheKey('/c.png', 'texture'))).toBe(false);

        await t.unmount();
    });

    it('useAssetStatus and useLoadingProgress reactively reflect progress (0..1), loaded, and error states', async () => {
        const t = createTestRoot({ strictMode });
        const loader = createControlledLoader(t.app);

        const progressHistory: number[] = [];
        let latestStatusA: AssetStatus | null = null;
        let latestStatusB: AssetStatus | null = null;

        function ProgressHud() {
            const progress = useLoadingProgress();
            const statusA = useAssetStatus('/p1.bin', 'binary');
            const statusB = useAssetStatus('/p2.bin', 'binary');
            useEffect(() => {
                progressHistory.push(progress);
                latestStatusA = statusA;
                latestStatusB = statusB;
            }, [progress, statusA, statusB]);
            return null;
        }

        // Before any loads, cache progress is 1
        expect(getAssetCache(t.app).getProgress()).toBe(1);

        await t.render(createElement(ProgressHud));
        expect(loader.loads).toHaveLength(2);
        const [assetA, assetB] = loader.loads;

        expect(latestStatusA?.status).toBe('loading');
        expect(latestStatusA?.progress).toBe(0);
        expect(latestStatusB?.status).toBe('loading');
        expect(getAssetCache(t.app).getProgress()).toBe(0);
        expect(progressHistory[progressHistory.length - 1]).toBe(0);

        // Asset A reports 50/100 bytes -> aggregate progress = (0.5 + 0) / 2 = 0.25
        await act(async () => {
            loader.progress(assetA, 50, 100);
        });
        expect(latestStatusA?.status).toBe('loading');
        expect(latestStatusA?.progress).toBeCloseTo(0.5);
        expect(progressHistory[progressHistory.length - 1]).toBeCloseTo(0.25);

        // Asset A completes -> aggregate progress = (1 + 0) / 2 = 0.5
        await act(async () => {
            loader.resolve(assetA, new ArrayBuffer(10));
        });
        expect(latestStatusA?.status).toBe('loaded');
        expect(latestStatusA?.progress).toBe(1);
        expect(latestStatusA?.asset).toBe(assetA);
        expect(progressHistory[progressHistory.length - 1]).toBeCloseTo(0.5);

        // Asset B reports normalized progress 0.5 (single arg) -> aggregate = (1 + 0.5) / 2 = 0.75
        await act(async () => {
            loader.progress(assetB, 0.5);
        });
        expect(latestStatusB?.progress).toBeCloseTo(0.5);
        expect(progressHistory[progressHistory.length - 1]).toBeCloseTo(0.75);

        // Asset B errors -> statusB reflects error and aggregate progress returns to 1
        const boom = new Error('network timeout');
        await act(async () => {
            loader.reject(assetB, boom);
        });
        expect(latestStatusB?.status).toBe('error');
        expect(latestStatusB?.asset).toBeNull();
        expect(latestStatusB?.error).toBe(boom);
        expect(progressHistory[progressHistory.length - 1]).toBe(1);

        await t.unmount();
    });

    it('supports all PlayCanvas asset types via useAsset and every typed wrapper, plus preloadAsset', async () => {
        const t = createTestRoot({ strictMode });
        const loader = createControlledLoader(t.app);

        const mapUrl = (u: string) => `/mapped/${u}`;
        const sogsSrc = { url: '/scene.sog', mapUrl };

        // Pre-warm all assets via preloadAsset + cache.acquire so one render exercises every wrapper cleanly
        const preloadedJsonPromise = preloadAsset(t.app, '/config.json', 'json');
        const cache = getAssetCache(t.app);
        expect(cache).toBeInstanceOf(AssetCache);

        const specs: {
            url: string;
            type: string;
            src?: string | { url: string; mapUrl: (u: string) => string };
            options?: AssetOptions;
        }[] = [
            { url: '/data.bin', type: 'binary' },
            { url: '/walk.glb', type: 'animation' },
            { url: '/atlas.json', type: 'textureatlas' },
            { url: '/hero.sprite', type: 'sprite' },
            { url: '/albedo.png', type: 'texture' },
            { url: '/env.png', type: 'texture', options: { data: { type: TEXTURETYPE_RGBP, mipmaps: false } } },
            { url: '/car.glb', type: 'container' },
            { url: '/splat.ply', type: 'gsplat' },
            { url: '/scene.sog', type: 'gsplat', src: sogsSrc },
            { url: '/sfx.ogg', type: 'audio' },
            { url: '/ui.font', type: 'font' },
            { url: '/readme.txt', type: 'text' },
            { url: '/theme.css', type: 'css' }
        ];

        for (const spec of specs) {
            cache.acquire(spec.src ?? spec.url, spec.type, spec.options);
        }

        // Resolve all queued assets
        for (const asset of loader.loads) {
            loader.resolve(asset, { type: asset.type, name: asset.name });
        }
        const preloadedJson = await preloadedJsonPromise;
        expect(preloadedJson.type).toBe('json');

        let results: Record<string, Asset> = {};

        function AllTypesConsumer() {
            const json = useJson('/config.json');
            const binary = useBinary('/data.bin');
            const animation = useAnimation('/walk.glb');
            const textureatlas = useTextureAtlas('/atlas.json');
            const sprite = useSprite('/hero.sprite');
            const texture = useTexture('/albedo.png');
            const envAtlas = useEnvAtlas('/env.png');
            const model = useModel('/car.glb');
            const splat = useSplat('/splat.ply');
            const sogs = useSplat(sogsSrc);
            const audio = useAudio('/sfx.ogg');
            const font = useFont('/ui.font');
            const text = useAsset('/readme.txt', 'text');
            const css = useAsset('/theme.css', 'css');

            useEffect(() => {
                results = {
                    json,
                    binary,
                    animation,
                    textureatlas,
                    sprite,
                    texture,
                    envAtlas,
                    model,
                    splat,
                    sogs,
                    audio,
                    font,
                    text,
                    css
                };
            }, [
                json,
                binary,
                animation,
                textureatlas,
                sprite,
                texture,
                envAtlas,
                model,
                splat,
                sogs,
                audio,
                font,
                text,
                css
            ]);
            return null;
        }

        await t.render(createElement(Suspense, { fallback: null }, createElement(AllTypesConsumer)));

        expect(results.json).toBe(preloadedJson);
        expect(results.json.type).toBe('json');
        expect(results.binary.type).toBe('binary');
        expect(results.animation.type).toBe('animation');
        expect(results.textureatlas.type).toBe('textureatlas');
        expect(results.sprite.type).toBe('sprite');
        expect(results.texture.type).toBe('texture');
        expect(results.envAtlas.type).toBe('texture');
        expect(results.model.type).toBe('container');
        expect(results.splat.type).toBe('gsplat');
        expect(results.sogs.type).toBe('gsplat');
        expect((results.sogs.options as { mapUrl?: unknown }).mapUrl).toBe(mapUrl);
        expect(results.audio.type).toBe('audio');
        expect(results.font.type).toBe('font');
        expect(results.text.type).toBe('text');
        expect(results.css.type).toBe('css');

        await t.unmount();
    });

    it('handles PlayCanvas 2.24 error quirk (loaded=true, resource=null/undefined), rejects cleanly, and retries on remount', async () => {
        vi.useFakeTimers();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const t = createTestRoot({
            strictMode,
            onCaughtError: () => undefined
        });

        // Drive PlayCanvas's REAL AssetRegistry.load() -> _loaded(err) path via the real json ResourceHandler
        const jsonHandler = t.app.loader.getHandler('json');
        expect(jsonHandler).toBeDefined();

        let attempt = 0;
        let firstAsset: Asset | null = null;
        let secondAsset: Asset | null = null;

        vi.spyOn(jsonHandler!, 'load').mockImplementation(
            (_url: string, callback: (err: string | null, res?: unknown) => void, asset?: Asset) => {
                attempt++;
                if (attempt === 1) {
                    firstAsset = asset ?? null;
                    queueMicrotask(() => {
                        callback('404 Not Found');
                    });
                } else {
                    secondAsset = asset ?? null;
                    queueMicrotask(() => {
                        callback(null, { recovered: true });
                    });
                }
            }
        );

        const caughtErrors: unknown[] = [];
        let loadedAsset: Asset | null = null;

        function FlakyConsumer() {
            const asset = useJson('/flaky.json', { gcTime: 100 });
            useEffect(() => {
                loadedAsset = asset;
            }, [asset]);
            return null;
        }

        function AppShell({ retryKey }: { retryKey: number }) {
            return createElement(
                TestErrorBoundary,
                {
                    key: retryKey,
                    onError: (err) => {
                        caughtErrors.push(err);
                    }
                },
                createElement(Suspense, { fallback: null }, createElement(FlakyConsumer))
            );
        }

        // Attempt 1 fails through real PlayCanvas AssetRegistry._loaded(err)
        await t.render(createElement(AppShell, { retryKey: 0 }));

        expect(attempt).toBe(1);
        expect(firstAsset).not.toBeNull();
        // Verify PlayCanvas 2.24's exact quirk occurred: loaded === true with no resource!
        expect(firstAsset!.loaded).toBe(true);
        expect(firstAsset!.resource == null).toBe(true);
        expect(caughtErrors.length).toBeGreaterThanOrEqual(1);
        expect(caughtErrors[0]).toBe('404 Not Found');
        expect(loadedAsset).toBeNull();

        // Allow error eviction timer (0ms) to clear the failed entry before retrying
        vi.advanceTimersByTime(0);

        // Attempt 2: remounting with a reset ErrorBoundary creates a fresh Asset and succeeds
        await t.render(createElement(AppShell, { retryKey: 1 }));

        expect(attempt).toBe(2);
        expect(secondAsset).not.toBeNull();
        expect(secondAsset).not.toBe(firstAsset);
        expect(loadedAsset).toBe(secondAsset);
        expect(loadedAsset!.resource).toEqual({ recovered: true });

        await t.unmount();
    });
});
