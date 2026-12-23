import type { Asset } from 'playcanvas';
import { Activity, Component, Suspense, memo, useEffect } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getAssetCache } from '../assets/cache.ts';
import { preloadAsset, useAsset, useAssetStatus, useAssets, useSplat } from '../index.ts';
import { resetWarningsForTests } from '../props/env.ts';
import { act, createTestRoot } from '../testing.ts';
import type { TestRoot } from '../testing.ts';

class Boundary extends Component<{ onError: (error: unknown) => void; children: ReactNode }, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    componentDidCatch(error: unknown) {
        this.props.onError(error);
    }
    render() {
        return this.state.failed ? null : this.props.children;
    }
}

/** Takes over loading: each load waits until the test finishes it. */
function controlLoads(t: TestRoot) {
    const loads: Asset[] = [];
    vi.spyOn(t.app.assets, 'load').mockImplementation((asset: Asset) => {
        if (asset.loading || asset.loaded) return;
        asset.loading = true;
        loads.push(asset);
    });
    const url = (asset: Asset) => asset.file?.url as string;
    const pending = (path: string) => loads.find((a) => url(a) === path && a.loading)!;
    return {
        urls: () => loads.map(url),
        progress: (path: string, ratio: number) => pending(path).fire('progress', ratio),
        finish(path: string) {
            const asset = pending(path);
            asset.loading = false;
            asset.loaded = true;
            asset.resource = { path };
            asset.fire('load', asset);
        },
        // The engine marks a failed asset as loaded, without a resource, and passes a string
        fail(path: string, message = '404') {
            const asset = pending(path);
            asset.loading = false;
            asset.loaded = true;
            asset.fire('error', message, asset);
        }
    };
}

const seconds = (n: number) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(n * 1000);
    });

describe.each([{ strictMode: false }, { strictMode: true }])(
    'asset cache (strictMode: $strictMode)',
    ({ strictMode }) => {
        let t: TestRoot;
        let net: ReturnType<typeof controlLoads>;
        let caught: unknown[];
        let mounted: string[];

        function Use({ path }: { path: string }) {
            const asset = useAsset(path, 'json');
            useEffect(() => {
                mounted.push(path);
                return () => {
                    mounted.splice(mounted.indexOf(path), 1);
                };
            }, [path, asset]);
            return null;
        }
        const scene = (children: ReactNode, attempt = 0) => (
            <Boundary key={attempt} onError={(e) => caught.push(e)}>
                <Suspense fallback={null}>{children}</Suspense>
            </Boundary>
        );

        beforeEach(() => {
            vi.useFakeTimers();
            resetWarningsForTests();
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            t = createTestRoot({ strictMode, onCaughtError: () => undefined });
            net = controlLoads(t);
            caught = [];
            mounted = [];
        });

        afterEach(async () => {
            await t.unmount();
            vi.useRealTimers();
            vi.restoreAllMocks();
        });

        it('shows a missing file to the error boundary instead of loading it again', async () => {
            await t.render(scene(<Use path="/missing.json" />));
            // A browser runs timers that are due before React renders the failure
            net.fail('/missing.json');
            vi.advanceTimersByTime(300);
            await seconds(0);

            expect(net.urls()).toEqual(['/missing.json']);
            expect(caught).toHaveLength(1);
            expect(caught[0]).toBeInstanceOf(Error);
            expect((caught[0] as Error).message).toContain('404');
        });

        it('loads a failed asset again when the boundary is reset', async () => {
            await t.render(scene(<Use path="/flaky.json" />));
            await act(async () => net.fail('/flaky.json'));
            await seconds(2);
            await t.render(scene(<Use path="/flaky.json" />, 1));
            await act(async () => net.finish('/flaky.json'));

            expect(net.urls()).toHaveLength(2);
            expect(mounted).toEqual(['/flaky.json']);
        });

        it('can retry while something else shows the status of the failed asset', async () => {
            const statuses: string[] = [];
            function Status() {
                const { status } = useAssetStatus('/flaky.json', 'json');
                useEffect(() => {
                    statuses.push(status);
                }, [status]);
                return null;
            }
            const view = (attempt: number) => (
                <>
                    <Status />
                    {scene(<Use path="/flaky.json" />, attempt)}
                </>
            );
            await t.render(view(0));
            await act(async () => net.fail('/flaky.json'));
            expect(statuses.at(-1)).toBe('error');

            // A status alone must not cause another request
            await seconds(2);
            await t.render(<Status />);
            await seconds(2);
            expect(net.urls()).toHaveLength(1);

            await t.render(view(1));
            expect(statuses.at(-1)).toBe('loading');
            await act(async () => net.finish('/flaky.json'));
            expect(statuses.at(-1)).toBe('loaded');
            expect(mounted).toEqual(['/flaky.json']);
        });

        it('does not remember a failed preload', async () => {
            const preload = preloadAsset(t.app, '/early.json', 'json').catch((e: Error) => e.message);
            net.fail('/early.json', 'offline');
            expect(await preload).toContain('offline');

            await t.render(scene(<Use path="/early.json" />));
            await act(async () => net.finish('/early.json'));
            expect(caught).toEqual([]);
            expect(mounted).toEqual(['/early.json']);
        });

        it('waits for an asset that is slow to decode after its last download event', async () => {
            await t.render(scene(<Use path="/big.json" />));
            await act(async () => net.progress('/big.json', 1));
            await seconds(120);
            await act(async () => net.finish('/big.json'));
            expect(net.urls()).toEqual(['/big.json']);
            expect(mounted).toEqual(['/big.json']);
        });

        it.each([8, 100])(
            'mounts with two assets that take %is each, without loading them over and over',
            async (duration) => {
                function Pair() {
                    useAsset('/a.json', 'json');
                    useAsset('/b.json', 'json');
                    useEffect(() => {
                        mounted.push('pair');
                    }, []);
                    return null;
                }
                await t.render(scene(<Pair />));
                for (let i = 0; i < 8 && !mounted.length; i++) {
                    const waiting = net.urls().at(-1)!;
                    await seconds(duration);
                    await act(async () => net.finish(waiting));
                }
                expect(mounted).toContain('pair');
                // Past a minute, each may be unloaded while the other loads, but only once
                expect(net.urls().length).toBeLessThanOrEqual(duration > 60 ? 4 : 2);
            }
        );

        it('reports a handler that throws instead of waiting forever', async () => {
            vi.mocked(t.app.assets.load).mockImplementation(() => {
                throw new Error('unknown extension');
            });
            await t.render(scene(<Use path="/font.json" />));
            await seconds(1);
            expect((caught[0] as Error).message).toBe('unknown extension');
        });

        it('loads a file once, whatever options or callbacks it is asked for with', async () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const seen: Asset[] = [];
            function Splat() {
                seen.push(useSplat({ url: '/scene.sog', mapUrl: (u: string) => `/cdn/${u}` }));
                return null;
            }
            function Pair() {
                const [a, b] = useAssets([
                    { src: '/t.png', type: 'texture' },
                    { src: '/t.png', type: 'texture', options: { data: { srgb: true } } }
                ]);
                expect(a).toBe(b);
                return null;
            }
            await t.render(
                scene(
                    <>
                        <Splat />
                        <Pair />
                    </>
                )
            );
            await act(async () => net.finish('/scene.sog'));
            await act(async () => net.finish('/t.png'));
            expect(seen.length).toBeGreaterThan(0);
            expect(net.urls().sort()).toEqual(['/scene.sog', '/t.png']);
            expect(warn.mock.calls.flat().join()).toContain('/t.png');
            expect(caught).toEqual([]);
        });

        it('unloads an asset a while after the last component using it unmounts', async () => {
            await t.render(scene(<Use path="/a.json" />));
            await act(async () => net.finish('/a.json'));
            const asset = t.app.assets.list().find((a) => a.file?.url === '/a.json')!;
            const unload = vi.spyOn(asset, 'unload').mockImplementation(() => {
                expect(t.app.assets.get(asset.id)).toBe(asset);
            });

            await t.render(null);
            await seconds(4);
            await t.render(scene(<Use path="/a.json" />));
            await seconds(10);
            expect(unload).not.toHaveBeenCalled();
            expect(net.urls()).toHaveLength(1);

            await t.render(null);
            await seconds(6);
            expect(unload).toHaveBeenCalledTimes(1);
            expect(t.app.assets.get(asset.id)).toBeUndefined();
        });

        it.each([false, true])(
            'keeps a load that another component still waits for (progress: %s)',
            async (progress) => {
                const view = (first: boolean) => (
                    <>
                        {first && scene(<Use path="/shared.json" />)}
                        {scene(<Use path="/shared.json" />, 1)}
                    </>
                );
                await t.render(view(true));
                await t.render(view(false));
                await act(async () => {
                    if (progress) net.progress('/shared.json', 0.25);
                });
                await seconds(120);
                await act(async () => net.finish('/shared.json'));
                expect(mounted).toEqual(['/shared.json']);
                expect(net.urls()).toHaveLength(1);

                await t.render(null);
                await seconds(6);
                expect(t.app.assets.list().map((a) => a.file?.url)).not.toContain('/shared.json');
            }
        );

        it('does not unload a lazy asset that something else is loading', async () => {
            const cache = getAssetCache(t.app);
            const entry = cache.acquire('/lazy.json', 'json', { lazy: true });
            cache.retain(entry);
            cache.release(entry);
            t.app.assets.load(entry.asset);
            net.progress('/lazy.json', 0.25);
            expect(entry.getStatus()).toMatchObject({ status: 'loading', progress: 0.25 });

            await seconds(30);
            expect(cache.retain(entry)).toBe(true);
            await act(async () => net.finish('/lazy.json'));
            expect(entry.getStatus().status).toBe('loaded');
            cache.release(entry);
            await seconds(6);
            expect(cache.retain(entry)).toBe(false);
        });

        it('keeps a preloaded asset after its last component unmounts', async () => {
            void preloadAsset(t.app, '/pinned.json', 'json');
            net.finish('/pinned.json');
            await t.render(scene(<Use path="/pinned.json" />));
            expect(mounted).toEqual(['/pinned.json']);
            await t.render(null);
            await seconds(300);
            await t.render(scene(<Use path="/pinned.json" />));
            expect(net.urls()).toHaveLength(1);
        });

        it('frees an asset whose component gave up waiting for it', async () => {
            await t.render(scene(<Use path="/skipped.json" />));
            await t.render(null);
            await act(async () => net.finish('/skipped.json'));
            await seconds(120);
            expect(t.app.assets.list().map((a) => a.file?.url)).not.toContain('/skipped.json');
        });

        it('keeps an asset loaded while its component waits for another one', async () => {
            function Pair({ second }: { second: string }) {
                const a = useAsset('/a.json', 'json');
                useAsset(second, 'json');
                expect(a.resource).toBeTruthy();
                return null;
            }
            await t.render(scene(<Pair second="/b.json" />));
            await act(async () => net.finish('/a.json'));
            await act(async () => net.finish('/b.json'));
            await t.render(scene(<Pair second="/c.json" />));
            await seconds(30);
            await act(async () => net.finish('/c.json'));
            expect(net.urls()).toEqual(['/a.json', '/b.json', '/c.json']);
            expect(caught).toEqual([]);
        });

        it('loads an asset again when a scene that was hidden for long is shown', async () => {
            const resources: unknown[] = [];
            const Hidden = memo(function Hidden() {
                const asset = useAsset('/a.json', 'json');
                useEffect(() => {
                    resources.push(asset.resource);
                }, [asset]);
                return null;
            });
            const view = (mode: 'visible' | 'hidden') => (
                <Activity mode={mode}>
                    <Suspense fallback={null}>
                        <Hidden />
                    </Suspense>
                </Activity>
            );
            await t.render(view('visible'));
            await act(async () => net.finish('/a.json'));
            await t.render(view('hidden'));
            await seconds(30);
            await t.render(view('visible'));
            await act(async () => net.finish('/a.json'));
            expect(net.urls()).toHaveLength(2);
            expect(resources.at(-1)).toBeTruthy();
            expect(getAssetCache(t.app).getProgress()).toBe(1);
        });
    }
);
