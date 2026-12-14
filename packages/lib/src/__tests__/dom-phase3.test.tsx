import { act, render, screen, waitFor } from '@testing-library/react';
import {
    AppBase as PcAppBase,
    DEVICETYPE_WEBGL2,
    DEVICETYPE_WEBGPU,
    NullGraphicsDevice,
    RESOLUTION_AUTO,
    Vec3
} from 'playcanvas';
import type { Entity as PcEntity, GraphicsDevice } from 'playcanvas';
import {
    Activity,
    Fragment,
    StrictMode,
    createContext,
    createRef,
    use,
    useContext,
    useEffect,
    useRef,
    useState
} from 'react';
import type { ReactNode, Ref } from 'react';
import * as ReactDOMClient from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-dom/client', { spy: true });

import {
    AppBase,
    BridgeHost,
    Camera,
    Entity,
    acquireCanvasApp,
    attachMaxPixelRatio,
    buildAppOptions,
    createRoot,
    getContainerForApp,
    splatPreset,
    standard3dPreset,
    useApp,
    useBridge
} from '../core.ts';
import { Application, ApplicationWithoutCanvas, DomPortal, Html } from '../index.ts';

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

function configureCanvasDimensions(canvas: HTMLCanvasElement, width = 800, height = 600): void {
    canvas.width = width;
    canvas.height = height;
    Object.defineProperty(canvas, 'clientWidth', {
        value: width,
        configurable: true
    });
    Object.defineProperty(canvas, 'clientHeight', {
        value: height,
        configurable: true
    });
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

interface MockMediaQueryEntry {
    query: string;
    listeners: Set<EventListener>;
    onceListeners: Set<EventListener>;
    mql: MediaQueryList;
}

interface MatchMediaController {
    queries: string[];
    entries: MockMediaQueryEntry[];
    activeListenerCount: () => number;
    fireAll: () => void;
    restore: () => void;
}

function installMatchMediaMock(): MatchMediaController {
    const original = window.matchMedia;
    const queries: string[] = [];
    const entries: MockMediaQueryEntry[] = [];

    const mockMatchMedia = vi.fn((query: string): MediaQueryList => {
        queries.push(query);
        const listeners = new Set<EventListener>();
        const onceListeners = new Set<EventListener>();

        const mql = {
            matches: true,
            media: query,
            onchange: null,
            addEventListener: vi.fn(
                (
                    type: string,
                    listener: EventListenerOrEventListenerObject,
                    options?: boolean | AddEventListenerOptions
                ) => {
                    if (type !== 'change') {
                        return;
                    }
                    const fn = typeof listener === 'function' ? listener : listener.handleEvent.bind(listener);
                    listeners.add(fn);
                    if (typeof options === 'object' && options?.once) {
                        onceListeners.add(fn);
                    }
                }
            ),
            removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
                if (type !== 'change') {
                    return;
                }
                const fn = typeof listener === 'function' ? listener : listener.handleEvent.bind(listener);
                listeners.delete(fn);
                onceListeners.delete(fn);
            }),
            addListener: vi.fn(),
            removeListener: vi.fn(),
            dispatchEvent: vi.fn(() => true)
        } as unknown as MediaQueryList;

        entries.push({ query, listeners, onceListeners, mql });
        return mql;
    });

    Object.defineProperty(window, 'matchMedia', {
        value: mockMatchMedia,
        configurable: true,
        writable: true
    });

    return {
        queries,
        entries,
        activeListenerCount(): number {
            let count = 0;
            for (let i = 0; i < entries.length; i++) {
                count += entries[i].listeners.size;
            }
            return count;
        },
        fireAll(): void {
            const snapshot = entries.map((entry) => ({
                entry,
                callbacks: Array.from(entry.listeners)
            }));
            for (let i = 0; i < snapshot.length; i++) {
                const { entry, callbacks } = snapshot[i];
                for (let j = 0; j < callbacks.length; j++) {
                    const cb = callbacks[j];
                    if (entry.onceListeners.has(cb)) {
                        entry.listeners.delete(cb);
                        entry.onceListeners.delete(cb);
                    }
                    cb(new Event('change'));
                }
            }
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

const originalDprDescriptor = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');

function setWindowDevicePixelRatio(dpr: number): void {
    Object.defineProperty(window, 'devicePixelRatio', {
        value: dpr,
        configurable: true,
        writable: true
    });
}

function restoreWindowDevicePixelRatio(): void {
    if (originalDprDescriptor) {
        Object.defineProperty(window, 'devicePixelRatio', originalDprDescriptor);
    } else {
        Object.defineProperty(window, 'devicePixelRatio', {
            value: 1,
            configurable: true,
            writable: true
        });
    }
}

afterEach(() => {
    restoreWindowDevicePixelRatio();
    vi.restoreAllMocks();
});

// ============================================================================
// 1. CanvasLifecycleQueue (acquireCanvasApp)
// ============================================================================

describe('Phase 3 DOM — 1. CanvasLifecycleQueue (acquireCanvasApp)', () => {
    it('hands off a single in-flight async device init across StrictMode double-mount with zero destroy() calls', async () => {
        const canvas = document.createElement('canvas');
        configureCanvasDimensions(canvas);
        const deferred = createDeferred<GraphicsDevice>();
        const createDevice = vi.fn(() => deferred.promise);
        const destroySpy = vi.spyOn(PcAppBase.prototype, 'destroy');

        const baseConfig = {
            presets: standard3dPreset,
            deviceTypes: [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2],
            input: false as const,
            createDevice
        };

        // StrictMode mount #1 -> synchronous cleanup -> synchronous remount #2
        const lease1 = acquireCanvasApp(canvas, baseConfig);
        lease1.release();
        const lease2 = acquireCanvasApp(canvas, baseConfig);

        // Exact same in-flight promise adopted
        expect(lease2.ready).toBe(lease1.ready);
        expect(createDevice).toHaveBeenCalledTimes(1);

        // Allow microtask queue to drain; pending teardown must have been cancelled
        await flushMicrotasks();
        expect(destroySpy).toHaveBeenCalledTimes(0);

        deferred.resolve(new NullGraphicsDevice(canvas));
        const app = await lease2.ready;
        await flushMicrotasks();

        expect(app).toBeInstanceOf(PcAppBase);
        expect(createDevice).toHaveBeenCalledTimes(1);
        expect(destroySpy).toHaveBeenCalledTimes(0);

        // Real unmount destroys cleanly
        lease2.release();
        await flushMicrotasks();
        expect(destroySpy).toHaveBeenCalledTimes(1);
    });

    it('hands off a single device init under real React <StrictMode><Application /></StrictMode>', async () => {
        const deferred = createDeferred<GraphicsDevice>();
        let capturedCanvas: HTMLCanvasElement | null = null;
        const createDevice = vi.fn((canvas: HTMLCanvasElement) => {
            capturedCanvas = canvas;
            configureCanvasDimensions(canvas);
            return deferred.promise;
        });
        const destroySpy = vi.spyOn(PcAppBase.prototype, 'destroy');
        const onReady = vi.fn();

        const view = render(
            <StrictMode>
                <Application
                    presets={standard3dPreset}
                    frameloop="manual"
                    input={false}
                    createDevice={createDevice}
                    onReady={onReady}
                >
                    <Entity name="strict-entity" />
                </Application>
            </StrictMode>
        );

        expect(createDevice).toHaveBeenCalledTimes(1);
        expect(destroySpy).toHaveBeenCalledTimes(0);
        expect(capturedCanvas).not.toBeNull();

        await act(async () => {
            deferred.resolve(new NullGraphicsDevice(capturedCanvas!));
            await flushMicrotasks();
        });

        await waitFor(() => {
            expect(onReady).toHaveBeenCalledTimes(1);
        });

        const app = onReady.mock.calls[0][0] as PcAppBase;
        expect(app.root.findByName('strict-entity')).not.toBeNull();
        expect(createDevice).toHaveBeenCalledTimes(1);
        expect(destroySpy).toHaveBeenCalledTimes(0);

        await act(async () => {
            view.unmount();
            await flushMicrotasks();
        });

        expect(destroySpy).toHaveBeenCalledTimes(1);
    });

    it('real unmount awaits in-flight init, invokes beforeAppDestroy synchronously BEFORE app.destroy(), and destroys cleanly', async () => {
        const canvas = document.createElement('canvas');
        configureCanvasDimensions(canvas);
        const deferred = createDeferred<GraphicsDevice>();
        const events: string[] = [];

        const originalDestroy = PcAppBase.prototype.destroy;
        vi.spyOn(PcAppBase.prototype, 'destroy').mockImplementation(function (this: PcAppBase) {
            events.push('app.destroy');
            return originalDestroy.call(this);
        });

        let deviceAliveInBeforeDestroy = false;
        const lease = acquireCanvasApp(canvas, {
            presets: standard3dPreset,
            input: false,
            createDevice: () => deferred.promise,
            beforeAppDestroy: (app) => {
                deviceAliveInBeforeDestroy = Boolean(app.graphicsDevice);
                events.push('beforeAppDestroy');
            }
        });

        deferred.resolve(new NullGraphicsDevice(canvas));
        await lease.ready;
        expect(events).toEqual([]);

        lease.release();
        await flushMicrotasks();

        expect(deviceAliveInBeforeDestroy).toBe(true);
        expect(events).toEqual(['beforeAppDestroy', 'app.destroy']);
    });

    it('serializes init1 -> destroy1 -> init2 strictly sequentially on config changes even with adversarial out-of-order promise resolution', async () => {
        const canvas = document.createElement('canvas');
        configureCanvasDimensions(canvas);

        const d1 = createDeferred<GraphicsDevice>();
        const d2 = createDeferred<GraphicsDevice>();
        const events: string[] = [];

        const originalDestroy = PcAppBase.prototype.destroy;
        let destroyCount = 0;
        vi.spyOn(PcAppBase.prototype, 'destroy').mockImplementation(function (this: PcAppBase) {
            destroyCount++;
            events.push(`destroy${destroyCount}`);
            return originalDestroy.call(this);
        });

        const createDevice1 = vi.fn(() => {
            events.push('init1-start');
            return d1.promise;
        });

        const createDevice2 = vi.fn(() => {
            events.push('init2-start');
            return d2.promise;
        });

        // Start init1 with config1
        const lease1 = acquireCanvasApp(canvas, {
            presets: standard3dPreset,
            deviceTypes: [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2],
            graphicsDeviceOptions: { antialias: true },
            input: false,
            createDevice: createDevice1,
            beforeAppDestroy: () => {
                events.push('beforeAppDestroy1');
            }
        });

        expect(createDevice1).toHaveBeenCalledTimes(1);
        expect(events).toEqual(['init1-start']);

        // Adversarial: pre-resolve d2 BEFORE d1 even resolves!
        d2.resolve(new NullGraphicsDevice(canvas));

        // Trigger config change while init1 is still pending
        const lease2 = acquireCanvasApp(canvas, {
            presets: standard3dPreset,
            deviceTypes: [DEVICETYPE_WEBGL2],
            graphicsDeviceOptions: { antialias: false },
            input: false,
            createDevice: createDevice2,
            beforeAppDestroy: () => {
                events.push('beforeAppDestroy2');
            }
        });

        // Flush microtasks thoroughly: init2 MUST NOT start while init1 is still pending
        await flushMicrotasks(10);
        expect(createDevice2).toHaveBeenCalledTimes(0);
        expect(events).toEqual(['init1-start']);

        // Now resolve init1 -> destroy1 must complete BEFORE init2 starts
        events.push('init1-resolve');
        d1.resolve(new NullGraphicsDevice(canvas));

        const app2 = await lease2.ready;
        await lease1.ready;
        await flushMicrotasks();

        expect(createDevice2).toHaveBeenCalledTimes(1);
        expect(app2).toBeInstanceOf(PcAppBase);
        expect(events).toEqual(['init1-start', 'init1-resolve', 'beforeAppDestroy1', 'destroy1', 'init2-start']);

        // Also test graphicsDeviceOptions-only change serializes destroy2 -> init3
        const d3 = createDeferred<GraphicsDevice>();
        const createDevice3 = vi.fn(() => {
            events.push('init3-start');
            return d3.promise;
        });

        const lease3 = acquireCanvasApp(canvas, {
            presets: standard3dPreset,
            deviceTypes: [DEVICETYPE_WEBGL2],
            graphicsDeviceOptions: { antialias: true, powerPreference: 'high-performance' },
            input: false,
            createDevice: createDevice3
        });

        await flushMicrotasks();
        expect(events).toEqual([
            'init1-start',
            'init1-resolve',
            'beforeAppDestroy1',
            'destroy1',
            'init2-start',
            'beforeAppDestroy2',
            'destroy2',
            'init3-start'
        ]);

        d3.resolve(new NullGraphicsDevice(canvas));
        await lease3.ready;

        lease1.release();
        lease2.release();
        lease3.release();
        await flushMicrotasks();
        expect(destroyCount).toBe(3);
    });

    it('abort/unmount while init1 is still pending destroys the late-resolving app without leaking', async () => {
        const canvas = document.createElement('canvas');
        configureCanvasDimensions(canvas);
        const deferred = createDeferred<GraphicsDevice>();
        const events: string[] = [];

        const originalDestroy = PcAppBase.prototype.destroy;
        vi.spyOn(PcAppBase.prototype, 'destroy').mockImplementation(function (this: PcAppBase) {
            events.push('app.destroy');
            return originalDestroy.call(this);
        });

        const onAppCreated = vi.fn(() => {
            events.push('onAppCreated');
        });
        const beforeAppDestroy = vi.fn(() => {
            events.push('beforeAppDestroy');
        });

        const lease = acquireCanvasApp(canvas, {
            presets: standard3dPreset,
            input: false,
            createDevice: () => deferred.promise,
            onAppCreated,
            beforeAppDestroy
        });

        // Unmount / release BEFORE device init resolves
        lease.release();
        await flushMicrotasks();

        // Still pending, nothing destroyed yet
        expect(events).toEqual([]);

        // Now resolve device late
        deferred.resolve(new NullGraphicsDevice(canvas));
        await lease.ready;
        await flushMicrotasks();

        // onAppCreated skipped because entry was already disposed, and late app was cleanly destroyed
        expect(onAppCreated).not.toHaveBeenCalled();
        expect(beforeAppDestroy).toHaveBeenCalledTimes(1);
        expect(events).toEqual(['beforeAppDestroy', 'app.destroy']);

        // Subsequent acquisition on same canvas works cleanly
        const leaseNext = acquireCanvasApp(canvas, {
            presets: standard3dPreset,
            input: false,
            createDevice: createNullDeviceFactory()
        });
        const nextApp = await leaseNext.ready;
        expect(nextApp).toBeInstanceOf(PcAppBase);
        leaseNext.release();
        await flushMicrotasks();
    });
});

// ============================================================================
// 2. maxPixelRatio (attachMaxPixelRatio)
// ============================================================================

describe('Phase 3 DOM — 2. maxPixelRatio (attachMaxPixelRatio)', () => {
    function createStandaloneApp(width = 800, height = 600): PcAppBase {
        const canvas = document.createElement('canvas');
        configureCanvasDimensions(canvas, width, height);
        const device = new NullGraphicsDevice(canvas);
        const options = buildAppOptions(standard3dPreset, { graphicsDevice: device }, null);
        const app = new PcAppBase(canvas);
        app.init(options);
        app.setCanvasResolution(RESOLUTION_AUTO);
        return app;
    }

    it('applies initial Math.min(window.devicePixelRatio, maxPixelRatio) and uncapped display DPR when omitted', () => {
        const media = installMatchMediaMock();
        const appCapped = createStandaloneApp();
        const appUncapped = createStandaloneApp();
        const appBelowCap = createStandaloneApp();

        try {
            setWindowDevicePixelRatio(3);
            const h1 = attachMaxPixelRatio(appCapped, 2);
            expect(appCapped.graphicsDevice.maxPixelRatio).toBe(2);

            const h2 = attachMaxPixelRatio(appUncapped);
            expect(appUncapped.graphicsDevice.maxPixelRatio).toBe(3);

            setWindowDevicePixelRatio(1.5);
            const h3 = attachMaxPixelRatio(appBelowCap, 2);
            expect(appBelowCap.graphicsDevice.maxPixelRatio).toBe(1.5);

            // Dynamic update via handle.update()
            h1.update(1);
            expect(appCapped.graphicsDevice.maxPixelRatio).toBe(1);

            h1.dispose();
            h2.dispose();
            h3.dispose();
        } finally {
            media.restore();
            appCapped.destroy();
            appUncapped.destroy();
            appBelowCap.destroy();
        }
    });

    it('tracks window.matchMedia("(resolution: ...dppx)") change events, updates graphicsDevice.maxPixelRatio, and triggers invalidate()', () => {
        const media = installMatchMediaMock();
        const app = createStandaloneApp(800, 600);
        const root = createRoot(app, { frameloop: 'demand' });
        const invalidateSpy = vi.spyOn(root.container.scheduler, 'invalidate');
        const onChange = vi.fn();

        try {
            setWindowDevicePixelRatio(1);
            const handle = attachMaxPixelRatio(app, 2, onChange);

            expect(app.graphicsDevice.maxPixelRatio).toBe(1);
            expect(media.queries).toContain('(resolution: 1dppx)');
            expect(onChange).toHaveBeenCalledWith(1);

            invalidateSpy.mockClear();
            onChange.mockClear();

            // Simulate moving window to a 2x Retina display
            setWindowDevicePixelRatio(2);
            media.fireAll();

            expect(app.graphicsDevice.maxPixelRatio).toBe(2);
            expect(onChange).toHaveBeenCalledWith(2);
            expect(media.queries).toContain('(resolution: 2dppx)');
            expect(invalidateSpy).toHaveBeenCalled();

            // Simulate moving to a 3x display (clamped to maxPixelRatio=2)
            invalidateSpy.mockClear();
            onChange.mockClear();
            setWindowDevicePixelRatio(3);
            media.fireAll();

            expect(app.graphicsDevice.maxPixelRatio).toBe(2);
            expect(media.queries).toContain('(resolution: 3dppx)');
            // Effective DPR unchanged (still 2), so onChange is not redundantly fired
            expect(onChange).not.toHaveBeenCalled();

            handle.dispose();
        } finally {
            act(() => {
                root.unmount();
            });
            media.restore();
            app.destroy();
        }
    });

    it('<Application frameloop="demand" maxPixelRatio={2}> updates graphicsDevice.maxPixelRatio and calls invalidate() on matchMedia DPR change', async () => {
        const media = installMatchMediaMock();
        const onReady = vi.fn();

        try {
            setWindowDevicePixelRatio(1);
            render(
                <Application
                    presets={standard3dPreset}
                    frameloop="demand"
                    maxPixelRatio={2}
                    input={false}
                    createDevice={createNullDeviceFactory()}
                    onReady={onReady}
                >
                    <Entity name="dpr-demand-entity" />
                </Application>
            );

            await waitFor(() => {
                expect(onReady).toHaveBeenCalledTimes(1);
            });

            const app = onReady.mock.calls[0][0] as PcAppBase;
            const container = getContainerForApp(app);
            expect(container).toBeDefined();
            expect(app.graphicsDevice.maxPixelRatio).toBe(1);

            const invalidateSpy = vi.spyOn(container!.scheduler, 'invalidate');
            invalidateSpy.mockClear();

            setWindowDevicePixelRatio(2);
            media.fireAll();

            expect(app.graphicsDevice.maxPixelRatio).toBe(2);
            expect(container!.store.getState().dpr).toBe(2);
            expect(invalidateSpy).toHaveBeenCalled();
        } finally {
            media.restore();
        }
    });

    it('re-applies maxPixelRatio when graphicsDevice fires "devicerestored"', () => {
        const media = installMatchMediaMock();
        const app = createStandaloneApp(800, 600);

        try {
            setWindowDevicePixelRatio(2);
            const handle = attachMaxPixelRatio(app, 2);
            expect(app.graphicsDevice.maxPixelRatio).toBe(2);

            // Simulate WebGPU initDeviceCaps() resetting maxPixelRatio to 1 during recovery
            app.graphicsDevice.maxPixelRatio = 1;
            expect(app.graphicsDevice.maxPixelRatio).toBe(1);

            app.graphicsDevice.fire('devicerestored');
            expect(app.graphicsDevice.maxPixelRatio).toBe(2);

            handle.dispose();
        } finally {
            media.restore();
            app.destroy();
        }
    });

    it('cleans up matchMedia and devicerestored listeners on dispose', () => {
        const media = installMatchMediaMock();
        const app = createStandaloneApp(800, 600);
        const onChange = vi.fn();

        try {
            setWindowDevicePixelRatio(2);
            const handle = attachMaxPixelRatio(app, 2, onChange);
            expect(media.activeListenerCount()).toBe(1);

            onChange.mockClear();
            handle.dispose();

            // matchMedia listener removed
            expect(media.activeListenerCount()).toBe(0);

            // DPR changes and devicerestored events are ignored after dispose
            setWindowDevicePixelRatio(1);
            media.fireAll();
            expect(onChange).not.toHaveBeenCalled();
            expect(app.graphicsDevice.maxPixelRatio).toBe(2);

            app.graphicsDevice.maxPixelRatio = 1;
            app.graphicsDevice.fire('devicerestored');
            expect(app.graphicsDevice.maxPixelRatio).toBe(1);
        } finally {
            media.restore();
            app.destroy();
        }
    });
});

// ============================================================================
// 3. Context Bridging (dom/bridge.tsx + <Application> / <AppBase>)
// ============================================================================

describe('Phase 3 DOM — 3. Context Bridging (auto, explicit, disabled, StrictMode, Activity)', () => {
    it('default (contexts={true} / omitted) auto-bridges a private outer Context and reacts to updates', async () => {
        // Private Context object never passed to <Application>
        const PrivateContext = createContext('private-default');
        function PrivateProvider({ value, children }: { value: string; children: ReactNode }) {
            return <PrivateContext.Provider value={value}>{children}</PrivateContext.Provider>;
        }

        const seen: string[] = [];
        function Reader3D() {
            const val = useContext(PrivateContext);
            useEffect(() => {
                seen.push(val);
            }, [val]);
            return <Entity name={`ctx-${val}`} />;
        }

        const onReady = vi.fn();
        const view = render(
            <PrivateProvider value="alpha">
                <Application
                    presets={standard3dPreset}
                    frameloop="manual"
                    input={false}
                    createDevice={createNullDeviceFactory()}
                    onReady={onReady}
                >
                    <Reader3D />
                </Application>
            </PrivateProvider>
        );

        await waitFor(() => {
            expect(onReady).toHaveBeenCalledTimes(1);
            expect(seen).toContain('alpha');
        });

        const app = onReady.mock.calls[0][0] as PcAppBase;
        expect(app.root.findByName('ctx-alpha')).not.toBeNull();

        view.rerender(
            <PrivateProvider value="beta">
                <Application
                    presets={standard3dPreset}
                    frameloop="manual"
                    input={false}
                    createDevice={createNullDeviceFactory()}
                    onReady={onReady}
                >
                    <Reader3D />
                </Application>
            </PrivateProvider>
        );

        await waitFor(() => {
            expect(seen).toContain('beta');
            expect(app.root.findByName('ctx-beta')).not.toBeNull();
        });
    });

    it('default auto-bridge forwards <StrictMode> into the 3D reconciler tree', async () => {
        let strictRenders = 0;
        let strictEffectMounts = 0;
        let strictEffectCleanups = 0;

        function StrictProbe() {
            strictRenders++;
            useEffect(() => {
                strictEffectMounts++;
                return () => {
                    strictEffectCleanups++;
                };
            }, []);
            return <Entity name="strict-probe" />;
        }

        const onReady = vi.fn();
        render(
            <StrictMode>
                <Application
                    presets={standard3dPreset}
                    frameloop="manual"
                    input={false}
                    createDevice={createNullDeviceFactory()}
                    onReady={onReady}
                >
                    <StrictProbe />
                </Application>
            </StrictMode>
        );

        await waitFor(() => {
            expect(onReady).toHaveBeenCalledTimes(1);
            expect(strictRenders).toBeGreaterThanOrEqual(2);
            // React StrictMode double-invokes effects (mount -> cleanup -> mount) inside the 3D tree
            expect(strictEffectMounts).toBeGreaterThanOrEqual(2);
            expect(strictEffectCleanups).toBeGreaterThanOrEqual(1);
        });
    });

    it('default auto-bridge forwards React 19 <Activity mode="hidden" | "visible"> into the 3D tree', async () => {
        // Test Activity bridging through BridgeHost + useBridge into a persistent PlayCanvas root
        // so we can observe React 19 <Activity> hiding/unhiding host entities and effects while preserving state.
        const canvas = document.createElement('canvas');
        configureCanvasDimensions(canvas);
        const device = new NullGraphicsDevice(canvas);
        const options = buildAppOptions(standard3dPreset, { graphicsDevice: device }, null);
        const app = new PcAppBase(canvas);
        app.init(options);
        const pcRoot = createRoot(app, { frameloop: 'manual' });

        let activeEffectCount = 0;
        let latestPreservedValue = 0;
        let incrementState: (() => void) | null = null;

        function SceneInsideActivity() {
            const [count, setCount] = useState(0);
            useEffect(() => {
                incrementState = () => setCount((c) => c + 1);
            }, []);
            useEffect(() => {
                latestPreservedValue = count;
            }, [count]);
            useEffect(() => {
                activeEffectCount++;
                return () => {
                    activeEffectCount--;
                };
            }, []);
            return <Entity name="activity-entity" />;
        }

        function BridgeConnector({ children }: { children: ReactNode }) {
            const Bridge = useBridge({ contexts: true });
            useEffect(() => {
                pcRoot.render(<Bridge>{children}</Bridge>);
            }, [Bridge, children]);
            return null;
        }

        function Harness({ mode }: { mode: 'visible' | 'hidden' }) {
            return (
                <Activity mode={mode}>
                    <BridgeHost contexts={true}>
                        <BridgeConnector>
                            <SceneInsideActivity />
                        </BridgeConnector>
                    </BridgeHost>
                </Activity>
            );
        }

        try {
            const view = render(<Harness mode="visible" />);

            await waitFor(() => {
                const entity = app.root.findByName('activity-entity') as PcEntity | null;
                expect(entity).not.toBeNull();
                expect(entity?.enabled).toBe(true);
                expect(activeEffectCount).toBe(1);
            });

            // Mutate React state inside the 3D tree before hiding
            await act(async () => {
                incrementState?.();
            });
            await waitFor(() => {
                expect(latestPreservedValue).toBe(1);
            });

            // Switch outer <Activity> to hidden: 3D effects clean up and host entity hides
            view.rerender(<Harness mode="hidden" />);

            await waitFor(() => {
                const entity = app.root.findByName('activity-entity') as PcEntity | null;
                expect(entity).not.toBeNull();
                expect(entity?.enabled).toBe(false);
                expect(activeEffectCount).toBe(0);
            });

            // Switch outer <Activity> back to visible: entity re-enables, effects re-run, state preserved!
            view.rerender(<Harness mode="visible" />);

            await waitFor(() => {
                const entity = app.root.findByName('activity-entity') as PcEntity | null;
                expect(entity?.enabled).toBe(true);
                expect(activeEffectCount).toBe(1);
                expect(latestPreservedValue).toBe(1);
            });
        } finally {
            act(() => {
                pcRoot.unmount();
            });
            app.destroy();
        }
    });

    it('explicit contexts={[CtxA]} bridges CtxA reactively via public use() while unlisted CtxB sees default value', async () => {
        const CtxA = createContext('default-A');
        const CtxB = createContext('default-B');
        const explicitContexts = [CtxA] as const;

        const snapshots: { a: string; b: string }[] = [];
        function Reader3D() {
            const a = useContext(CtxA);
            const b = useContext(CtxB);
            useEffect(() => {
                snapshots.push({ a, b });
            }, [a, b]);
            return <Entity name={`a-${a}-b-${b}`} />;
        }

        const onReady = vi.fn();
        const view = render(
            <CtxA.Provider value="provided-A-1">
                <CtxB.Provider value="provided-B-1">
                    <Application
                        presets={standard3dPreset}
                        frameloop="manual"
                        input={false}
                        contexts={explicitContexts}
                        createDevice={createNullDeviceFactory()}
                        onReady={onReady}
                    >
                        <Reader3D />
                    </Application>
                </CtxB.Provider>
            </CtxA.Provider>
        );

        await waitFor(() => {
            expect(onReady).toHaveBeenCalledTimes(1);
            expect(snapshots).toContainEqual({ a: 'provided-A-1', b: 'default-B' });
        });

        // Update both contexts: CtxA propagates reactively, CtxB stays default
        view.rerender(
            <CtxA.Provider value="provided-A-2">
                <CtxB.Provider value="provided-B-2">
                    <Application
                        presets={standard3dPreset}
                        frameloop="manual"
                        input={false}
                        contexts={explicitContexts}
                        createDevice={createNullDeviceFactory()}
                        onReady={onReady}
                    >
                        <Reader3D />
                    </Application>
                </CtxB.Provider>
            </CtxA.Provider>
        );

        await waitFor(() => {
            expect(snapshots).toContainEqual({ a: 'provided-A-2', b: 'default-B' });
        });
    });

    it('disabled contexts={false} performs zero bridging so outer Context sees its default value', async () => {
        const OuterCtx = createContext('outer-default');
        const seen: string[] = [];

        function Reader3D() {
            const val = useContext(OuterCtx);
            useEffect(() => {
                seen.push(val);
            }, [val]);
            return <Entity name={`disabled-${val}`} />;
        }

        const onReady = vi.fn();
        render(
            <OuterCtx.Provider value="outer-provided">
                <Application
                    presets={standard3dPreset}
                    frameloop="manual"
                    input={false}
                    contexts={false}
                    createDevice={createNullDeviceFactory()}
                    onReady={onReady}
                >
                    <Reader3D />
                </Application>
            </OuterCtx.Provider>
        );

        await waitFor(() => {
            expect(onReady).toHaveBeenCalledTimes(1);
            expect(seen).toEqual(['outer-default']);
        });
    });
});

// ============================================================================
// 4. <Application fallback={...}> Suspense Bridge, holdClockUntilReady,
//    <ApplicationWithoutCanvas>, and <AppBase> from @playcanvas/react/core
// ============================================================================

describe('Phase 3 DOM — 4. Suspense Fallback, holdClockUntilReady, ApplicationWithoutCanvas & Core AppBase', () => {
    it.each([false, true])(
        'moves canvas refs and runs callback cleanup without restarting the app (StrictMode %s)',
        async (strict) => {
            const Wrapper = strict ? StrictMode : Fragment;
            const first = createRef<HTMLCanvasElement>();
            const second = createRef<HTMLCanvasElement>();
            const cleanup = vi.fn();
            const callback = vi.fn(() => cleanup);
            const createDevice = vi.fn(createNullDeviceFactory());
            const onReady = vi.fn();
            const draw = (ref: Ref<HTMLCanvasElement>) => (
                <Wrapper>
                    <AppBase
                        canvasRef={ref}
                        createDevice={createDevice}
                        input={false}
                        frameloop="manual"
                        onReady={onReady}
                    />
                </Wrapper>
            );

            const view = render(draw(first));
            await waitFor(() => expect(onReady).toHaveBeenCalledTimes(1));
            const canvas = first.current;
            expect(canvas).toBeInstanceOf(HTMLCanvasElement);
            view.rerender(draw(second));
            expect(first.current).toBeNull();
            expect(second.current).toBe(canvas);
            view.rerender(draw(callback));
            expect(second.current).toBeNull();
            expect(callback).toHaveBeenCalledWith(canvas);
            view.rerender(draw(first));
            expect(cleanup).toHaveBeenCalledTimes(1);
            expect(callback).toHaveBeenCalledTimes(1);
            expect(first.current).toBe(canvas);
            view.unmount();
            expect(first.current).toBeNull();
            expect(cleanup).toHaveBeenCalledTimes(1);
            expect(createDevice).toHaveBeenCalledTimes(1);
            expect(onReady).toHaveBeenCalledTimes(1);
        }
    );

    it.each([false, true])(
        'uses the latest clock setting and scene when device creation finishes (StrictMode %s)',
        async (strict) => {
            const Wrapper = strict ? StrictMode : Fragment;
            const deferred = createDeferred<GraphicsDevice>();
            const createDevice = vi.fn((_canvas: HTMLCanvasElement) => deferred.promise);
            const originalReady = vi.fn();
            const latestReady = vi.fn<(app: PcAppBase) => void>();
            const draw = (hold: boolean) => (
                <Wrapper>
                    <Application
                        holdClockUntilReady={hold}
                        frameloop="manual"
                        input={false}
                        graphicsDeviceOptions={{ antialias: true }}
                        createDevice={createDevice}
                        onReady={hold ? originalReady : latestReady}
                    >
                        <Entity name={hold ? 'before' : 'after'} />
                    </Application>
                </Wrapper>
            );
            const view = render(draw(true));
            view.rerender(draw(false));
            await act(async () => {
                deferred.resolve(new NullGraphicsDevice(createDevice.mock.calls[0][0]));
            });
            expect(createDevice).toHaveBeenCalledTimes(1);
            expect(originalReady).not.toHaveBeenCalled();
            expect(latestReady).toHaveBeenCalledTimes(1);
            const app = latestReady.mock.calls[0][0];
            expect(app.root.findByName('after')).not.toBeNull();
            expect(app.timeScale).toBe(1);
            expect(app.systems.sound?.manager.suspended).toBe(false);
        }
    );

    it('renders outer DOM fallback while 3D child suspends and removes it once resolved', async () => {
        const deferred = createDeferred<string>();

        function SuspendingEntity({ resource }: { resource: Promise<string> }) {
            const label = use(resource);
            return <Entity name={label} />;
        }

        const onReady = vi.fn();
        render(
            <Application
                presets={standard3dPreset}
                frameloop="manual"
                input={false}
                createDevice={createNullDeviceFactory()}
                fallback={<div data-testid="poster">Loading</div>}
                onReady={onReady}
            >
                <SuspendingEntity resource={deferred.promise} />
            </Application>
        );

        await waitFor(() => {
            expect(screen.getByTestId('poster')).toHaveTextContent('Loading');
        });

        await act(async () => {
            deferred.resolve('loaded-hero');
            await flushMicrotasks();
        });

        await waitFor(() => {
            expect(screen.queryByTestId('poster')).toBeNull();
            const app = onReady.mock.calls[0][0] as PcAppBase;
            expect(app.root.findByName('loaded-hero')).not.toBeNull();
        });
    });

    it('holds app.timeScale at 0 while fallback is pending with holdClockUntilReady={true} and restores to 1 on resolve', async () => {
        const deferred = createDeferred<string>();

        function SuspendingScene({ resource }: { resource: Promise<string> }) {
            const name = use(resource);
            return <Entity name={name} />;
        }

        const onReady = vi.fn();
        render(
            <Application
                presets={standard3dPreset}
                frameloop="manual"
                input={false}
                holdClockUntilReady={true}
                createDevice={createNullDeviceFactory()}
                fallback={<div data-testid="poster">Loading</div>}
                onReady={onReady}
            >
                <SuspendingScene resource={deferred.promise} />
            </Application>
        );

        await waitFor(() => {
            expect(onReady).toHaveBeenCalledTimes(1);
            expect(screen.getByTestId('poster')).toBeInTheDocument();
        });

        const app = onReady.mock.calls[0][0] as PcAppBase;
        expect(app.timeScale).toBe(0);

        await act(async () => {
            deferred.resolve('ready-scene');
            await flushMicrotasks();
        });

        await waitFor(() => {
            expect(screen.queryByTestId('poster')).toBeNull();
            expect(app.timeScale).toBe(1);
        });
    });

    it('releases the clock and audio when another root reuses a pending canvas', async () => {
        const canvas = document.createElement('canvas');
        configureCanvasDimensions(canvas);
        const createDevice = vi.fn(createNullDeviceFactory());
        const onReady = vi.fn<(app: PcAppBase) => void>();
        const waiting = createDeferred<string>();
        function Pending() {
            return <Entity name={use(waiting.promise)} />;
        }
        const draw = (hold: boolean) => (
            <ApplicationWithoutCanvas
                key={String(hold)}
                canvas={canvas}
                input={false}
                createDevice={createDevice}
                frameloop="manual"
                onReady={onReady}
                holdClockUntilReady={hold}
            >
                {hold ? <Pending /> : <Entity name="ready" />}
            </ApplicationWithoutCanvas>
        );

        const view = render(draw(true));
        await waitFor(() => expect(onReady).toHaveBeenCalledTimes(1));
        const app = onReady.mock.calls[0][0];
        expect(app.timeScale).toBe(0);
        view.rerender(draw(false));
        await waitFor(() => expect(onReady).toHaveBeenCalledTimes(2));
        expect(onReady.mock.calls[1][0]).toBe(app);
        expect(createDevice).toHaveBeenCalledTimes(1);
        expect(app.timeScale).toBe(1);
        expect(app.systems.sound?.manager.suspended).toBe(false);
    });

    it('<ApplicationWithoutCanvas canvas={canvasEl} /> mounts onto a user-supplied canvas without creating a second canvas', async () => {
        const hostDiv = document.createElement('div');
        const userCanvas = document.createElement('canvas');
        userCanvas.dataset.userCanvas = 'true';
        configureCanvasDimensions(userCanvas);
        hostDiv.appendChild(userCanvas);
        document.body.appendChild(hostDiv);

        const onReady = vi.fn();

        try {
            const view = render(
                <ApplicationWithoutCanvas
                    canvas={userCanvas}
                    presets={standard3dPreset}
                    frameloop="manual"
                    input={false}
                    createDevice={createNullDeviceFactory()}
                    onReady={onReady}
                >
                    <Entity name="custom-canvas-child" />
                </ApplicationWithoutCanvas>
            );

            await waitFor(() => {
                expect(onReady).toHaveBeenCalledTimes(1);
            });

            const app = onReady.mock.calls[0][0] as PcAppBase;
            expect(document.querySelectorAll('canvas')).toHaveLength(1);
            expect(app.graphicsDevice.canvas).toBe(userCanvas);
            expect(app.root.findByName('custom-canvas-child')).not.toBeNull();

            view.unmount();
            await flushMicrotasks();
        } finally {
            hostDiv.remove();
        }
    });

    it('<AppBase> from @playcanvas/react/core mounts cleanly with splatPreset without requiring OverlayHost', async () => {
        const onReady = vi.fn();
        const { container } = render(
            <AppBase
                presets={splatPreset}
                frameloop="manual"
                input={false}
                createDevice={createNullDeviceFactory()}
                onReady={onReady}
            >
                <Entity name="splat-camera">
                    <Camera />
                </Entity>
            </AppBase>
        );

        await waitFor(() => {
            expect(onReady).toHaveBeenCalledTimes(1);
        });

        const app = onReady.mock.calls[0][0] as PcAppBase;
        // Lean splatPreset registers camera + gsplat + script, NOT fullPreset physics/UI
        expect(app.systems.camera).toBeDefined();
        expect(app.systems.gsplat).toBeDefined();
        expect(app.systems.script).toBeDefined();
        expect(app.systems.rigidbody).toBeUndefined();
        expect(app.root.findByName('splat-camera')).not.toBeNull();

        // No overlay layer div rendered when OverlayHostComponent is omitted
        const wrapper = container.firstElementChild as HTMLElement;
        expect(wrapper.querySelectorAll('canvas')).toHaveLength(1);
        expect(wrapper.querySelectorAll('div')).toHaveLength(0);
    });
});

// ============================================================================
// 5. Single-Tree <Html> & <DomPortal>
// ============================================================================

describe('Phase 3 DOM — 5. Single-Tree <Html> & <DomPortal>', () => {
    it('creates ZERO extra ReactDOM.createRoot instances for <Application>, <Html>, and <DomPortal>', async () => {
        const createRootMock = vi.mocked(ReactDOMClient.createRoot);
        createRootMock.mockClear();

        const host = document.createElement('div');
        document.body.appendChild(host);
        const domRoot = ReactDOMClient.createRoot(host);
        const onReady = vi.fn();

        try {
            await act(async () => {
                domRoot.render(
                    <Application
                        presets={standard3dPreset}
                        frameloop="manual"
                        input={false}
                        createDevice={createNullDeviceFactory()}
                        onReady={onReady}
                    >
                        <Entity name="cam" position={[0, 0, 10]}>
                            <Camera />
                        </Entity>
                        <Entity name="anchor-1" position={[0, 0, 0]}>
                            <Html>
                                <span data-testid="html-1">Label 1</span>
                            </Html>
                        </Entity>
                        <Entity name="anchor-2" position={[1, 0, 0]}>
                            <Html>
                                <span data-testid="html-2">Label 2</span>
                            </Html>
                        </Entity>
                        <DomPortal>
                            <div data-testid="portal-1">HUD Portal</div>
                        </DomPortal>
                    </Application>
                );
            });

            await waitFor(() => {
                expect(screen.getByTestId('html-1')).toBeInTheDocument();
                expect(screen.getByTestId('html-2')).toBeInTheDocument();
                expect(screen.getByTestId('portal-1')).toBeInTheDocument();
            });

            // Exactly 1 createRoot call total (our single outer test root) — ZERO extra roots from <Application>, <Html>, or <DomPortal>
            expect(createRootMock).toHaveBeenCalledTimes(1);
        } finally {
            await act(async () => {
                domRoot.unmount();
                await flushMicrotasks();
            });
            host.remove();
        }
    });

    it('<Html> and <DomPortal> automatically inherit outer react-dom Context without reverse bridging and update reactively', async () => {
        const ThemeContext = createContext('light');

        function ThemeBadge({ testId }: { testId: string }) {
            const theme = useContext(ThemeContext);
            return <span data-testid={testId}>{theme}</span>;
        }

        const customTarget = document.createElement('div');
        document.body.appendChild(customTarget);
        const onReady = vi.fn();

        try {
            // Note contexts={false}: proves <Html> & <DomPortal> live in the outer react-dom tree
            // directly and inherit outer Contexts with ZERO reverse bridging!
            const view = render(
                <ThemeContext.Provider value="dark">
                    <Application
                        presets={standard3dPreset}
                        frameloop="manual"
                        input={false}
                        contexts={false}
                        createDevice={createNullDeviceFactory()}
                        onReady={onReady}
                    >
                        <Entity name="cam" position={[0, 0, 10]}>
                            <Camera />
                        </Entity>
                        <Entity name="labeled" position={[0, 0, 0]}>
                            <Html>
                                <ThemeBadge testId="html-theme" />
                            </Html>
                        </Entity>
                        <DomPortal>
                            <ThemeBadge testId="portal-theme" />
                        </DomPortal>
                        <DomPortal target={customTarget}>
                            <ThemeBadge testId="custom-target-theme" />
                        </DomPortal>
                    </Application>
                </ThemeContext.Provider>
            );

            await waitFor(() => {
                expect(screen.getByTestId('html-theme')).toHaveTextContent('dark');
                expect(screen.getByTestId('portal-theme')).toHaveTextContent('dark');
                expect(screen.getByTestId('custom-target-theme')).toHaveTextContent('dark');
            });

            expect(customTarget.querySelector('[data-testid="custom-target-theme"]')).not.toBeNull();

            // Update outer ThemeContext -> both <Html> and <DomPortal> update reactively
            view.rerender(
                <ThemeContext.Provider value="solarized">
                    <Application
                        presets={standard3dPreset}
                        frameloop="manual"
                        input={false}
                        contexts={false}
                        createDevice={createNullDeviceFactory()}
                        onReady={onReady}
                    >
                        <Entity name="cam" position={[0, 0, 10]}>
                            <Camera />
                        </Entity>
                        <Entity name="labeled" position={[0, 0, 0]}>
                            <Html>
                                <ThemeBadge testId="html-theme" />
                            </Html>
                        </Entity>
                        <DomPortal>
                            <ThemeBadge testId="portal-theme" />
                        </DomPortal>
                        <DomPortal target={customTarget}>
                            <ThemeBadge testId="custom-target-theme" />
                        </DomPortal>
                    </Application>
                </ThemeContext.Provider>
            );

            await waitFor(() => {
                expect(screen.getByTestId('html-theme')).toHaveTextContent('solarized');
                expect(screen.getByTestId('portal-theme')).toHaveTextContent('solarized');
                expect(screen.getByTestId('custom-target-theme')).toHaveTextContent('solarized');
            });
        } finally {
            customTarget.remove();
        }
    });

    it('<Html> projects camera.worldToScreen onto wrapper el.style.transform on app.fire("postrender") with 0 React re-renders per frame', async () => {
        let labelRenderCount = 0;
        const targetEntityRef: { current: PcEntity | null } = { current: null };
        let capturedApp: PcAppBase | null = null;

        function TrackedLabel() {
            labelRenderCount++;
            return <span data-testid="projected-label">Pinned</span>;
        }

        function TargetHolder() {
            const app = useApp();
            const ref = useRef<PcEntity | null>(null);
            useEffect(() => {
                capturedApp = app;
                targetEntityRef.current = ref.current;
            }, [app]);

            return (
                <>
                    <Entity name="main-cam" position={[0, 0, 10]}>
                        <Camera fov={45} nearClip={0.1} farClip={100} />
                    </Entity>
                    <Entity ref={ref} name="moving-target" position={[0, 0, 0]}>
                        <Html className="html-callout" center={true} zIndexRange={[100, 0]}>
                            <TrackedLabel />
                        </Html>
                    </Entity>
                </>
            );
        }

        render(
            <Application
                presets={standard3dPreset}
                frameloop="manual"
                input={false}
                createDevice={createNullDeviceFactory(800, 600)}
            >
                <TargetHolder />
            </Application>
        );

        await waitFor(() => {
            expect(screen.getByTestId('projected-label')).toBeInTheDocument();
            expect(capturedApp).not.toBeNull();
            expect(targetEntityRef.current).not.toBeNull();
        });

        const app = capturedApp!;
        const target = targetEntityRef.current!;
        const camera = app.systems.camera!.cameras[0];
        const label = screen.getByTestId('projected-label');
        const wrapper = label.parentElement as HTMLDivElement;

        expect(wrapper).toHaveClass('html-callout');

        // Trigger initial postrender and snapshot React render count
        app.fire('postrender');
        const initialExpected = new Vec3();
        camera.worldToScreen(target.getPosition(), initialExpected);
        expect(wrapper.style.transform).toBe(
            `translate3d(${initialExpected.x}px, ${initialExpected.y}px, 0) translate(-50%, -50%)`
        );

        const rendersAfterMount = labelRenderCount;
        expect(rendersAfterMount).toBeGreaterThanOrEqual(1);

        // Move entity across 5 frames and fire 'postrender' -> transform updates every frame, 0 React re-renders!
        const positions: [number, number, number][] = [
            [1, 0, 0],
            [-2, 1.5, 0],
            [0.5, -1, 2],
            [3, 2, -5],
            [-1, -0.5, 1]
        ];
        const expected = new Vec3();

        for (let i = 0; i < positions.length; i++) {
            const [x, y, z] = positions[i];
            target.setPosition(x, y, z);
            app.fire('postrender');
            camera.worldToScreen(target.getPosition(), expected);

            expect(wrapper.style.display).toBe('');
            expect(wrapper.style.transform).toBe(
                `translate3d(${expected.x}px, ${expected.y}px, 0) translate(-50%, -50%)`
            );
            expect(Number(wrapper.style.zIndex)).toBeGreaterThanOrEqual(0);
            expect(Number(wrapper.style.zIndex)).toBeLessThanOrEqual(100);
        }

        // Move entity behind the camera (camera is at z=10 looking toward -Z) -> hidden via display: none
        target.setPosition(0, 0, 20);
        app.fire('postrender');
        expect(wrapper.style.display).toBe('none');

        // Move back in front of camera -> visible again
        target.setPosition(0, 0, 0);
        app.fire('postrender');
        expect(wrapper.style.display).toBe('');

        // ZERO React re-renders across all postrender ticks
        expect(labelRenderCount).toBe(rendersAfterMount);
    });

    it('<Html> and <DomPortal> gracefully no-op without throwing inside headless createRoot(app)', async () => {
        const canvas = document.createElement('canvas');
        configureCanvasDimensions(canvas);
        const device = new NullGraphicsDevice(canvas);
        const options = buildAppOptions(standard3dPreset, { graphicsDevice: device }, null);
        const app = new PcAppBase(canvas);
        app.init(options);

        const root = createRoot(app, { frameloop: 'manual' });
        expect(getContainerForApp(app)).toBeDefined();

        try {
            await act(async () => {
                root.render(
                    <Entity name="headless-host">
                        <Html>
                            <div data-testid="headless-html">Should not mount</div>
                        </Html>
                        <DomPortal>
                            <div data-testid="headless-portal">Should not portal</div>
                        </DomPortal>
                    </Entity>
                );
                await flushMicrotasks();
            });

            expect(app.root.findByName('headless-host')).not.toBeNull();
            expect(screen.queryByTestId('headless-html')).toBeNull();
            expect(screen.queryByTestId('headless-portal')).toBeNull();

            // Firing postrender must remain a safe no-op
            expect(() => app.fire('postrender')).not.toThrow();
        } finally {
            act(() => {
                root.unmount();
            });
            app.destroy();
        }
    });
});
