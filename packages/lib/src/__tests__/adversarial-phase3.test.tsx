import { act, render, screen, waitFor } from '@testing-library/react';
import { DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU, NullGraphicsDevice, Vec3 } from 'playcanvas';
import type { AppBase as PcAppBase, Entity as PcEntity, GraphicsDevice } from 'playcanvas';
import { Suspense, use } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    Camera,
    Collision,
    Entity,
    RigidBody,
    acquireCanvasApp,
    ensureAmmoLoaded,
    getContainerForApp,
    splatPreset,
    standard3dPreset
} from '../core.ts';
import { Application, Html } from '../index.ts';

// ---------------------------------------------------------------------------
// Helpers (real NullGraphicsDevice + real PlayCanvas, zero vi.mock('playcanvas'))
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

async function flushMicrotasks(turns = 8): Promise<void> {
    for (let i = 0; i < turns; i++) {
        await Promise.resolve();
    }
}

function configureCanvasDimensions(canvas: HTMLCanvasElement, width = 800, height = 600): void {
    canvas.width = width;
    canvas.height = height;
    Object.defineProperty(canvas, 'clientWidth', { value: width, configurable: true });
    Object.defineProperty(canvas, 'clientHeight', { value: height, configurable: true });
    canvas.getBoundingClientRect = () =>
        ({
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            right: width,
            bottom: height,
            width,
            height,
            toJSON: () => ({})
        }) as DOMRect;
}

function createNullDeviceFactory(width = 800, height = 600) {
    return async (canvas: HTMLCanvasElement): Promise<GraphicsDevice> => {
        configureCanvasDimensions(canvas, width, height);
        return new NullGraphicsDevice(canvas);
    };
}

interface MatchMediaController {
    readonly queries: string[];
    readonly activeListenerCount: () => number;
    readonly restore: () => void;
}

function installMatchMediaMock(): MatchMediaController {
    const original = window.matchMedia;
    const queries: string[] = [];
    const listenerSets: Set<EventListener>[] = [];

    const mockMatchMedia = vi.fn((query: string): MediaQueryList => {
        queries.push(query);
        const listeners = new Set<EventListener>();
        listenerSets.push(listeners);

        return {
            matches: true,
            media: query,
            onchange: null,
            addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
                if (type !== 'change') {
                    return;
                }
                const fn = typeof listener === 'function' ? listener : listener.handleEvent.bind(listener);
                listeners.add(fn);
            }),
            removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
                if (type !== 'change') {
                    return;
                }
                const fn = typeof listener === 'function' ? listener : listener.handleEvent.bind(listener);
                listeners.delete(fn);
            }),
            addListener: vi.fn(),
            removeListener: vi.fn(),
            dispatchEvent: vi.fn(() => true)
        } as unknown as MediaQueryList;
    });

    Object.defineProperty(window, 'matchMedia', {
        value: mockMatchMedia,
        configurable: true,
        writable: true
    });

    return {
        queries,
        activeListenerCount(): number {
            let total = 0;
            for (let i = 0; i < listenerSets.length; i++) {
                total += listenerSets[i].size;
            }
            return total;
        },
        restore(): void {
            Object.defineProperty(window, 'matchMedia', {
                value: original,
                configurable: true,
                writable: true
            });
        }
    };
}

afterEach(() => {
    vi.restoreAllMocks();
});

// ===========================================================================
// 1. CANVAS LIFECYCLE QUEUE ADVERSARIAL TESTS
// ===========================================================================

describe('Phase 3 Adversarial (jsdom): CanvasLifecycleQueue', () => {
    it('rapid 3-way config churn cfg1 -> cfg2 -> cfg3 where init1 is slow serializes with zero overlapping devices and leaks 0 devices on release', async () => {
        const canvas = document.createElement('canvas');
        configureCanvasDimensions(canvas);

        const init1Gate = createDeferred<void>();
        const events: string[] = [];
        let liveDevices = 0;
        let maxConcurrentDevices = 0;
        let device2Created = false;

        const makeTrackedDevice = (label: string): GraphicsDevice => {
            const dev = new NullGraphicsDevice(canvas);
            liveDevices++;
            maxConcurrentDevices = Math.max(maxConcurrentDevices, liveDevices);
            events.push(`create:${label}`);

            const origDestroy = dev.destroy.bind(dev);
            let destroyed = false;
            vi.spyOn(dev, 'destroy').mockImplementation(() => {
                if (!destroyed) {
                    destroyed = true;
                    liveDevices--;
                    events.push(`destroy:${label}`);
                }
                origDestroy();
            });
            return dev;
        };

        const lease1 = acquireCanvasApp(canvas, {
            presets: standard3dPreset,
            deviceTypes: [DEVICETYPE_WEBGPU],
            graphicsDeviceOptions: { antialias: true },
            createDevice: async () => {
                events.push('start:cfg1');
                await init1Gate.promise;
                return makeTrackedDevice('cfg1');
            }
        });

        // Churn to cfg2 while init1 is still in flight
        const lease2 = acquireCanvasApp(canvas, {
            presets: splatPreset,
            deviceTypes: [DEVICETYPE_WEBGL2],
            graphicsDeviceOptions: { antialias: false },
            createDevice: async () => {
                device2Created = true;
                events.push('start:cfg2');
                return makeTrackedDevice('cfg2');
            }
        });

        // Churn to cfg3 before init1 resolves
        const lease3 = acquireCanvasApp(canvas, {
            presets: standard3dPreset,
            deviceTypes: [DEVICETYPE_WEBGL2],
            graphicsDeviceOptions: { preserveDrawingBuffer: true },
            createDevice: async () => {
                events.push('start:cfg3');
                return makeTrackedDevice('cfg3');
            }
        });

        // Only cfg1 should have started while init1 is blocked
        expect(events).toEqual(['start:cfg1']);

        // Unblock init1
        init1Gate.resolve();
        const app3 = await lease3.ready;

        expect(app3).toBeDefined();
        expect(maxConcurrentDevices).toBeLessThanOrEqual(1);
        // cfg1 must be destroyed strictly BEFORE cfg3 starts/creates
        const destroy1Idx = events.indexOf('destroy:cfg1');
        const start3Idx = events.indexOf('start:cfg3');
        expect(destroy1Idx).toBeGreaterThan(-1);
        expect(start3Idx).toBeGreaterThan(destroy1Idx);
        // Superseded cfg2 should never even allocate a device
        expect(device2Created).toBe(false);
        expect(liveDevices).toBe(1);

        // Release all leases -> 0 leaked devices
        lease1.release();
        lease2.release();
        lease3.release();
        await flushMicrotasks(12);

        expect(liveDevices).toBe(0);
    });

    it('createDevice rejecting (async) and throwing (sync) during init1 does NOT permanently poison the queue for cfg2 retry', async () => {
        const canvas = document.createElement('canvas');
        configureCanvasDimensions(canvas);

        // 1. Async rejection on cfg1
        const lease1 = acquireCanvasApp(canvas, {
            presets: standard3dPreset,
            deviceTypes: [DEVICETYPE_WEBGPU],
            createDevice: async () => {
                await Promise.resolve();
                throw new Error('WebGPU adapter lost');
            }
        });

        await expect(lease1.ready).rejects.toThrow('WebGPU adapter lost');
        lease1.release();

        // 2. Synchronous throw on cfg1b
        const leaseSyncThrow = acquireCanvasApp(canvas, {
            presets: standard3dPreset,
            deviceTypes: [DEVICETYPE_WEBGPU],
            createDevice: () => {
                throw new Error('Sync createDevice failure');
            }
        });

        await expect(leaseSyncThrow.ready).rejects.toThrow('Sync createDevice failure');
        leaseSyncThrow.release();

        // 3. Subsequent retry with cfg2 MUST succeed cleanly
        const lease2 = acquireCanvasApp(canvas, {
            presets: standard3dPreset,
            deviceTypes: [DEVICETYPE_WEBGL2],
            createDevice: createNullDeviceFactory()
        });

        const app2 = await lease2.ready;
        expect(app2).toBeDefined();
        expect(app2.graphicsDevice).toBeInstanceOf(NullGraphicsDevice);

        lease2.release();
        await flushMicrotasks(10);
    });

    it('<Application> recovers cleanly when cfg1 createDevice fails (onError) and then props update to cfg2', async () => {
        const errors: unknown[] = [];
        let readyApp: PcAppBase | null = null;

        const failingFactory = async (): Promise<GraphicsDevice> => {
            throw new Error('Init1 boom');
        };
        const workingFactory = createNullDeviceFactory();

        const { rerender, unmount } = render(
            <Application
                presets={standard3dPreset}
                deviceTypes={[DEVICETYPE_WEBGPU]}
                createDevice={failingFactory}
                onError={(e) => errors.push(e)}
                onReady={(a) => {
                    readyApp = a;
                }}
            />
        );

        await waitFor(() => {
            expect(errors).toHaveLength(1);
        });
        expect(readyApp).toBeNull();

        rerender(
            <Application
                presets={standard3dPreset}
                deviceTypes={[DEVICETYPE_WEBGL2]}
                createDevice={workingFactory}
                onError={(e) => errors.push(e)}
                onReady={(a) => {
                    readyApp = a;
                }}
            />
        );

        await waitFor(() => {
            expect(readyApp).not.toBeNull();
        });

        unmount();
        await flushMicrotasks(10);
    });
});

// ===========================================================================
// 2. APPLICATION / BRIDGE / OVERLAYS ADVERSARIAL TESTS
// ===========================================================================

describe('Phase 3 Adversarial (jsdom): Application, Html Overlays, Frameloop, DPR & Suspense', () => {
    it('multiple <Html> components mounting, reordering, updating props, and unmounting leave 0 orphaned portals and cause 0 React re-renders during postrender', async () => {
        let app: PcAppBase | null = null;
        let labelRenderCount = 0;

        function Label({ text }: { text: string }) {
            labelRenderCount++;
            return <span data-testid={`label-${text}`}>{text}</span>;
        }

        function Scene({
            items,
            appTick
        }: {
            items: { id: string; text: string; cls: string; pos: [number, number, number] }[];
            appTick: number;
        }) {
            return (
                <Application
                    presets={standard3dPreset}
                    frameloop="manual"
                    createDevice={createNullDeviceFactory()}
                    className={`app-tick-${appTick}`}
                    onReady={(a) => {
                        app = a;
                    }}
                >
                    <Entity name="Cam" position={[0, 0, 5]}>
                        <Camera />
                    </Entity>
                    {items.map((item) => (
                        <Entity key={item.id} name={`ent-${item.id}`} position={item.pos}>
                            <Html className={item.cls} style={{ color: 'rgb(255, 0, 0)' }}>
                                <Label text={item.text} />
                            </Html>
                        </Entity>
                    ))}
                </Application>
            );
        }

        const initialItems = [
            { id: 'a', text: 'Alpha', cls: 'cls-a', pos: [-1, 0, 0] as [number, number, number] },
            { id: 'b', text: 'Beta', cls: 'cls-b', pos: [0, 0, 0] as [number, number, number] },
            { id: 'c', text: 'Gamma', cls: 'cls-c', pos: [1, 0, 0] as [number, number, number] }
        ];

        const { container, rerender, unmount } = render(<Scene items={initialItems} appTick={0} />);

        await waitFor(() => {
            expect(app).not.toBeNull();
            expect(screen.getByTestId('label-Alpha')).toBeTruthy();
            expect(screen.getByTestId('label-Beta')).toBeTruthy();
            expect(screen.getByTestId('label-Gamma')).toBeTruthy();
        });

        // Fire 20 postrender ticks -> MUST trigger 0 React re-renders
        const rendersBeforePostRender = labelRenderCount;
        act(() => {
            for (let i = 0; i < 20; i++) {
                app!.fire('postrender');
            }
        });
        expect(labelRenderCount).toBe(rendersBeforePostRender);

        // Reorder C, A, B + update props + re-render outer <Application>
        const reordered = [
            { id: 'c', text: 'Gamma-2', cls: 'cls-c2', pos: [2, 0, 0] as [number, number, number] },
            { id: 'a', text: 'Alpha-2', cls: 'cls-a2', pos: [-2, 0, 0] as [number, number, number] },
            { id: 'b', text: 'Beta-2', cls: 'cls-b2', pos: [0, 1, 0] as [number, number, number] }
        ];
        rerender(<Scene items={reordered} appTick={1} />);

        await waitFor(() => {
            expect(screen.getByTestId('label-Gamma-2').parentElement?.className).toBe('cls-c2');
            expect(screen.getByTestId('label-Alpha-2').parentElement?.className).toBe('cls-a2');
            expect(screen.getByTestId('label-Beta-2').parentElement?.className).toBe('cls-b2');
        });

        // Remove middle item (a), then remove all items -> 0 orphaned portal DOM nodes!
        rerender(<Scene items={[reordered[0], reordered[2]]} appTick={2} />);
        await waitFor(() => {
            expect(screen.queryByTestId('label-Alpha-2')).toBeNull();
            expect(screen.getByTestId('label-Gamma-2')).toBeTruthy();
        });

        rerender(<Scene items={[]} appTick={3} />);
        await waitFor(() => {
            expect(screen.queryByTestId('label-Gamma-2')).toBeNull();
            expect(screen.queryByTestId('label-Beta-2')).toBeNull();
        });

        // Verify the overlay layer div has 0 orphaned children
        const overlayLayer = container.querySelector('canvas')?.nextElementSibling;
        expect(overlayLayer).not.toBeNull();
        expect(overlayLayer!.childElementCount).toBe(0);

        unmount();
        await flushMicrotasks(10);
    });

    it('<Html> with behind-camera toggle, occlude, custom offset, className, and style toggles display:none <-> restored display cleanly', async () => {
        await ensureAmmoLoaded();
        let app: PcAppBase | null = null;
        let targetEntity: PcEntity | null = null;
        let blockerEntity: PcEntity | null = null;

        function Scene({
            offset,
            occlude,
            styleDisplay
        }: {
            offset?: [number, number, number];
            occlude: boolean;
            styleDisplay: string;
        }) {
            return (
                <Application
                    frameloop="manual"
                    physics={true}
                    createDevice={createNullDeviceFactory(800, 600)}
                    onReady={(a) => {
                        app = a;
                    }}
                >
                    <Entity name="Cam" position={[0, 0, 5]}>
                        <Camera fov={60} nearClip={0.1} farClip={100} />
                    </Entity>
                    <Entity
                        name="Blocker"
                        position={[0, 100, 0]}
                        ref={(e) => {
                            blockerEntity = e;
                        }}
                    >
                        <RigidBody type="static" />
                        <Collision type="box" halfExtents={[2, 2, 0.25]} />
                    </Entity>
                    <Entity
                        name="Marker"
                        position={[0, 0, -5]}
                        ref={(e) => {
                            targetEntity = e;
                        }}
                    >
                        <Html
                            offset={offset}
                            occlude={occlude}
                            className="marker-badge"
                            style={{ display: styleDisplay, color: 'rgb(10, 20, 30)' }}
                        >
                            <span data-testid="marker-inner">Tag</span>
                        </Html>
                    </Entity>
                </Application>
            );
        }

        const { rerender, unmount } = render(<Scene offset={[0, 0, 0]} occlude={true} styleDisplay="flex" />);

        await waitFor(() => {
            expect(app).not.toBeNull();
            expect(targetEntity).not.toBeNull();
            expect(blockerEntity).not.toBeNull();
            expect(screen.getByTestId('marker-inner')).toBeTruthy();
        });

        const wrapper = screen.getByTestId('marker-inner').parentElement as HTMLDivElement;
        expect(wrapper.className).toBe('marker-badge');
        expect(wrapper.style.color).toBe('rgb(10, 20, 30)');

        // Step once so camera projection matrices & physics world sync
        act(() => {
            app!.update(1 / 60);
            app!.fire('postrender');
        });

        expect(wrapper.style.display).toBe('flex');
        const transformNoOffset = wrapper.style.transform;
        expect(transformNoOffset).toContain('translate3d(');

        // Apply custom offset [0, 2, 0] -> projected transform MUST change
        rerender(<Scene offset={[0, 2, 0]} occlude={true} styleDisplay="flex" />);
        act(() => {
            app!.fire('postrender');
        });
        expect(wrapper.style.transform).not.toBe(transformNoOffset);
        expect(wrapper.style.display).toBe('flex');

        // Move target entity BEHIND camera (camera is at z=5 looking down -Z -> z=10 is behind)
        act(() => {
            targetEntity!.setPosition(0, 0, 10);
            app!.fire('postrender');
        });
        expect(wrapper.style.display).toBe('none');

        // Updating style prop while entity is STILL behind camera must NOT un-hide it!
        rerender(<Scene offset={[0, 2, 0]} occlude={true} styleDisplay="inline-flex" />);
        expect(wrapper.style.display).toBe('none');

        // Move target entity BACK in front of camera -> display restores to 'inline-flex'
        act(() => {
            targetEntity!.setPosition(0, 0, -5);
            app!.fire('postrender');
        });
        expect(wrapper.style.display).toBe('inline-flex');

        // Occlude test: place physics blocker directly between camera (0,0,5) and marker+offset (0,2,-5) -> midpoint (0,1,0)
        act(() => {
            blockerEntity!.rigidbody?.teleport(new Vec3(0, 1, 0));
            app!.fire('postrender');
        });
        expect(wrapper.style.display).toBe('none');

        // Move blocker away -> marker becomes visible again
        act(() => {
            blockerEntity!.rigidbody?.teleport(new Vec3(0, 100, 0));
            app!.fire('postrender');
        });
        expect(wrapper.style.display).toBe('inline-flex');

        unmount();
        await flushMicrotasks(10);
    });

    it('switching <Application frameloop="demand"> <-> "always" dynamically updates scheduler, autoRender, and preserves visibilitychange pause behavior', async () => {
        let app: PcAppBase | null = null;
        let nextRafId = 1;
        const rafCallbacks = new Map<number, FrameRequestCallback>();

        const origRaf = globalThis.requestAnimationFrame;
        const origCancelRaf = globalThis.cancelAnimationFrame;

        globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
            const id = nextRafId++;
            rafCallbacks.set(id, cb);
            return id;
        });
        globalThis.cancelAnimationFrame = vi.fn((id: number) => {
            rafCallbacks.delete(id);
        });

        try {
            const { rerender, unmount } = render(
                <Application
                    presets={standard3dPreset}
                    frameloop="demand"
                    createDevice={createNullDeviceFactory()}
                    onReady={(a) => {
                        app = a;
                    }}
                />
            );

            await waitFor(() => {
                expect(app).not.toBeNull();
            });

            const container = getContainerForApp(app!)!;
            expect(container.scheduler.mode).toBe('demand');
            expect(app!.autoRender).toBe(false);

            // Switch demand -> always
            rerender(
                <Application
                    presets={standard3dPreset}
                    frameloop="always"
                    createDevice={createNullDeviceFactory()}
                    onReady={(a) => {
                        app = a;
                    }}
                />
            );

            await waitFor(() => {
                expect(container.scheduler.mode).toBe('always');
                expect(app!.autoRender).toBe(true);
            });
            expect(rafCallbacks.size).toBeGreaterThan(0);

            // Tab becomes hidden while in 'always' mode -> scheduler MUST still pause rAF!
            Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
            document.dispatchEvent(new Event('visibilitychange'));
            expect(rafCallbacks.size).toBe(0);

            // Tab becomes visible again -> scheduler MUST resume rAF!
            Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
            document.dispatchEvent(new Event('visibilitychange'));
            expect(rafCallbacks.size).toBeGreaterThan(0);

            // Switch always -> demand
            rerender(
                <Application
                    presets={standard3dPreset}
                    frameloop="demand"
                    createDevice={createNullDeviceFactory()}
                    onReady={(a) => {
                        app = a;
                    }}
                />
            );

            await waitFor(() => {
                expect(container.scheduler.mode).toBe('demand');
                expect(app!.autoRender).toBe(false);
            });

            unmount();
            await flushMicrotasks(10);
        } finally {
            globalThis.requestAnimationFrame = origRaf;
            globalThis.cancelAnimationFrame = origCancelRaf;
            Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        }
    });

    it('switching <Application maxPixelRatio={1}> -> maxPixelRatio={3} with display DPR=2 updates graphicsDevice.maxPixelRatio cleanly without duplicate matchMedia listeners', async () => {
        const origDpr = window.devicePixelRatio;
        Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true, writable: true });
        const mm = installMatchMediaMock();

        let app: PcAppBase | null = null;
        try {
            const { rerender, unmount } = render(
                <Application
                    presets={standard3dPreset}
                    frameloop="manual"
                    maxPixelRatio={1}
                    createDevice={createNullDeviceFactory()}
                    onReady={(a) => {
                        app = a;
                    }}
                />
            );

            await waitFor(() => {
                expect(app).not.toBeNull();
            });

            expect(app!.graphicsDevice.maxPixelRatio).toBe(1);
            expect(mm.activeListenerCount()).toBe(1);
            const initialQueriesCount = mm.queries.length;

            // Dynamically switch maxPixelRatio 1 -> 3 while DPR is 2 => clamped to 2
            rerender(
                <Application
                    presets={standard3dPreset}
                    frameloop="manual"
                    maxPixelRatio={3}
                    createDevice={createNullDeviceFactory()}
                    onReady={(a) => {
                        app = a;
                    }}
                />
            );

            await waitFor(() => {
                expect(app!.graphicsDevice.maxPixelRatio).toBe(2);
            });

            // MUST NOT attach duplicate matchMedia listeners
            expect(mm.activeListenerCount()).toBe(1);
            expect(mm.queries.length).toBe(initialQueriesCount);

            unmount();
            await flushMicrotasks(10);
            expect(mm.activeListenerCount()).toBe(0);
        } finally {
            mm.restore();
            Object.defineProperty(window, 'devicePixelRatio', { value: origDpr, configurable: true, writable: true });
        }
    });

    it('<Application fallback={...} holdClockUntilReady={true}> holds timeScale=0 on BOTH initial suspend AND a second later lazy suspend, and restores timeScale=1 after each', async () => {
        let app: PcAppBase | null = null;
        const firstLoad = createDeferred<string>();
        const secondLoad = createDeferred<string>();
        const nestedLoad = createDeferred<string>();

        function SuspendingNode({ promise, name }: { promise: Promise<string>; name: string }) {
            use(promise);
            return <Entity name={name} />;
        }

        function Scene({ stage }: { stage: 'initial' | 'second' | 'nested' }) {
            return (
                <Application
                    presets={standard3dPreset}
                    frameloop="manual"
                    holdClockUntilReady={true}
                    fallback={<div data-testid="app-fallback">Loading scene...</div>}
                    createDevice={createNullDeviceFactory()}
                    onReady={(a) => {
                        app = a;
                    }}
                >
                    <SuspendingNode promise={firstLoad.promise} name="FirstLoaded" />
                    {stage === 'second' && <SuspendingNode promise={secondLoad.promise} name="SecondLoaded" />}
                    {stage === 'nested' && (
                        <Suspense fallback={null}>
                            <SuspendingNode promise={nestedLoad.promise} name="NestedLoaded" />
                        </Suspense>
                    )}
                </Application>
            );
        }

        const { rerender, unmount } = render(<Scene stage="initial" />);

        // 1. Initial suspense: fallback visible AND app.timeScale === 0
        await waitFor(() => {
            expect(app).not.toBeNull();
            expect(screen.getByTestId('app-fallback')).toBeTruthy();
        });
        expect(app!.timeScale).toBe(0);

        // Resolve initial suspense -> fallback disappears AND app.timeScale === 1
        await act(async () => {
            firstLoad.resolve('ok-1');
            await flushMicrotasks();
        });

        await waitFor(() => {
            expect(screen.queryByTestId('app-fallback')).toBeNull();
            expect(app!.timeScale).toBe(1);
        });
        expect(app!.root.findByName('FirstLoaded')).not.toBeNull();

        // 2. Second lazy suspense hitting <Application>'s boundary -> fallback reappears AND app.timeScale === 0
        await act(async () => {
            rerender(<Scene stage="second" />);
            await flushMicrotasks();
        });
        await waitFor(() => {
            expect(screen.getByTestId('app-fallback')).toBeTruthy();
            expect(app!.timeScale).toBe(0);
        });

        // Resolve second suspense -> fallback disappears AND app.timeScale === 1
        await act(async () => {
            secondLoad.resolve('ok-2');
            await flushMicrotasks();
        });
        await waitFor(() => {
            expect(screen.queryByTestId('app-fallback')).toBeNull();
            expect(app!.timeScale).toBe(1);
        });
        expect(app!.root.findByName('SecondLoaded')).not.toBeNull();

        // 3. Nested <Suspense> boundary suspending later must NOT trigger outer fallback or freeze app.timeScale
        await act(async () => {
            rerender(<Scene stage="nested" />);
            await flushMicrotasks();
        });
        expect(screen.queryByTestId('app-fallback')).toBeNull();
        expect(app!.timeScale).toBe(1);

        await act(async () => {
            nestedLoad.resolve('ok-3');
            await flushMicrotasks();
        });
        await waitFor(() => {
            expect(app!.root.findByName('NestedLoaded')).not.toBeNull();
        });

        unmount();
        await flushMicrotasks(10);
    });
});
