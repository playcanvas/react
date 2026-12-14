import {
    Asset,
    Color,
    Entity as PcEntity,
    Mesh,
    MeshInstance,
    Picker,
    RenderHandler,
    RenderTarget,
    StandardMaterial as PcStandardMaterial,
    Texture,
    Vec4,
    createBox
} from 'playcanvas';
import type { AppBase, CameraComponent, GSplatComponent, Material as PcMaterial, Vec3 } from 'playcanvas';
import { Activity, Suspense, useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AssetRequest, PickHit, PickingBackend } from '../core.ts';
import {
    Camera,
    Collision,
    Entity,
    GSplat,
    Joint,
    Light,
    Model,
    Node,
    Nodes,
    PointerManager,
    Render,
    RigidBody,
    StandardMaterial,
    canonicalCacheKey,
    configurePhysicsSystem,
    createGpuPicker,
    createMockPickerBackend,
    createPortal,
    ensureAmmoLoaded,
    getAssetCache,
    useAsset,
    useAssetStatus,
    useAssets
} from '../core.ts';
import { act, createTestRoot } from '../testing.ts';
import type { TestRoot } from '../testing.ts';

// ---------------------------------------------------------------------------
// Helpers (100% real PlayCanvas instances, zero vi.mock('playcanvas'))
// ---------------------------------------------------------------------------

interface Deferred<T> {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

async function flushMicrotasks(turns = 6): Promise<void> {
    for (let i = 0; i < turns; i++) {
        await Promise.resolve();
    }
}

interface ControlledLoader {
    readonly loads: Asset[];
    readonly byUrl: Map<string, Asset[]>;
    resolveUrl: (url: string, resource?: unknown) => Asset;
    rejectUrl: (url: string, error?: unknown) => Asset;
    restore: () => void;
}

function installControlledAssetLoader(app: AppBase): ControlledLoader {
    const loads: Asset[] = [];
    const byUrl = new Map<string, Asset[]>();

    const spy = vi.spyOn(app.assets, 'load').mockImplementation((asset: Asset) => {
        loads.push(asset);
        const url = asset.file?.url ?? asset.name;
        const list = byUrl.get(url) ?? [];
        list.push(asset);
        byUrl.set(url, list);
    });

    const getLatest = (url: string): Asset => {
        const list = byUrl.get(url);
        const asset = list?.[list.length - 1];
        if (!asset) {
            throw new Error(`No load recorded for url "${url}"`);
        }
        return asset;
    };

    return {
        loads,
        byUrl,
        resolveUrl(url: string, resource: unknown = { url }): Asset {
            const asset = getLatest(url);
            asset.resource = resource;
            asset.loaded = true;
            asset.fire('load', asset);
            app.assets.fire('load', asset);
            return asset;
        },
        rejectUrl(url: string, error: unknown = new Error(`Failed: ${url}`)): Asset {
            const asset = getLatest(url);
            asset.loaded = false;
            asset.fire('error', error, asset);
            app.assets.fire('error', error, asset);
            return asset;
        },
        restore(): void {
            spy.mockRestore();
        }
    };
}

interface SyntheticGlbRig {
    readonly asset: Asset;
    readonly paintMaterial: PcStandardMaterial;
    readonly trimMaterial: PcStandardMaterial;
    readonly lastInstantiated: () => PcEntity | null;
    readonly dispose: () => void;
}

function createSyntheticGlbAsset(
    app: AppBase,
    options: { rootName: string; includeExtraPath?: string; chassisPos?: [number, number, number] }
): SyntheticGlbRig {
    const paintMaterial = new PcStandardMaterial();
    paintMaterial.name = 'Paint';
    paintMaterial.diffuse = new Color(0.8, 0.1, 0.1);

    const trimMaterial = new PcStandardMaterial();
    trimMaterial.name = 'Trim';
    trimMaterial.diffuse = new Color(0.2, 0.2, 0.25);

    const mesh = new Mesh(app.graphicsDevice);
    let latestRoot: PcEntity | null = null;
    const [cx, cy, cz] = options.chassisPos ?? [1, 2, 3];

    const containerResource = {
        instantiateRenderEntity(): PcEntity {
            const root = new PcEntity(options.rootName, app);

            const chassis = new PcEntity('Chassis', app);
            chassis.setLocalPosition(cx, cy, cz);
            const chassisRender = chassis.addComponent('render', { castShadows: true });
            chassisRender.meshInstances = [new MeshInstance(mesh, paintMaterial), new MeshInstance(mesh, trimMaterial)];
            root.addChild(chassis);

            const lightA = new PcEntity('HeadlightL', app);
            lightA.addComponent('light', { type: 'point', intensity: 1.5 });
            chassis.addChild(lightA);

            const lightB = new PcEntity('HeadlightR', app);
            lightB.addComponent('light', { type: 'spot', intensity: 2.5 });
            chassis.addChild(lightB);

            if (options.includeExtraPath) {
                const segments = options.includeExtraPath.split('/');
                let parent = root;
                for (let i = 0; i < segments.length; i++) {
                    const child = new PcEntity(segments[i], app);
                    parent.addChild(child);
                    parent = child;
                }
            }

            latestRoot = root;
            return root;
        }
    };

    const asset = new Asset(`${options.rootName}.glb`, 'container');
    asset.resource = containerResource;
    asset.loaded = true;

    return {
        asset,
        paintMaterial,
        trimMaterial,
        lastInstantiated: () => latestRoot,
        dispose(): void {
            paintMaterial.destroy();
            trimMaterial.destroy();
        }
    };
}

function createWindowStub(): {
    windowStub: {
        addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
        removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
        dispatchEvent: (event: Record<string, unknown>) => boolean;
        listenerCount: (type: string) => number;
    };
    restore: () => void;
} {
    const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
    const prevWindow = (globalThis as Record<string, unknown>).window;
    const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

    const windowStub = {
        addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
            let set = listeners.get(type);
            if (!set) {
                set = new Set();
                listeners.set(type, set);
            }
            set.add(listener);
        },
        removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
            listeners.get(type)?.delete(listener);
        },
        dispatchEvent(event: Record<string, unknown>): boolean {
            const set = listeners.get(String(event.type));
            if (!set) {
                return true;
            }
            for (const listener of Array.from(set)) {
                if (typeof listener === 'function') {
                    listener(event as unknown as Event);
                } else {
                    listener.handleEvent(event as unknown as Event);
                }
            }
            return true;
        },
        listenerCount(type: string): number {
            return listeners.get(type)?.size ?? 0;
        }
    };

    (globalThis as Record<string, unknown>).window = windowStub;

    return {
        windowStub,
        restore(): void {
            if (hadWindow) {
                (globalThis as Record<string, unknown>).window = prevWindow;
            } else {
                delete (globalThis as Record<string, unknown>).window;
            }
        }
    };
}

const activeRoots: TestRoot[] = [];

function trackRoot(root: TestRoot): TestRoot {
    activeRoots.push(root);
    return root;
}

afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    while (activeRoots.length > 0) {
        const root = activeRoots.pop()!;
        await root.unmount();
    }
});

// ===========================================================================
// 1. ASSETS ADVERSARIAL TESTS
// ===========================================================================

describe('Phase 3 Adversarial (Node): Assets & AssetCache', () => {
    it.each([
        { progress: false, strictMode: false },
        { progress: true, strictMode: false },
        { progress: false, strictMode: true },
        { progress: true, strictMode: true }
    ])(
        'keeps a shared load alive past gcTime for a suspended caller (progress: $progress, StrictMode: $strictMode)',
        async ({ progress, strictMode }) => {
            vi.useFakeTimers();
            const t = trackRoot(createTestRoot({ strictMode }));
            const loader = installControlledAssetLoader(t.app);
            const resolvedByB: Asset[] = [];

            function Consumer({ label, onAsset }: { label: string; onAsset?: (a: Asset) => void }) {
                const asset = useAsset('/shared.json', 'json', { gcTime: 25 });
                onAsset?.(asset);
                return <Entity name={`consumer-${label}`} />;
            }

            function Scene({ showA }: { showA: boolean }) {
                return (
                    <>
                        {showA && (
                            <Suspense fallback={null}>
                                <Consumer label="A" />
                            </Suspense>
                        )}
                        <Suspense fallback={null}>
                            <Consumer label="B" onAsset={(a) => resolvedByB.push(a)} />
                        </Suspense>
                    </>
                );
            }

            await t.render(<Scene showA={true} />);
            expect(loader.loads).toHaveLength(1);
            const sharedAsset = loader.loads[0];
            const unloadSpy = vi.spyOn(sharedAsset, 'unload');

            // Unmount caller A BEFORE load finishes
            await t.rerender(<Scene showA={false} />);

            // Advance past gcTime while load is still in flight
            await act(async () => {
                if (progress) sharedAsset.fire('progress', 1, 4);
                vi.advanceTimersByTime(100);
            });

            expect(unloadSpy).not.toHaveBeenCalled();

            // Now resolve the asset — caller B must resolve cleanly
            await act(async () => {
                loader.resolveUrl('/shared.json', { ok: true });
                await flushMicrotasks();
            });

            expect(unloadSpy).not.toHaveBeenCalled();
            expect(resolvedByB).toContain(sharedAsset);
            expect(t.app.root.findByName('consumer-B')).not.toBeNull();
            expect(loader.loads).toHaveLength(1);
            const key = canonicalCacheKey('/shared.json', 'json');
            expect(getAssetCache(t.app).has(key)).toBe(true);

            await t.rerender(null);
            vi.advanceTimersByTime(25);
            expect(unloadSpy).toHaveBeenCalledTimes(1);
            expect(getAssetCache(t.app).has(key)).toBe(false);
            loader.restore();
        }
    );

    it('concurrent useAssetStatus (leased) + suspended useAsset on same URL: unmounting status caller before load finishes must NOT evict the in-flight asset out from under suspended caller B', async () => {
        vi.useFakeTimers();
        const t = trackRoot(createTestRoot());
        const loader = installControlledAssetLoader(t.app);
        const resolvedByB: Asset[] = [];

        function StatusWatcher() {
            useAssetStatus('/race-evict.json', 'json', { gcTime: 25 });
            return <Entity name="watcher" />;
        }

        function SuspenseConsumer() {
            const asset = useAsset('/race-evict.json', 'json', { gcTime: 25 });
            resolvedByB.push(asset);
            return <Entity name="suspense-consumer" />;
        }

        function Scene({ showWatcher }: { showWatcher: boolean }) {
            return (
                <>
                    {showWatcher && <StatusWatcher />}
                    <Suspense fallback={null}>
                        <SuspenseConsumer />
                    </Suspense>
                </>
            );
        }

        // Watcher commits immediately (refCount -> 1); SuspenseConsumer suspends (its useEffect has NOT run yet)
        await t.render(<Scene showWatcher={true} />);
        expect(loader.loads).toHaveLength(1);
        const sharedAsset = loader.loads[0];
        const unloadSpy = vi.spyOn(sharedAsset, 'unload');

        // Watcher unmounts while SuspenseConsumer is STILL mounted & suspended waiting for the promise
        await t.rerender(<Scene showWatcher={false} />);

        // Load takes 60ms (> gcTime of 25ms)
        await act(async () => {
            vi.advanceTimersByTime(60);
        });

        // Asset MUST NOT be unloaded/evicted while still loading for mounted suspended consumer B
        expect(unloadSpy).not.toHaveBeenCalled();
        expect(getAssetCache(t.app).has(canonicalCacheKey('/race-evict.json', 'json'))).toBe(true);

        await act(async () => {
            loader.resolveUrl('/race-evict.json', { ready: true });
            await flushMicrotasks();
        });

        expect(resolvedByB).toContain(sharedAsset);
        expect(t.app.root.findByName('suspense-consumer')).not.toBeNull();
        loader.restore();
    });

    it('rechecks a lazy asset that began loading after its last release scheduled eviction', () => {
        vi.useFakeTimers();
        const t = trackRoot(createTestRoot());
        const loader = installControlledAssetLoader(t.app);
        const cache = getAssetCache(t.app);
        const entry = cache.acquire('/lazy.json', 'json', { lazy: true, gcTime: 25 });
        cache.retain(entry.key);
        cache.release(entry.key);

        t.app.assets.load(entry.asset);
        entry.asset.fire('progress', 1, 4);
        vi.advanceTimersByTime(25);
        expect(cache.get(entry.key)).toBe(entry);

        loader.resolveUrl('/lazy.json');
        vi.advanceTimersByTime(25);
        expect(cache.has(entry.key)).toBe(false);
    });

    it('allows a commit after settlement at gcTime=0 and evicts on the first tick after release', () => {
        vi.useFakeTimers();
        const t = trackRoot(createTestRoot());
        const loader = installControlledAssetLoader(t.app);
        const cache = getAssetCache(t.app);
        const entry = cache.acquire('/zero.json', 'json', { gcTime: 0 });
        loader.resolveUrl('/zero.json');
        vi.advanceTimersByTime(1);
        expect(cache.get(entry.key)).toBe(entry);

        cache.retain(entry.key);
        cache.release(entry.key);
        vi.advanceTimersByTime(0);
        expect(cache.has(entry.key)).toBe(false);
    });

    it('cancels pending eviction when a new caller requests infinite retention', () => {
        vi.useFakeTimers();
        const t = trackRoot(createTestRoot());
        const loader = installControlledAssetLoader(t.app);
        const cache = getAssetCache(t.app);
        const entry = cache.acquire('/pinned.json', 'json', { gcTime: 25 });
        loader.resolveUrl('/pinned.json');
        cache.acquire('/pinned.json', 'json', { gcTime: Infinity });
        vi.advanceTimersByTime(100);
        expect(cache.get(entry.key)).toBe(entry);
        cache.retain(entry.key);
        cache.release(entry.key);
        vi.advanceTimersByTime(100);
        expect(cache.get(entry.key)).toBe(entry);
    });

    it('switching src rapidly A -> B -> A within gcTime re-acquires A without reloading and evicts B after gcTime', async () => {
        vi.useFakeTimers();
        const t = trackRoot(createTestRoot());
        const loader = installControlledAssetLoader(t.app);
        const seenAssets: Asset[] = [];

        function Consumer({ src }: { src: string }) {
            const asset = useAsset(src, 'json', { gcTime: 50 });
            seenAssets.push(asset);
            return <Entity name={`loaded-${src}`} />;
        }

        await t.render(
            <Suspense fallback={null}>
                <Consumer src="/a.json" />
            </Suspense>
        );
        await act(async () => {
            loader.resolveUrl('/a.json', { id: 'A' });
            await flushMicrotasks();
        });
        const assetA = loader.byUrl.get('/a.json')![0];
        const unloadASpy = vi.spyOn(assetA, 'unload');

        // Switch A -> B
        await t.rerender(
            <Suspense fallback={null}>
                <Consumer src="/b.json" />
            </Suspense>
        );
        await act(async () => {
            loader.resolveUrl('/b.json', { id: 'B' });
            await flushMicrotasks();
        });
        const assetB = loader.byUrl.get('/b.json')![0];
        const unloadBSpy = vi.spyOn(assetB, 'unload');

        // Wait 20ms (< gcTime 50ms), then switch back B -> A
        await act(async () => {
            vi.advanceTimersByTime(20);
        });
        await t.rerender(
            <Suspense fallback={null}>
                <Consumer src="/a.json" />
            </Suspense>
        );

        // A must NOT be reloaded or unloaded
        expect(loader.byUrl.get('/a.json')).toHaveLength(1);
        expect(unloadASpy).not.toHaveBeenCalled();
        expect(seenAssets[seenAssets.length - 1]).toBe(assetA);

        // Advance past B's gcTime (50ms)
        await act(async () => {
            vi.advanceTimersByTime(60);
        });

        // B must be evicted while A remains cached
        expect(unloadBSpy).toHaveBeenCalledTimes(1);
        expect(unloadASpy).not.toHaveBeenCalled();
        expect(getAssetCache(t.app).has(canonicalCacheKey('/b.json', 'json'))).toBe(false);
        expect(getAssetCache(t.app).has(canonicalCacheKey('/a.json', 'json'))).toBe(true);
        expect(t.app.assets.get(assetB.id)).toBeUndefined();
        expect(t.app.assets.get(assetA.id)).toBe(assetA);
        loader.restore();
    });

    it('app.destroy() while assets are still loading / leased / pending GC timer clears timers and never throws on destroyed app.assets', async () => {
        vi.useFakeTimers();
        const t = createTestRoot();
        const loader = installControlledAssetLoader(t.app);
        const cache = getAssetCache(t.app);

        // 1. Loading asset (in-flight)
        const loadingEntry = cache.acquire('/still-loading.json', 'json', { gcTime: 40 });
        // 2. Loaded & actively leased asset
        const leasedEntry = cache.acquire('/leased.json', 'json', { gcTime: 40 });
        loader.resolveUrl('/leased.json', { leased: true });
        cache.retain(leasedEntry.key);
        // 3. Released asset with a pending GC timer
        const pendingGcEntry = cache.acquire('/pending-gc.json', 'json', { gcTime: 40 });
        loader.resolveUrl('/pending-gc.json', { gc: true });
        cache.retain(pendingGcEntry.key);
        cache.release(pendingGcEntry.key);

        const unloadLoadingSpy = vi.spyOn(loadingEntry.asset, 'unload');
        const unloadPendingGcSpy = vi.spyOn(pendingGcEntry.asset, 'unload');

        // Destroy the app BEFORE unmounting or resolving timers
        expect(() => t.app.destroy()).not.toThrow();

        // Reset spies after engine's own destroy() teardown so we specifically verify
        // that AssetCache's GC timer was cancelled and never touches destroyed assets/registry.
        unloadPendingGcSpy.mockClear();
        unloadLoadingSpy.mockClear();

        // Advance timers past gcTime — pending GC timer MUST have been cleared and MUST NOT throw
        expect(() => vi.advanceTimersByTime(200)).not.toThrow();
        expect(unloadPendingGcSpy).not.toHaveBeenCalled();

        // Late release calls after app.destroy() must not throw
        expect(() => cache.release(leasedEntry.key)).not.toThrow();

        // Late asset events firing after app.destroy() must not throw
        expect(() => loadingEntry.asset.fire('load', loadingEntry.asset)).not.toThrow();
        expect(() => loadingEntry.asset.fire('error', new Error('late'), loadingEntry.asset)).not.toThrow();
        expect(unloadLoadingSpy).not.toHaveBeenCalled();

        loader.restore();
    });

    it('canonicalCacheKey handles undefined vs omitted keys, NaN, -0, Date (including Invalid Date), Uint8Array, circular refs, and Sogs mapUrl functions', () => {
        // undefined vs omitted keys (nested and top-level)
        const kOmitted = canonicalCacheKey('/m.glb', 'container', { data: { a: 1 } });
        const kUndefined = canonicalCacheKey('/m.glb', 'container', { data: { a: 1, b: undefined } });
        expect(kUndefined).toBe(kOmitted);

        const kNoData = canonicalCacheKey('/m.glb', 'container');
        const kOnlyUndefData = canonicalCacheKey('/m.glb', 'container', { data: { ghost: undefined } });
        expect(kOnlyUndefData).toBe(kNoData);

        // NaN, Infinity, -Infinity, null must NOT collapse together (JSON.stringify collapses all of them to null!)
        const kNaN = canonicalCacheKey('/x', 'json', { data: { v: Number.NaN } });
        const kInf = canonicalCacheKey('/x', 'json', { data: { v: Number.POSITIVE_INFINITY } });
        const kNegInf = canonicalCacheKey('/x', 'json', { data: { v: Number.NEGATIVE_INFINITY } });
        const kNull = canonicalCacheKey('/x', 'json', { data: { v: null } });
        expect(new Set([kNaN, kInf, kNegInf, kNull]).size).toBe(4);

        // -0 vs +0
        const kNegZero = canonicalCacheKey('/x', 'json', { data: { v: -0 } });
        const kPosZero = canonicalCacheKey('/x', 'json', { data: { v: 0 } });
        expect(kNegZero).toBe(kPosZero);

        // Valid Date objects (same instant => same key, different instant => distinct key)
        const d1 = new Date('2026-01-01T00:00:00.000Z');
        const d2 = new Date('2026-01-01T00:00:00.000Z');
        const d3 = new Date('2026-06-01T00:00:00.000Z');
        expect(canonicalCacheKey('/x', 'json', { data: { d: d1 } })).toBe(
            canonicalCacheKey('/x', 'json', { data: { d: d2 } })
        );
        expect(canonicalCacheKey('/x', 'json', { data: { d: d1 } })).not.toBe(
            canonicalCacheKey('/x', 'json', { data: { d: d3 } })
        );

        // Invalid Date (`new Date(NaN)`) MUST NOT throw RangeError: Invalid time value!
        expect(() => canonicalCacheKey('/x', 'json', { data: { d: new Date(Number.NaN) } })).not.toThrow();

        // Uint8Array payloads (must not throw; same ref => same key; distinct instances => distinct keys)
        const bytesA = new Uint8Array([1, 2, 3]);
        const bytesB = new Uint8Array([4, 5, 6]);
        expect(canonicalCacheKey('/x', 'binary', { file: { contents: bytesA } })).toBe(
            canonicalCacheKey('/x', 'binary', { file: { contents: bytesA } })
        );
        expect(canonicalCacheKey('/x', 'binary', { file: { contents: bytesA } })).not.toBe(
            canonicalCacheKey('/x', 'binary', { file: { contents: bytesB } })
        );

        // Circular references (self-referencing object + self-referencing array + mutual cycle)
        const cyclicObj: Record<string, unknown> = { tag: 'root' };
        cyclicObj.self = cyclicObj;
        const cyclicArr: unknown[] = [1];
        cyclicArr.push(cyclicArr);
        expect(() => canonicalCacheKey('/x', 'json', { data: cyclicObj })).not.toThrow();
        expect(() => canonicalCacheKey('/x', 'json', { data: { arr: cyclicArr } })).not.toThrow();

        // Two different Sogs mapUrl functions produce distinct keys; same fn produces identical key
        const mapUrl1 = (u: string) => `https://cdn1.example/${u}`;
        const mapUrl2 = (u: string) => `https://cdn2.example/${u}`;
        const kSogs1a = canonicalCacheKey({ url: '/scene.sog', mapUrl: mapUrl1 }, 'gsplat');
        const kSogs1b = canonicalCacheKey({ url: '/scene.sog', mapUrl: mapUrl1 }, 'gsplat');
        const kSogs2 = canonicalCacheKey({ url: '/scene.sog', mapUrl: mapUrl2 }, 'gsplat');
        expect(kSogs1a).toBe(kSogs1b);
        expect(kSogs1a).not.toBe(kSogs2);
    });

    it('useAssets([]) empty array + dynamic addition/removal across re-renders has zero hook-count violations and releases removed leases', async () => {
        vi.useFakeTimers();
        const t = trackRoot(createTestRoot());
        const loader = installControlledAssetLoader(t.app);
        const snapshots: string[][] = [];

        function Batch({ requests }: { requests: readonly AssetRequest[] }) {
            const assets = useAssets(requests);
            snapshots.push(assets.map((a) => a.name));
            return <Entity name={`count-${assets.length}`} />;
        }

        // 1. Empty array
        await t.render(
            <Suspense fallback={null}>
                <Batch requests={[]} />
            </Suspense>
        );
        expect(snapshots[snapshots.length - 1]).toEqual([]);
        expect(t.app.root.findByName('count-0')).not.toBeNull();

        // 2. Grow [] -> [A, B]
        const reqA: AssetRequest = { src: '/batch-a.json', type: 'json', options: { gcTime: 40 } };
        const reqB: AssetRequest = { src: '/batch-b.json', type: 'json', options: { gcTime: 40 } };
        await t.rerender(
            <Suspense fallback={null}>
                <Batch requests={[reqA, reqB]} />
            </Suspense>
        );
        // Both started in parallel before suspending
        expect(loader.byUrl.has('/batch-a.json')).toBe(true);
        expect(loader.byUrl.has('/batch-b.json')).toBe(true);

        await act(async () => {
            loader.resolveUrl('/batch-a.json', { a: 1 });
            loader.resolveUrl('/batch-b.json', { b: 2 });
            await flushMicrotasks();
        });
        expect(snapshots[snapshots.length - 1]).toEqual(['/batch-a.json', '/batch-b.json']);
        const assetA = loader.byUrl.get('/batch-a.json')![0];
        const assetB = loader.byUrl.get('/batch-b.json')![0];
        const unloadA = vi.spyOn(assetA, 'unload');
        const unloadB = vi.spyOn(assetB, 'unload');

        // 3. Shrink [A, B] -> [B] (no hook-count violation; A's lease must be released)
        await t.rerender(
            <Suspense fallback={null}>
                <Batch requests={[reqB]} />
            </Suspense>
        );
        expect(snapshots[snapshots.length - 1]).toEqual(['/batch-b.json']);

        await act(async () => {
            vi.advanceTimersByTime(60);
        });
        expect(unloadA).toHaveBeenCalledTimes(1);
        expect(unloadB).not.toHaveBeenCalled();

        // 4. Shrink [B] -> [] (B's lease must now be released)
        await t.rerender(
            <Suspense fallback={null}>
                <Batch requests={[]} />
            </Suspense>
        );
        await act(async () => {
            vi.advanceTimersByTime(60);
        });
        expect(unloadB).toHaveBeenCalledTimes(1);
        loader.restore();
    });
});

// ===========================================================================
// 2. MODEL / NODE / NODES / MATERIAL SLOTS / PORTAL ADVERSARIAL TESTS
// ===========================================================================

describe('Phase 3 Adversarial (Node): Model, Node, Nodes, Material slots & Portal', () => {
    it('swapping <Model asset={assetA} /> -> <Model asset={assetB} /> re-binds <Node> and <Nodes> to B and restores A baselines BEFORE destroying A', async () => {
        const t = trackRoot(createTestRoot());
        const rigA = createSyntheticGlbAsset(t.app, { rootName: 'ModelA', chassisPos: [1, 2, 3] });
        const rigB = createSyntheticGlbAsset(t.app, { rootName: 'ModelB', chassisPos: [4, 5, 6] });

        let latestNodeRef: PcEntity | null = null;
        function Scene({ asset }: { asset: Asset }) {
            return (
                <Model asset={asset}>
                    <Node
                        path="Chassis"
                        position={[99, 88, 77]}
                        ref={(el) => {
                            latestNodeRef = el;
                        }}
                    />
                    <Nodes match="**[light]">
                        <Light intensity={42} />
                    </Nodes>
                </Model>
            );
        }

        await t.render(<Scene asset={rigA.asset} />);
        await act(async () => {
            await flushMicrotasks();
        });

        const rootA = rigA.lastInstantiated()!;
        const chassisA = rootA.findByName('Chassis') as PcEntity;
        const headLA = rootA.findByName('HeadlightL') as PcEntity;
        const headRA = rootA.findByName('HeadlightR') as PcEntity;

        expect(latestNodeRef).toBe(chassisA);
        expect(chassisA.getLocalPosition().x).toBe(99);
        expect(headLA.light!.intensity).toBe(42);
        expect(headRA.light!.intensity).toBe(42);

        // Record A's state at the exact instant rootA.destroy() is invoked
        let chassisPosAtDestroy: Vec3 | null = null;
        let headLIntensityAtDestroy: number | null = null;
        let headRIntensityAtDestroy: number | null = null;
        const origDestroy = rootA.destroy.bind(rootA);
        vi.spyOn(rootA, 'destroy').mockImplementation(() => {
            chassisPosAtDestroy = chassisA.getLocalPosition().clone();
            headLIntensityAtDestroy = headLA.light?.intensity ?? null;
            headRIntensityAtDestroy = headRA.light?.intensity ?? null;
            origDestroy();
        });

        // Swap assetA -> assetB
        await t.rerender(<Scene asset={rigB.asset} />);
        await act(async () => {
            await flushMicrotasks();
        });

        // Baselines on A MUST have been restored BEFORE rootA.destroy() ran
        expect(chassisPosAtDestroy).not.toBeNull();
        expect(chassisPosAtDestroy!.x).toBeCloseTo(1);
        expect(chassisPosAtDestroy!.y).toBeCloseTo(2);
        expect(chassisPosAtDestroy!.z).toBeCloseTo(3);
        expect(headLIntensityAtDestroy).toBeCloseTo(1.5);
        expect(headRIntensityAtDestroy).toBeCloseTo(2.5);

        // B's entities must be cleanly bound
        const rootB = rigB.lastInstantiated()!;
        const chassisB = rootB.findByName('Chassis') as PcEntity;
        const headLB = rootB.findByName('HeadlightL') as PcEntity;
        const headRB = rootB.findByName('HeadlightR') as PcEntity;

        expect(latestNodeRef).toBe(chassisB);
        expect(chassisB.getLocalPosition().x).toBe(99);
        expect(chassisB.getLocalPosition().y).toBe(88);
        expect(chassisB.getLocalPosition().z).toBe(77);
        expect(headLB.light!.intensity).toBe(42);
        expect(headRB.light!.intensity).toBe(42);

        // Shared ContainerResource of A was not unloaded
        expect(rigA.asset.loaded).toBe(true);

        rigA.dispose();
        rigB.dispose();
    });

    it('<Model> inside <Activity mode="hidden"> -> "visible" -> "hidden" -> "visible" hides and restores adopted GLB hierarchy cleanly', async () => {
        const t = trackRoot(createTestRoot());
        const rig = createSyntheticGlbAsset(t.app, { rootName: 'ActivityModel', chassisPos: [1, 2, 3] });

        function Scene({ mode }: { mode: 'hidden' | 'visible' }) {
            return (
                <Activity mode={mode}>
                    <Model asset={rig.asset}>
                        <Node path="Chassis" position={[10, 20, 30]} />
                    </Model>
                </Activity>
            );
        }

        await t.render(<Scene mode="hidden" />);
        const modelRoot = rig.lastInstantiated()!;
        const chassis = modelRoot.findByName('Chassis') as PcEntity;

        // While hidden, instantiated model root MUST be disabled
        expect(modelRoot.enabled).toBe(false);
        expect(chassis.enabled).toBe(false);

        // Reveal via Activity mode="visible"
        await t.rerender(<Scene mode="visible" />);
        expect(modelRoot.enabled).toBe(true);
        expect(chassis.enabled).toBe(true);
        expect(chassis.getLocalPosition().x).toBe(10);
        expect(chassis.getLocalPosition().y).toBe(20);
        expect(chassis.getLocalPosition().z).toBe(30);

        // Hide again and restore again
        await t.rerender(<Scene mode="hidden" />);
        expect(modelRoot.enabled).toBe(false);
        expect(chassis.enabled).toBe(false);

        await t.rerender(<Scene mode="visible" />);
        expect(modelRoot.enabled).toBe(true);
        expect(chassis.enabled).toBe(true);
        expect(chassis.getLocalPosition().x).toBe(10);

        rig.dispose();
    });

    it('<Node> wrapping <StandardMaterial slot="name:Paint" /> switching "name:Paint" -> "name:Trim" -> removed restores every authored material cleanly', async () => {
        const t = trackRoot(createTestRoot());
        const rig = createSyntheticGlbAsset(t.app, { rootName: 'SlotCar' });
        let matRef: PcMaterial | null = null;

        function Scene({ slot, mountMat = true }: { slot?: string; mountMat?: boolean }) {
            return (
                <Model asset={rig.asset}>
                    <Node path="Chassis">
                        {mountMat && (
                            <StandardMaterial
                                slot={slot}
                                diffuse="#00ff00"
                                ref={(m) => {
                                    matRef = m;
                                }}
                            />
                        )}
                    </Node>
                </Model>
            );
        }

        // 1. Mount with slot="name:Paint"
        await t.render(<Scene slot="name:Paint" />);
        const chassis = rig.lastInstantiated()!.findByName('Chassis') as PcEntity;
        const [miPaint, miTrim] = chassis.render!.meshInstances;

        expect(matRef).not.toBeNull();
        expect(miPaint.material).toBe(matRef);
        expect(miTrim.material).toBe(rig.trimMaterial);

        // 2. Switch slot="name:Paint" -> slot="name:Trim"
        await t.rerender(<Scene slot="name:Trim" />);
        expect(miPaint.material).toBe(rig.paintMaterial);
        expect(miTrim.material).toBe(matRef);

        // 3. Remove `slot` prop (slot={undefined}) — Trim must be restored AND entity must NOT be polluted with stray `entity.material`
        await t.rerender(<Scene slot={undefined} />);
        expect(miPaint.material).toBe(rig.paintMaterial);
        expect(miTrim.material).toBe(rig.trimMaterial);
        expect('material' in chassis).toBe(false);

        // 4. Re-apply slot="name:Trim" then unmount <StandardMaterial> completely
        await t.rerender(<Scene slot="name:Trim" mountMat={true} />);
        expect(miTrim.material).toBe(matRef);
        await t.rerender(<Scene slot="name:Trim" mountMat={false} />);
        expect(miTrim.material).toBe(rig.trimMaterial);

        rig.dispose();
    });

    it('<Node> targeting a missing path does not crash, logs dev warning, and recovers when model swaps to one containing that path', async () => {
        const t = trackRoot(createTestRoot());
        const rigWithout = createSyntheticGlbAsset(t.app, { rootName: 'ModelWithout' });
        const rigWith = createSyntheticGlbAsset(t.app, {
            rootName: 'ModelWith',
            includeExtraPath: 'Secret/Core'
        });

        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        let resolvedRef: PcEntity | null = null;

        function Scene({ asset }: { asset: Asset }) {
            return (
                <Model asset={asset}>
                    <Node
                        path="Secret/Core"
                        position={[7, 8, 9]}
                        ref={(el) => {
                            resolvedRef = el;
                        }}
                    >
                        <Entity name="AttachedChild" />
                    </Node>
                </Model>
            );
        }

        await expect(t.render(<Scene asset={rigWithout.asset} />)).resolves.toBeUndefined();
        expect(resolvedRef).toBeNull();
        expect(warnSpy).toHaveBeenCalled();

        // Swap to model that DOES contain Secret/Core
        await t.rerender(<Scene asset={rigWith.asset} />);
        const core = rigWith.lastInstantiated()!.findByName('Core') as PcEntity;
        expect(resolvedRef).toBe(core);
        expect(core.getLocalPosition().x).toBe(7);
        expect(core.getLocalPosition().y).toBe(8);
        expect(core.getLocalPosition().z).toBe(9);
        expect(core.findByName('AttachedChild')).not.toBeNull();

        rigWithout.dispose();
        rigWith.dispose();
    });

    it('createPortal into an entity destroyed externally before React unmounts portal does not throw on update or unmount', async () => {
        const t = trackRoot(createTestRoot());
        const externalTarget = new PcEntity('ExternalPortalTarget', t.app);
        t.app.root.addChild(externalTarget);

        function Scene({ mounted, intensity }: { mounted: boolean; intensity: number }) {
            if (!mounted) {
                return null;
            }
            return createPortal(
                <Entity name="PortaledChild">
                    <Light type="point" intensity={intensity} />
                </Entity>,
                externalTarget
            );
        }

        await t.render(<Scene mounted={true} intensity={2} />);
        const portaled = externalTarget.findByName('PortaledChild') as PcEntity;
        expect(portaled).not.toBeNull();
        expect(portaled.light!.intensity).toBe(2);

        // Externally destroy the target entity BEFORE React knows
        externalTarget.destroy();

        // Updating and then unmounting the portal MUST NOT throw
        await expect(t.rerender(<Scene mounted={true} intensity={5} />)).resolves.toBeUndefined();
        await expect(t.rerender(<Scene mounted={false} intensity={5} />)).resolves.toBeUndefined();
    });
});

// ===========================================================================
// 3. POINTER MANAGER ADVERSARIAL TESTS
// ===========================================================================

describe('Phase 3 Adversarial (Node): PointerManager', () => {
    it('multi-camera hit resolution: respects priority, camera.rect, clearColorBuffer stop vs fallthrough, and skips renderTarget cameras', async () => {
        const gpuBackend = createGpuPicker();
        const t = trackRoot(createTestRoot({ pointer: null }));
        const pointer = new PointerManager(t.app, t.canvas as unknown as EventTarget, { backend: gpuBackend });
        t.container.pointer = pointer;

        const preparedCameras: string[] = [];
        let bgEntity: PcEntity | null = null;
        let overlayEntity: PcEntity | null = null;
        const hits: string[] = [];

        const rtTex = new Texture(t.app.graphicsDevice, { width: 64, height: 64 });
        const rt = new RenderTarget({ colorBuffer: rtTex, depth: false });

        let overlayCamComp: CameraComponent | null = null;
        let bgCamComp: CameraComponent | null = null;
        let rtCamComp: CameraComponent | null = null;

        let currentCamera: CameraComponent | null = null;
        let overlayShouldHit = false;

        vi.spyOn(Picker.prototype, 'prepare').mockImplementation(function (this: Picker, camera: CameraComponent) {
            currentCamera = camera;
            preparedCameras.push(camera.entity.name);
        });
        vi.spyOn(Picker.prototype, 'getSelectionAsync').mockImplementation(async () => {
            if (currentCamera === overlayCamComp && overlayShouldHit && overlayEntity) {
                return [{ node: overlayEntity } as unknown as MeshInstance];
            }
            if (currentCamera === bgCamComp && bgEntity) {
                return [{ node: bgEntity } as unknown as MeshInstance];
            }
            return [];
        });

        function Scene({ overlayOpaque }: { overlayOpaque: boolean }) {
            return (
                <>
                    <Entity name="BgCam">
                        <Camera
                            priority={0}
                            rect={new Vec4(0, 0, 1, 1)}
                            clearColorBuffer={true}
                            ref={(c) => {
                                bgCamComp = c;
                            }}
                        />
                    </Entity>
                    <Entity name="OverlayCam">
                        <Camera
                            priority={10}
                            rect={new Vec4(0.5, 0, 0.5, 1)}
                            clearColorBuffer={overlayOpaque}
                            ref={(c) => {
                                overlayCamComp = c;
                            }}
                        />
                    </Entity>
                    <Entity name="RenderTargetCam">
                        <Camera
                            priority={100}
                            rect={new Vec4(0, 0, 1, 1)}
                            renderTarget={rt}
                            ref={(c) => {
                                rtCamComp = c;
                            }}
                        />
                    </Entity>
                    <Entity
                        name="BgTarget"
                        ref={(e) => {
                            bgEntity = e;
                        }}
                        onClick={() => hits.push('bg')}
                    />
                    <Entity
                        name="OverlayTarget"
                        ref={(e) => {
                            overlayEntity = e;
                        }}
                        onClick={() => hits.push('overlay')}
                    />
                </>
            );
        }

        // Case 1: clearColorBuffer=false on OverlayCam (transparent) -> falls through to BgCam on miss; RenderTargetCam skipped
        await t.render(<Scene overlayOpaque={false} />);
        expect(rtCamComp?.renderTarget).toBe(rt);

        preparedCameras.length = 0;
        hits.length = 0;
        overlayShouldHit = false;
        await pointer.handleDomEvent('pointerdown', { clientX: 600, clientY: 300, button: 0, pointerId: 1 });
        await pointer.handleDomEvent('pointerup', { clientX: 600, clientY: 300, button: 0, pointerId: 1 });

        expect(preparedCameras).not.toContain('RenderTargetCam');
        expect(preparedCameras.slice(0, 2)).toEqual(['OverlayCam', 'BgCam']);
        expect(hits).toEqual(['bg']);

        // Case 2: clearColorBuffer=true on OverlayCam (opaque stop) -> stops at OverlayCam even on miss!
        await t.rerender(<Scene overlayOpaque={true} />);
        preparedCameras.length = 0;
        hits.length = 0;
        overlayShouldHit = false;
        await pointer.handleDomEvent('pointerdown', { clientX: 600, clientY: 300, button: 0, pointerId: 1 });
        await pointer.handleDomEvent('pointerup', { clientX: 600, clientY: 300, button: 0, pointerId: 1 });

        expect(preparedCameras).toEqual(['OverlayCam', 'OverlayCam']);
        expect(hits).toEqual([]);

        // Case 3: Click outside OverlayCam's right-half rect (x=100 of 800) -> skips OverlayCam, hits BgCam directly!
        preparedCameras.length = 0;
        hits.length = 0;
        await pointer.handleDomEvent('pointerdown', { clientX: 100, clientY: 300, button: 0, pointerId: 1 });
        await pointer.handleDomEvent('pointerup', { clientX: 100, clientY: 300, button: 0, pointerId: 1 });

        expect(preparedCameras).toEqual(['BgCam', 'BgCam']);
        expect(hits).toEqual(['bg']);

        // Case 4: OverlayCam hits OverlayTarget -> stops immediately and delivers overlay click
        preparedCameras.length = 0;
        hits.length = 0;
        overlayShouldHit = true;
        await pointer.handleDomEvent('pointerdown', { clientX: 600, clientY: 300, button: 0, pointerId: 1 });
        await pointer.handleDomEvent('pointerup', { clientX: 600, clientY: 300, button: 0, pointerId: 1 });

        expect(preparedCameras).toEqual(['OverlayCam', 'OverlayCam']);
        expect(hits).toEqual(['overlay']);

        pointer.dispose();
        rt.destroy();
        rtTex.destroy();
    });

    it('unified GSplatComponent hit (hit.entity instead of MeshInstance.node) resolves entity and enables app.scene.gsplat.enableIds', async () => {
        const gpuBackend = createGpuPicker();
        const t = trackRoot(createTestRoot({ pointer: null }));
        const pointer = new PointerManager(t.app, t.canvas as unknown as EventTarget, { backend: gpuBackend });
        t.container.pointer = pointer;

        let splatEntity: PcEntity | null = null;
        let receivedEntity: PcEntity | null = null;
        let receivedHit: unknown = null;

        vi.spyOn(Picker.prototype, 'prepare').mockImplementation(() => undefined);
        vi.spyOn(Picker.prototype, 'getSelectionAsync').mockImplementation(async () => {
            const comp = splatEntity?.gsplat as GSplatComponent | undefined;
            return comp ? ([comp] as unknown as MeshInstance[]) : [];
        });

        await t.render(
            <>
                <Entity name="Cam">
                    <Camera />
                </Entity>
                <Entity
                    name="SplatTarget"
                    ref={(e) => {
                        splatEntity = e;
                    }}
                    onClick={(e) => {
                        receivedEntity = e.entity;
                        receivedHit = e.hit;
                    }}
                >
                    <GSplat />
                </Entity>
            </>
        );

        expect(splatEntity?.gsplat).toBeDefined();
        expect('node' in (splatEntity!.gsplat as object)).toBe(false);
        expect((t.app.scene.gsplat as { enableIds?: boolean }).enableIds).toBeFalsy();

        await pointer.handleDomEvent('pointerdown', { clientX: 400, clientY: 300, button: 0, pointerId: 1 });
        await pointer.handleDomEvent('pointerup', { clientX: 400, clientY: 300, button: 0, pointerId: 1 });

        expect((t.app.scene.gsplat as { enableIds?: boolean }).enableIds).toBe(true);
        expect(receivedEntity).toBe(splatEntity);
        expect(receivedHit).toBe(splatEntity!.gsplat);

        pointer.dispose();
    });

    it('multi-touch: multiple pointerIds simultaneously hovering and capturing different entities do not corrupt each other', async () => {
        const backend = createMockPickerBackend();
        const t = trackRoot(createTestRoot({ pointer: null }));
        const pointer = new PointerManager(t.app, t.canvas as unknown as EventTarget, { backend });
        t.container.pointer = pointer;

        let entA: PcEntity | null = null;
        let entB: PcEntity | null = null;
        let entC: PcEntity | null = null;
        const log: string[] = [];

        await t.render(
            <>
                <Entity
                    name="A"
                    ref={(e) => {
                        entA = e;
                    }}
                    onPointerEnter={(e) => log.push(`A:enter:${e.pointerId}`)}
                    onPointerLeave={(e) => log.push(`A:leave:${e.pointerId}`)}
                    onPointerDown={(e) => {
                        log.push(`A:down:${e.pointerId}`);
                        e.setPointerCapture();
                    }}
                    onPointerMove={(e) => log.push(`A:move:${e.pointerId}`)}
                    onPointerUp={(e) => log.push(`A:up:${e.pointerId}`)}
                />
                <Entity
                    name="B"
                    ref={(e) => {
                        entB = e;
                    }}
                    onPointerEnter={(e) => log.push(`B:enter:${e.pointerId}`)}
                    onPointerLeave={(e) => log.push(`B:leave:${e.pointerId}`)}
                    onPointerMove={(e) => log.push(`B:move:${e.pointerId}`)}
                />
                <Entity
                    name="C"
                    ref={(e) => {
                        entC = e;
                    }}
                    onPointerEnter={(e) => log.push(`C:enter:${e.pointerId}`)}
                    onPointerLeave={(e) => log.push(`C:leave:${e.pointerId}`)}
                    onPointerMove={(e) => log.push(`C:move:${e.pointerId}`)}
                />
            </>
        );

        // Pointer 1 hovers A, Pointer 2 hovers B
        backend.setNextHit({ entity: entA! });
        await pointer.handleDomEvent('pointermove', { clientX: 10, clientY: 10, pointerId: 1 });
        backend.setNextHit({ entity: entB! });
        await pointer.handleDomEvent('pointermove', { clientX: 200, clientY: 200, pointerId: 2 });

        // Pointer 1 presses down and captures A
        backend.setNextHit({ entity: entA! });
        await pointer.handleDomEvent('pointerdown', { clientX: 10, clientY: 10, button: 0, pointerId: 1 });

        log.length = 0;
        backend.resetPickCount();

        // Pointer 1 moves over B's coordinates -> MUST route directly to A with 0 picks & NOT touch B/Pointer 2
        backend.setNextHit({ entity: entB! });
        await pointer.handleDomEvent('pointermove', { clientX: 200, clientY: 200, pointerId: 1 });
        expect(backend.pickCount).toBe(0);
        expect(log).toEqual(['A:move:1']);

        // Pointer 2 moves from B -> C -> MUST leave B and enter C cleanly while Pointer 1 stays captured on A
        log.length = 0;
        backend.setNextHit({ entity: entC! });
        await pointer.handleDomEvent('pointermove', { clientX: 400, clientY: 400, pointerId: 2 });
        expect(log).toEqual(['B:leave:2', 'C:enter:2', 'C:move:2']);

        // Pointer 1 releases -> only Pointer 1 releases capture; Pointer 2 still hovers C
        log.length = 0;
        await pointer.handleDomEvent('pointerup', { clientX: 200, clientY: 200, button: 0, pointerId: 1 });
        expect(log).toEqual(['A:up:1']);

        // Pointer 2 leaves C -> C:leave:2 fires (proving Pointer 2 hover chain was never corrupted)
        log.length = 0;
        backend.setNextHit(null);
        await pointer.handleDomEvent('pointermove', { clientX: 700, clientY: 500, pointerId: 2 });
        expect(log).toEqual(['C:leave:2']);

        pointer.dispose();
    });

    it('unmounting currently hovered and pointer-captured <Entity> mid-drag does not throw or leave stale state', async () => {
        const backend = createMockPickerBackend();
        const t = trackRoot(createTestRoot({ pointer: null }));
        const pointer = new PointerManager(t.app, t.canvas as unknown as EventTarget, { backend });
        t.container.pointer = pointer;

        let entA: PcEntity | null = null;
        let entB: PcEntity | null = null;
        const eventsA: string[] = [];
        const eventsB: string[] = [];

        function Scene({ showA }: { showA: boolean }) {
            return (
                <>
                    {showA && (
                        <Entity
                            name="A"
                            ref={(e) => {
                                entA = e;
                            }}
                            onPointerEnter={() => eventsA.push('enter')}
                            onPointerDown={(e) => {
                                eventsA.push('down');
                                e.setPointerCapture();
                            }}
                            onPointerMove={() => eventsA.push('move')}
                            onPointerUp={() => eventsA.push('up')}
                        />
                    )}
                    <Entity
                        name="B"
                        ref={(e) => {
                            entB = e;
                        }}
                        onPointerEnter={() => eventsB.push('enter')}
                        onPointerMove={() => eventsB.push('move')}
                        onClick={() => eventsB.push('click')}
                    />
                </>
            );
        }

        await t.render(<Scene showA={true} />);

        // Hover and capture A
        backend.setNextHit({ entity: entA! });
        await pointer.handleDomEvent('pointermove', { clientX: 50, clientY: 50, pointerId: 7 });
        await pointer.handleDomEvent('pointerdown', { clientX: 50, clientY: 50, button: 0, pointerId: 7 });
        await pointer.handleDomEvent('pointermove', { clientX: 60, clientY: 60, pointerId: 7 });
        expect(eventsA).toEqual(['enter', 'move', 'down', 'move']);

        // Unmount A mid-drag while captured AND hovered!
        eventsA.length = 0;
        await t.rerender(<Scene showA={false} />);

        // Subsequent pointer events on the same pointerId targeting B must work cleanly with 0 errors and 0 stale A events
        backend.setNextHit({ entity: entB! });
        await expect(
            pointer.handleDomEvent('pointermove', { clientX: 100, clientY: 100, pointerId: 7 })
        ).resolves.toBeUndefined();
        await expect(
            pointer.handleDomEvent('pointerup', { clientX: 100, clientY: 100, button: 0, pointerId: 7 })
        ).resolves.toBeUndefined();
        await pointer.handleDomEvent('pointerdown', { clientX: 100, clientY: 100, button: 0, pointerId: 7 });
        await pointer.handleDomEvent('pointerup', { clientX: 100, clientY: 100, button: 0, pointerId: 7 });

        expect(eventsA).toEqual([]);
        expect(eventsB).toEqual(['enter', 'move', 'click']);

        pointer.dispose();
    });

    it('window-level pointerup and pointercancel outside the canvas clear abandoned press state so later pointerup never fires spurious click', async () => {
        const win = createWindowStub();
        try {
            const backend = createMockPickerBackend();
            const t = trackRoot(createTestRoot({ pointer: null }));
            const pointer = new PointerManager(t.app, t.canvas as unknown as EventTarget, { backend });
            t.container.pointer = pointer;

            let entA: PcEntity | null = null;
            const log: string[] = [];

            await t.render(
                <Entity
                    name="A"
                    ref={(e) => {
                        entA = e;
                    }}
                    onPointerDown={() => log.push('down')}
                    onPointerUp={() => log.push('up')}
                    onClick={() => log.push('click')}
                    onPointerCancel={() => log.push('cancel')}
                />
            );

            backend.setNextHit({ entity: entA! });

            // 1. Press down on canvas, then release OUTSIDE canvas on window
            t.canvas.dispatchEvent({
                type: 'pointerdown',
                target: t.canvas,
                clientX: 20,
                clientY: 20,
                button: 0,
                pointerId: 3
            });
            await flushMicrotasks();
            expect(log).toEqual(['down']);
            expect(win.windowStub.listenerCount('pointerup')).toBe(1);

            win.windowStub.dispatchEvent({
                type: 'pointerup',
                target: {},
                clientX: 999,
                clientY: 999,
                button: 0,
                pointerId: 3
            });
            await flushMicrotasks();
            expect(win.windowStub.listenerCount('pointerup')).toBe(0);

            // A subsequent stray pointerup on canvas at original coords MUST NOT fire a spurious click
            log.length = 0;
            t.canvas.dispatchEvent({
                type: 'pointerup',
                target: t.canvas,
                clientX: 20,
                clientY: 20,
                button: 0,
                pointerId: 3
            });
            await flushMicrotasks();
            expect(log).toEqual(['up']);

            // 2. Press down on canvas, then pointercancel fires on window outside canvas
            log.length = 0;
            t.canvas.dispatchEvent({
                type: 'pointerdown',
                target: t.canvas,
                clientX: 20,
                clientY: 20,
                button: 0,
                pointerId: 4
            });
            await flushMicrotasks();
            win.windowStub.dispatchEvent({ type: 'pointercancel', target: {}, pointerId: 4 });
            await flushMicrotasks();
            expect(log).toEqual(['down', 'cancel']);

            // Subsequent pointerup on canvas must NOT fire spurious click
            log.length = 0;
            t.canvas.dispatchEvent({
                type: 'pointerup',
                target: t.canvas,
                clientX: 20,
                clientY: 20,
                button: 0,
                pointerId: 4
            });
            await flushMicrotasks();
            expect(log).toEqual(['up']);

            pointer.dispose();
            await t.unmount();
        } finally {
            win.restore();
        }
    });

    it('pointer.dispose() while an async pick Promise is in flight drops the late result and fires 0 handlers', async () => {
        const pickDeferred = createDeferred<PickHit | null>();
        const asyncBackend: PickingBackend = {
            pick: () => pickDeferred.promise
        };

        const t = trackRoot(createTestRoot({ pointer: null }));
        const pointer = new PointerManager(t.app, t.canvas as unknown as EventTarget, { backend: asyncBackend });
        t.container.pointer = pointer;

        let entA: PcEntity | null = null;
        const fired: string[] = [];

        await t.render(
            <Entity
                name="AsyncTarget"
                ref={(e) => {
                    entA = e;
                }}
                onPointerEnter={() => fired.push('enter')}
                onPointerMove={() => fired.push('move')}
                onPointerDown={() => fired.push('down')}
            />
        );

        // Start in-flight async hover pick and queue a pointerdown behind it
        const pMove = pointer.handleDomEvent('pointermove', { clientX: 40, clientY: 40, pointerId: 1 });
        const pDown = pointer.handleDomEvent('pointerdown', { clientX: 40, clientY: 40, button: 0, pointerId: 1 });

        // Dispose BEFORE pickDeferred settles
        pointer.dispose();

        // Late resolution of the in-flight pick must be dropped completely
        pickDeferred.resolve({ entity: entA! });
        await expect(Promise.all([pMove, pDown])).resolves.toBeDefined();
        await flushMicrotasks();

        expect(fired).toEqual([]);
    });
});

// ===========================================================================
// 4. PHYSICS TRANSACTION ADVERSARIAL TESTS (real sync-ammo!)
// ===========================================================================

describe('Phase 3 Adversarial (Node): PhysicsTransaction (real sync-ammo)', () => {
    it('removing parent <Entity> with <RigidBody> + child <Entity> with <Collision> + <Joint> in the SAME commit under <StrictMode> does not crash', async () => {
        await ensureAmmoLoaded();
        const t = trackRoot(createTestRoot({ strictMode: true }));
        configurePhysicsSystem(t.app, { gravity: [0, -9.81, 0] });

        function PhysicsRig({ mounted }: { mounted: boolean }) {
            const anchorRef = useRef<PcEntity | null>(null);
            const [anchor, setAnchor] = useState<PcEntity | null>(null);

            if (!mounted) {
                return null;
            }

            return (
                <>
                    <Entity
                        name="Anchor"
                        position={[0, 5, 0]}
                        ref={(e) => {
                            anchorRef.current = e;
                            if (e && !anchor) {
                                setAnchor(e);
                            }
                        }}
                    >
                        <RigidBody type="static" />
                        <Collision type="box" halfExtents={[0.5, 0.5, 0.5]} />
                    </Entity>
                    <Entity name="CompoundParent" position={[0, 3, 0]}>
                        <RigidBody type="dynamic" mass={1} />
                        <Collision type="compound" />
                        <Joint entityB={anchor ?? undefined} />
                        <Entity name="ChildCollider" position={[0, -0.5, 0]}>
                            <Collision type="box" halfExtents={[0.25, 0.25, 0.25]} />
                        </Entity>
                    </Entity>
                </>
            );
        }

        await t.render(<PhysicsRig mounted={true} />);
        const parent = t.app.root.findByName('CompoundParent') as PcEntity;
        const child = t.app.root.findByName('ChildCollider') as PcEntity;
        expect(parent.rigidbody?.body).toBeTruthy();
        expect(child.collision?.shape).toBeTruthy();

        // Step physics simulation with real Ammo
        t.stepFrame(1 / 60, false);

        // Unmount parent + child + anchor + joint in the SAME commit
        await expect(t.rerender(<PhysicsRig mounted={false} />)).resolves.toBeUndefined();

        // Stepping physics after simultaneous teardown must not crash Ammo WASM
        expect(() => t.stepFrame(1 / 60, false)).not.toThrow();
        expect(t.app.root.findByName('CompoundParent')).toBeNull();
        expect(t.app.root.findByName('Anchor')).toBeNull();
    });

    it('dynamically adding & removing <Collision> on an entity with an active <RigidBody> twice in a row re-creates the Ammo body cleanly each time', async () => {
        await ensureAmmoLoaded();
        const t = trackRoot(createTestRoot());
        configurePhysicsSystem(t.app, { gravity: [0, -9.81, 0] });

        function DynamicCollider({ shape }: { shape: 'box' | 'sphere' | null }) {
            return (
                <Entity name="Bouncer" position={[0, 10, 0]}>
                    <RigidBody type="dynamic" mass={1} />
                    {shape === 'box' && <Collision type="box" halfExtents={[0.5, 0.5, 0.5]} />}
                    {shape === 'sphere' && <Collision type="sphere" radius={0.5} />}
                </Entity>
            );
        }

        // Initial mount with box collider
        await t.render(<DynamicCollider shape="box" />);
        const ent = t.app.root.findByName('Bouncer') as PcEntity;
        expect(ent.rigidbody?.body).toBeTruthy();

        const y0 = ent.getPosition().y;
        t.stepFrame(1 / 30, false);
        t.stepFrame(1 / 30, false);
        const y1 = ent.getPosition().y;
        expect(y1).toBeLessThan(y0);

        // Cycle 1: remove <Collision>, keep <RigidBody>
        await t.rerender(<DynamicCollider shape={null} />);
        expect(ent.collision).toBeUndefined();
        expect(ent.rigidbody).toBeDefined();
        expect(() => t.stepFrame(1 / 30, false)).not.toThrow();
        const yWhileRemoved1 = ent.getPosition().y;
        t.stepFrame(1 / 30, false);
        expect(ent.getPosition().y).toBeCloseTo(yWhileRemoved1);

        // Cycle 1: re-add <Collision type="box" /> -> Ammo body MUST be recreated and actively simulating!
        await t.rerender(<DynamicCollider shape="box" />);
        expect(ent.collision?.shape).toBeTruthy();
        expect(ent.rigidbody?.body).toBeTruthy();
        const yBeforeStep1 = ent.getPosition().y;
        t.stepFrame(1 / 30, false);
        t.stepFrame(1 / 30, false);
        expect(ent.getPosition().y).toBeLessThan(yBeforeStep1);

        // Cycle 2: remove <Collision> a SECOND time
        await t.rerender(<DynamicCollider shape={null} />);
        expect(ent.collision).toBeUndefined();
        expect(() => t.stepFrame(1 / 30, false)).not.toThrow();

        // Cycle 2: re-add <Collision type="sphere" /> -> Ammo body MUST be recreated and actively simulating again!
        await t.rerender(<DynamicCollider shape="sphere" />);
        expect(ent.collision?.shape).toBeTruthy();
        expect(ent.rigidbody?.body).toBeTruthy();
        const yBeforeStep2 = ent.getPosition().y;
        t.stepFrame(1 / 30, false);
        t.stepFrame(1 / 30, false);
        expect(ent.getPosition().y).toBeLessThan(yBeforeStep2);
    });

    it('<Collision type="mesh"> auto-inherits entity.render.asset when <Render asset={...} /> mounts in the SAME commit (in either JSX order)', async () => {
        await ensureAmmoLoaded();
        const t = trackRoot(createTestRoot());
        configurePhysicsSystem(t.app, { gravity: [0, -9.81, 0] });

        const mesh = createBox(t.app.graphicsDevice);
        const renderHandler = new RenderHandler(t.app);
        const renderResource = renderHandler.open('floor-mesh', {}) as { meshes: Mesh[] };
        renderResource.meshes = [mesh];
        const renderAsset = new Asset('floor-mesh', 'render');
        renderAsset.resource = renderResource;
        renderAsset.loaded = true;
        t.app.assets.add(renderAsset);

        await t.render(
            <>
                <Entity name="RenderFirst">
                    <Render type="asset" asset={renderAsset} />
                    <Collision type="mesh" />
                </Entity>
                <Entity name="CollisionFirst">
                    <Collision type="mesh" />
                    <Render type="asset" asset={renderAsset} />
                </Entity>
            </>
        );

        const renderFirst = t.app.root.findByName('RenderFirst') as PcEntity;
        const collisionFirst = t.app.root.findByName('CollisionFirst') as PcEntity;

        expect(renderFirst.render?.asset).toBe(renderAsset.id);
        expect(renderFirst.collision?.renderAsset).toBe(renderAsset.id);

        expect(collisionFirst.render?.asset).toBe(renderAsset.id);
        expect(collisionFirst.collision?.renderAsset).toBe(renderAsset.id);
    });

    it('RigidBody + Collision inside <Activity mode="hidden"> -> "visible" stays frozen while hidden and simulates once visible', async () => {
        await ensureAmmoLoaded();
        const t = trackRoot(createTestRoot());
        configurePhysicsSystem(t.app, { gravity: [0, -9.81, 0] });

        function ActivityPhysics({ mode }: { mode: 'hidden' | 'visible' }) {
            return (
                <>
                    <Activity mode={mode}>
                        <Entity name="HiddenBodyEntity" position={[0, 10, 0]}>
                            <RigidBody type="dynamic" mass={1} />
                            <Collision type="box" halfExtents={[0.5, 0.5, 0.5]} />
                        </Entity>
                    </Activity>
                    <Entity name="DirectActivityComponents" position={[2, 10, 0]}>
                        <Activity mode={mode}>
                            <RigidBody type="dynamic" mass={1} />
                            <Collision type="box" halfExtents={[0.5, 0.5, 0.5]} />
                        </Activity>
                    </Entity>
                </>
            );
        }

        await t.render(<ActivityPhysics mode="hidden" />);
        const hiddenEnt = t.app.root.findByName('HiddenBodyEntity') as PcEntity;
        const directEnt = t.app.root.findByName('DirectActivityComponents') as PcEntity;

        // While hidden, neither entity should fall
        expect(hiddenEnt.enabled).toBe(false);
        expect(directEnt.rigidbody?.enabled).toBe(false);
        expect(directEnt.collision?.enabled).toBe(false);

        t.stepFrame(1 / 30, false);
        t.stepFrame(1 / 30, false);
        expect(hiddenEnt.getPosition().y).toBeCloseTo(10);
        expect(directEnt.getPosition().y).toBeCloseTo(10);

        // Reveal via Activity mode="visible" -> both MUST become active and fall under gravity!
        await t.rerender(<ActivityPhysics mode="visible" />);
        expect(hiddenEnt.enabled).toBe(true);
        expect(directEnt.rigidbody?.enabled).toBe(true);
        expect(directEnt.collision?.enabled).toBe(true);

        t.stepFrame(1 / 30, false);
        t.stepFrame(1 / 30, false);
        expect(hiddenEnt.getPosition().y).toBeLessThan(10);
        expect(directEnt.getPosition().y).toBeLessThan(10);

        // Hide again -> both MUST pause simulation!
        await t.rerender(<ActivityPhysics mode="hidden" />);
        const hiddenFrozenY = hiddenEnt.getPosition().y;
        const directFrozenY = directEnt.getPosition().y;
        t.stepFrame(1 / 30, false);
        t.stepFrame(1 / 30, false);
        expect(hiddenEnt.getPosition().y).toBeCloseTo(hiddenFrozenY);
        expect(directEnt.getPosition().y).toBeCloseTo(directFrozenY);
    });
});
