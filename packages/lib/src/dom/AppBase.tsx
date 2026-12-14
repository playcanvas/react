import type { AppBase as PcAppBase } from 'playcanvas';
import {
    Suspense,
    useEffect,
    useEffectEvent,
    useImperativeHandle,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore
} from 'react';
import type { CSSProperties, ComponentType, ReactNode, Ref, RefObject } from 'react';

import { configureDecoders } from '../assets/decoders.ts';
import type { DecoderConfig } from '../assets/decoders.ts';
import { createRoot } from '../reconciler/create-root.ts';
import type { PlayCanvasRoot } from '../reconciler/host-types.ts';
import { acquireCanvasApp, computeCanvasConfigKey } from '../runtime/canvas-lifecycle.ts';
import type { CanvasAppConfig, InputDeviceConfig } from '../runtime/canvas-lifecycle.ts';
import { attachMaxPixelRatio } from '../runtime/max-pixel-ratio.ts';
import type { MaxPixelRatioHandle } from '../runtime/max-pixel-ratio.ts';
import type { PhysicsConfig } from '../runtime/physics.ts';
import { PointerManager } from '../runtime/pointer.ts';
import type { PickingBackend } from '../runtime/pointer.ts';
import { standard3dPreset } from '../runtime/presets.ts';
import type { FrameloopMode, Preset } from '../runtime/types.ts';

import { BridgeHost, isStrictBridge, useBridge } from './bridge.tsx';
import type { BridgeComponent, ContextBridgeOption } from './bridge.tsx';
import { OverlayStoreContext, createOverlayStore } from './overlay-store.ts';
import type { OverlayStore } from './overlay-store.ts';

const startedApps = new WeakSet<PcAppBase>();

const noopUnsubscribe = (): void => undefined;
export const subscribeClient = (): (() => void) => noopUnsubscribe;
export const getClientSnapshot = (): boolean => true;
export const getServerSnapshot = (): boolean => false;

const DEFAULT_CONTAINER_STYLE: CSSProperties = {
    position: 'relative',
    width: '100%',
    height: '100%'
};

const DEFAULT_CANVAS_STYLE: CSSProperties = {
    display: 'block',
    width: '100%',
    height: '100%'
};

const OVERLAY_LAYER_STYLE: CSSProperties = {
    position: 'absolute',
    inset: 0,
    overflow: 'hidden',
    pointerEvents: 'none'
};

const FALLBACK_LAYER_STYLE: CSSProperties = {
    position: 'absolute',
    inset: 0
};

export interface AppBaseProps {
    presets?: Preset | readonly Preset[];
    frameloop?: FrameloopMode;
    physics?: PhysicsConfig;
    decoders?: DecoderConfig;
    deviceTypes?: string[];
    graphicsDeviceOptions?: Record<string, unknown>;
    /** Optional custom GraphicsDevice factory (for custom WebGPU/WebGL/NullGraphicsDevice setups or tests) */
    createDevice?: CanvasAppConfig['createDevice'];
    input?: InputDeviceConfig;
    pickOnFrame?: boolean;
    pickingBackend?: PickingBackend;
    maxPixelRatio?: number;
    holdClockUntilReady?: boolean;
    contexts?: ContextBridgeOption;
    fallback?: ReactNode;
    className?: string;
    style?: CSSProperties;
    canvasRef?: Ref<HTMLCanvasElement>;
    onReady?: (app: PcAppBase) => void;
    onError?: (error: unknown) => void;
    children?: ReactNode;
    /** Internal component slot used by `<Application>` to render the `react-dom` `<OverlayHost>` without coupling `@playcanvas/react/core` to `react-dom`. */
    OverlayHostComponent?: ComponentType<{ store: OverlayStore; container: HTMLElement | null }>;
}

interface ActiveSession {
    root: PlayCanvasRoot;
    pointer: PointerManager;
    dprHandle: MaxPixelRatioHandle;
    resizeObserver: ResizeObserver | null;
    clockHeld: boolean;
}

function holdClock(session: ActiveSession, hold: boolean): void {
    if (hold === session.clockHeld) return;
    const { app } = session.root;
    session.clockHeld = hold;
    app.timeScale = hold ? 0 : 1;
    const manager = app.systems.sound?.manager;
    if (hold) {
        manager?.suspend();
    } else {
        manager?.resume();
    }
}

function FallbackSignal({ onPending }: { onPending: (pending: boolean) => void }): null {
    useLayoutEffect(() => {
        onPending(true);
        return () => {
            onPending(false);
        };
    }, [onPending]);

    return null;
}

function renderBridgedTree(
    root: PlayCanvasRoot,
    overlayStore: OverlayStore | null,
    Bridge: BridgeComponent,
    onPending: (pending: boolean) => void,
    children: ReactNode
): void {
    const content = (
        <Bridge>
            <Suspense fallback={<FallbackSignal onPending={onPending} />}>{children}</Suspense>
        </Bridge>
    );
    root.render(
        overlayStore ? (
            <OverlayStoreContext.Provider value={overlayStore}>{content}</OverlayStoreContext.Provider>
        ) : (
            content
        )
    );
}

interface CanvasRuntimeProps extends Omit<
    AppBaseProps,
    'className' | 'style' | 'canvasRef' | 'fallback' | 'OverlayHostComponent'
> {
    canvas: HTMLCanvasElement | RefObject<HTMLCanvasElement | null> | null;
    presets: Preset | readonly Preset[];
    overlayStore: OverlayStore | null;
    pending: boolean;
    onPending: (pending: boolean) => void;
}

export function CanvasRuntime({
    canvas,
    overlayStore,
    pending,
    onPending,
    contexts,
    children,
    frameloop = 'always',
    pickOnFrame = false,
    pickingBackend,
    maxPixelRatio,
    holdClockUntilReady = false,
    decoders,
    onReady,
    onError,
    ...config
}: CanvasRuntimeProps): null {
    const Bridge = useBridge({ contexts });
    const sessionRef = useRef<ActiveSession | null>(null);
    const [sessionVersion, setSessionVersion] = useState(0);

    useEffect(() => {
        if (decoders) configureDecoders(decoders);
    }, [decoders]);

    // A device can take several renders to become ready. Read committed settings at that point.
    const start = useEffectEvent((app: PcAppBase, element: HTMLCanvasElement) => {
        const pointer = new PointerManager(app, element, { backend: pickingBackend, pickOnFrame });
        const root = createRoot(app, { frameloop, strictMode: isStrictBridge(Bridge), pointer });
        if (config.physics) root.store.setState({ physicsReady: true });

        const dprHandle = attachMaxPixelRatio(app, maxPixelRatio, (dpr) => {
            root.store.setState({ dpr });
            root.container.scheduler.invalidate(1);
        });
        let resizeObserver: ResizeObserver | null = null;
        if (typeof ResizeObserver === 'function') {
            resizeObserver = new ResizeObserver((entries) => {
                const rect = entries[0]?.contentRect;
                const width = rect ? Math.round(rect.width) : element.clientWidth;
                const height = rect ? Math.round(rect.height) : element.clientHeight;
                app.resizeCanvas(width, height);
                root.store.setState({ size: { width, height } });
            });
            resizeObserver.observe(element);
        }

        const session = { root, pointer, dprHandle, resizeObserver, clockHeld: false };
        sessionRef.current = session;
        // Pause before the first scene commit, then follow the actual Suspense fallback.
        holdClock(session, holdClockUntilReady);
        renderBridgedTree(root, overlayStore, Bridge, onPending, children);

        if (!startedApps.has(app)) {
            startedApps.add(app);
            app.start();
        } else if (frameloop === 'always' && app.frameRequestId == null) {
            app.requestAnimationFrame();
        }

        setSessionVersion((v) => v + 1);
        onReady?.(app);
    });

    const reportError = useEffectEvent((error: unknown) => {
        if (onError) onError(error);
        else console.error(error);
    });

    // The lease depends on structural configuration, including equivalent inline presets.
    const configKey = computeCanvasConfigKey(config);
    const getConfig = useEffectEvent(() => config);
    useEffect(() => {
        const element = canvas && 'current' in canvas ? canvas.current : canvas;
        if (!element) return;

        let disposed = false;
        function dispose(): void {
            if (disposed) return;
            disposed = true;
            const session = sessionRef.current;
            sessionRef.current = null;
            onPending(false);
            if (session) {
                session.resizeObserver?.disconnect();
                session.dprHandle.dispose();
                session.root.unmount();
                // The next lease can reuse this app before deferred device teardown.
                holdClock(session, false);
            }
        }

        const lease = acquireCanvasApp(element, {
            ...getConfig(),
            manageMaxPixelRatio: false,
            beforeAppDestroy: dispose
        });
        lease.ready.then(
            (app) => {
                if (!disposed) start(app, element);
            },
            (error: unknown) => {
                if (!disposed) reportError(error);
            }
        );

        return () => {
            dispose();
            lease.release();
        };
    }, [canvas, configKey, onPending]);

    useEffect(() => {
        const session = sessionRef.current;
        if (session) renderBridgedTree(session.root, overlayStore, Bridge, onPending, children);
    }, [overlayStore, Bridge, onPending, children]);

    useEffect(() => {
        const root = sessionRef.current?.root;
        root?.container.scheduler.setMode(frameloop);
        root?.store.setState({ frameloop });
    }, [frameloop]);

    useEffect(() => {
        sessionRef.current?.dprHandle.update(maxPixelRatio);
    }, [maxPixelRatio]);

    useEffect(() => {
        sessionRef.current?.pointer.setPickOnFrame(pickOnFrame);
    }, [pickOnFrame]);

    useEffect(() => {
        sessionRef.current?.pointer.setBackend(pickingBackend);
    }, [pickingBackend]);

    useEffect(() => {
        const session = sessionRef.current;
        if (session) holdClock(session, holdClockUntilReady && pending);
    }, [sessionVersion, holdClockUntilReady, pending]);

    return null;
}

/**
 * Lean, zero-`react-dom` modular PlayCanvas React canvas component (`@playcanvas/react/core`)
 * defaulting to `standard3dPreset`.
 */
export function AppBase({
    presets = standard3dPreset,
    fallback,
    className,
    style,
    canvasRef,
    OverlayHostComponent,
    ...options
}: AppBaseProps): ReactNode {
    const isClient = useSyncExternalStore(subscribeClient, getClientSnapshot, getServerSnapshot);
    const [overlayStore] = useState<OverlayStore | null>(() => (OverlayHostComponent ? createOverlayStore() : null));
    const [pending, setPending] = useState(false);
    const [overlayContainerEl, setOverlayContainerEl] = useState<HTMLDivElement | null>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    useImperativeHandle(canvasRef, () => canvas.current!, []);

    const containerStyle: CSSProperties = style ? { ...DEFAULT_CONTAINER_STYLE, ...style } : DEFAULT_CONTAINER_STYLE;

    return (
        <div className={className} style={containerStyle}>
            <canvas ref={canvas} style={DEFAULT_CANVAS_STYLE} />
            {OverlayHostComponent && <div ref={setOverlayContainerEl} style={OVERLAY_LAYER_STYLE} />}
            {isClient && (
                <>
                    {OverlayHostComponent && overlayStore ? (
                        <OverlayHostComponent store={overlayStore} container={overlayContainerEl} />
                    ) : null}
                    {pending && fallback != null && <div style={FALLBACK_LAYER_STYLE}>{fallback}</div>}
                    <BridgeHost contexts={options.contexts}>
                        <CanvasRuntime
                            {...options}
                            canvas={canvas}
                            presets={presets}
                            overlayStore={overlayStore}
                            pending={pending}
                            onPending={setPending}
                        />
                    </BridgeHost>
                </>
            )}
        </div>
    );
}
