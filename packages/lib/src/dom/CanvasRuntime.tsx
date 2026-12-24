import type { AppBase, GraphicsDevice } from 'playcanvas';
import { Suspense, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

import { getAssetCache } from '../assets/cache.ts';
import { configureDecoders } from '../assets/decoders.ts';
import type { DecoderConfig } from '../assets/decoders.ts';
import { createInternalRoot } from '../reconciler/create-root.ts';
import type { InternalPlayCanvasRoot } from '../reconciler/host-types.ts';
import { acquireCanvasApp, computeCanvasConfigKey } from '../runtime/canvas-lifecycle.ts';
import { attachMaxPixelRatio } from '../runtime/max-pixel-ratio.ts';
import type { MaxPixelRatioHandle } from '../runtime/max-pixel-ratio.ts';
import type { PhysicsConfig } from '../runtime/physics.ts';
import type { FrameloopMode } from '../runtime/types.ts';

import { isStrictBridge, useBridge } from './bridge.tsx';
import type { BridgeComponent } from './bridge.tsx';
import { OverlayStoreContext } from './overlay-store.ts';
import type { OverlayStore } from './overlay-store.ts';

const startedApps = new WeakSet<AppBase>();

/** The props `<Application>` and `<ApplicationWithoutCanvas>` share. */
export interface SceneProps {
    /** When frames are drawn: every frame, only when something changed, or only on `advance()`. Default: `'always'`. */
    frameloop?: FrameloopMode;
    physics?: PhysicsConfig;
    decoders?: DecoderConfig;
    deviceTypes?: string[];
    graphicsDeviceOptions?: Record<string, unknown>;
    /** Creates the graphics device, in place of the engine's `createGraphicsDevice`. Mostly for tests. */
    createDevice?: (canvas: HTMLCanvasElement, options: Record<string, unknown>) => Promise<GraphicsDevice>;
    maxPixelRatio?: number;
    onReady?: (app: AppBase) => void;
    /** Called with aggregate asset loading progress (`0..1`), including while the scene is suspended behind `fallback`. */
    onLoadingProgress?: (progress: number) => void;
    /**
     * Called when the app cannot start, or when something in the scene throws and no error boundary
     * inside the scene catches it. Without it, a scene error is rethrown from `<Application>`, so an
     * error boundary around it catches it.
     */
    onError?: (error: unknown) => void;
    children?: ReactNode;
}

interface CanvasRuntimeProps extends SceneProps {
    canvas: HTMLCanvasElement | RefObject<HTMLCanvasElement | null> | null;
    overlayStore: OverlayStore;
    onPending: (pending: boolean) => void;
}

interface ActiveSession {
    root: InternalPlayCanvasRoot;
    dprHandle: MaxPixelRatioHandle;
    resizeObserver: ResizeObserver | null;
    unsubscribeProgress: () => void;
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

function renderScene(
    root: InternalPlayCanvasRoot,
    overlayStore: OverlayStore,
    Bridge: BridgeComponent,
    onPending: (pending: boolean) => void,
    children: ReactNode
): void {
    root.render(
        <OverlayStoreContext.Provider value={overlayStore}>
            <Bridge>
                <Suspense fallback={<FallbackSignal onPending={onPending} />}>{children}</Suspense>
            </Bridge>
        </OverlayStoreContext.Provider>
    );
}

/** Creates the app on `canvas` and renders `children` into it through the PlayCanvas reconciler. */
export function CanvasRuntime({
    canvas,
    overlayStore,
    onPending,
    children,
    frameloop = 'always',
    maxPixelRatio,
    decoders,
    onReady,
    onLoadingProgress,
    onError,
    ...config
}: CanvasRuntimeProps): null {
    const Bridge = useBridge();
    const sessionRef = useRef<ActiveSession | null>(null);
    const [sceneError, setSceneError] = useState<{ error: unknown } | null>(null);

    useEffect(() => {
        if (decoders) configureDecoders(decoders);
    }, [decoders]);

    const reportSceneError = useEffectEvent((error: unknown) => {
        if (onError) onError(error);
        else setSceneError({ error });
    });

    const reportLoadingProgress = useEffectEvent((progress: number) => {
        onLoadingProgress?.(progress);
    });

    // A device can take several renders to become ready. Read committed settings at that point.
    const start = useEffectEvent((app: AppBase, element: HTMLCanvasElement) => {
        const root = createInternalRoot(app, {
            frameloop,
            strictMode: isStrictBridge(Bridge),
            pointer: { canvas: element },
            onUncaughtError: (error) => reportSceneError(error)
        });
        if (config.physics) root.store.setState({ physicsReady: true });

        const cache = getAssetCache(app);
        const unsubscribeProgress = cache.subscribeProgress(() => {
            reportLoadingProgress(cache.getProgress());
        });

        const dprHandle = attachMaxPixelRatio(app, maxPixelRatio, (dpr) => {
            root.store.setState({ dpr });
            root.container.scheduler.invalidate(1);
        });
        let resizeObserver: ResizeObserver | null = null;
        if (typeof ResizeObserver === 'function') {
            resizeObserver = new ResizeObserver(() => {
                // Not `resizeCanvas()`: it ignores its arguments and fits the canvas to the window
                app.updateCanvasSize();
                root.store.setState({ size: { width: element.clientWidth, height: element.clientHeight } });
            });
            resizeObserver.observe(element);
        }

        sessionRef.current = { root, dprHandle, resizeObserver, unsubscribeProgress };
        renderScene(root, overlayStore, Bridge, onPending, children);

        if (!startedApps.has(app)) {
            startedApps.add(app);
            app.start();
        } else if (frameloop === 'always' && app.frameRequestId == null) {
            app.requestAnimationFrame();
        }

        onReady?.(app);
    });

    const reportStartError = useEffectEvent((error: unknown) => {
        if (onError) onError(error);
        else console.error(error);
    });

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
            session?.unsubscribeProgress();
            session?.resizeObserver?.disconnect();
            session?.dprHandle.dispose();
            session?.root.unmount();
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
                if (!disposed) reportStartError(error);
            }
        );

        return () => {
            dispose();
            lease.release();
        };
    }, [canvas, configKey, onPending]);

    useEffect(() => {
        const session = sessionRef.current;
        if (session) renderScene(session.root, overlayStore, Bridge, onPending, children);
    }, [overlayStore, Bridge, onPending, children]);

    useEffect(() => {
        const root = sessionRef.current?.root;
        root?.container.scheduler.setMode(frameloop);
        root?.store.setState({ frameloop });
    }, [frameloop]);

    useEffect(() => {
        sessionRef.current?.dprHandle.update(maxPixelRatio);
    }, [maxPixelRatio]);

    if (sceneError) {
        throw sceneError.error;
    }

    return null;
}
