import type { AppBase } from 'playcanvas';
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { configureDecoders } from '../assets/decoders.ts';
import type { DecoderConfig } from '../assets/decoders.ts';
import { createRoot } from '../reconciler/create-root.ts';
import type { PlayCanvasRoot } from '../reconciler/host-types.ts';
import { acquireCanvasApp, computeCanvasConfigKey } from '../runtime/canvas-lifecycle.ts';
import type { CanvasAppConfig } from '../runtime/canvas-lifecycle.ts';
import { attachMaxPixelRatio } from '../runtime/max-pixel-ratio.ts';
import type { MaxPixelRatioHandle } from '../runtime/max-pixel-ratio.ts';
import { PhysicsTransaction } from '../runtime/physics.ts';
import type { PhysicsConfig } from '../runtime/physics.ts';
import { PointerManager } from '../runtime/pointer.ts';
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
    createDevice?: CanvasAppConfig['createDevice'];
    maxPixelRatio?: number;
    onReady?: (app: AppBase) => void;
    /**
     * Called when the app cannot start, or when something in the scene throws and no error boundary
     * inside the scene catches it. Without it, a scene error is rethrown from `<Application>`, so an
     * error boundary around it catches it.
     */
    onError?: (error: unknown) => void;
    children?: ReactNode;
}

export interface CanvasRuntimeProps extends SceneProps {
    canvas: HTMLCanvasElement | null;
    overlayStore: OverlayStore;
    onPending: (pending: boolean) => void;
}

interface ActiveSession {
    app: AppBase;
    root: PlayCanvasRoot;
    dprHandle: MaxPixelRatioHandle;
    resizeObserver: ResizeObserver | null;
    /** What the root last rendered, so that startup does not render the same tree twice. */
    rendered: { Bridge: BridgeComponent; children: ReactNode } | null;
    disposed: boolean;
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
    session: ActiveSession,
    overlayStore: OverlayStore,
    Bridge: BridgeComponent,
    onPending: (pending: boolean) => void,
    children: ReactNode
): void {
    if (session.rendered?.Bridge === Bridge && session.rendered.children === children) {
        return;
    }
    session.rendered = { Bridge, children };
    session.root.render(
        <OverlayStoreContext.Provider value={overlayStore}>
            <Bridge>
                <Suspense fallback={<FallbackSignal onPending={onPending} />}>{children}</Suspense>
            </Bridge>
        </OverlayStoreContext.Provider>
    );
}

/** Creates the app on `canvas` and renders `children` into it through the PlayCanvas reconciler. */
export function CanvasRuntime(props: CanvasRuntimeProps): null {
    const {
        canvas,
        overlayStore,
        onPending,
        frameloop = 'always',
        physics,
        decoders,
        deviceTypes,
        graphicsDeviceOptions,
        maxPixelRatio,
        children
    } = props;

    const Bridge = useBridge();
    const sessionRef = useRef<ActiveSession | null>(null);
    const [sessionVersion, setSessionVersion] = useState(0);
    const [sceneError, setSceneError] = useState<{ error: unknown } | null>(null);
    const latestRef = useRef({ props, Bridge });

    useLayoutEffect(() => {
        latestRef.current = { props, Bridge };
    });

    useEffect(() => {
        if (decoders) {
            configureDecoders(decoders);
        }
    }, [decoders]);

    const configKey = computeCanvasConfigKey({ deviceTypes, graphicsDeviceOptions, physics });

    useEffect(() => {
        if (!canvas) {
            return;
        }

        const initial = latestRef.current.props;
        let cancelled = false;
        let session: ActiveSession | null = null;

        const disposeSession = (): void => {
            if (!session || session.disposed) {
                return;
            }
            session.disposed = true;
            session.resizeObserver?.disconnect();
            session.dprHandle.dispose();
            session.root.unmount();
        };

        const lease = acquireCanvasApp(canvas, {
            deviceTypes: initial.deviceTypes,
            graphicsDeviceOptions: initial.graphicsDeviceOptions,
            createDevice: initial.createDevice,
            physics: initial.physics,
            manageMaxPixelRatio: false,
            beforeAppDestroy: disposeSession
        });

        lease.ready.then(
            (app) => {
                if (cancelled) {
                    return;
                }

                const { props: current, Bridge: currentBridge } = latestRef.current;
                const mode = current.frameloop ?? 'always';

                const root = createRoot(app, {
                    frameloop: mode,
                    strictMode: isStrictBridge(currentBridge),
                    physics: new PhysicsTransaction(app),
                    pointer: new PointerManager(app, canvas),
                    onUncaughtError: (error) => {
                        const { onError } = latestRef.current.props;
                        if (onError) {
                            onError(error);
                        } else {
                            setSceneError({ error });
                        }
                    }
                });

                if (current.physics) {
                    root.store.setState({ physicsReady: true });
                }

                const dprHandle = attachMaxPixelRatio(app, current.maxPixelRatio, (dpr) => {
                    root.store.setState({ dpr });
                    root.container.scheduler.invalidate(1);
                });

                let resizeObserver: ResizeObserver | null = null;
                if (typeof ResizeObserver === 'function') {
                    resizeObserver = new ResizeObserver(() => {
                        // Not `resizeCanvas()`: it ignores its arguments and fits the canvas to the window
                        app.updateCanvasSize();
                        root.store.setState({ size: { width: canvas.clientWidth, height: canvas.clientHeight } });
                    });
                    resizeObserver.observe(canvas);
                }

                session = { app, root, dprHandle, resizeObserver, rendered: null, disposed: false };
                renderScene(session, overlayStore, currentBridge, onPending, current.children);

                if (!startedApps.has(app) && typeof app.start === 'function') {
                    startedApps.add(app);
                    app.start();
                } else if (mode === 'always') {
                    const internalApp = app as { frameRequestId?: number | null; requestAnimationFrame?: () => void };
                    if (internalApp.frameRequestId == null && typeof internalApp.requestAnimationFrame === 'function') {
                        internalApp.requestAnimationFrame();
                    }
                }

                sessionRef.current = session;
                setSessionVersion((v) => v + 1);
                current.onReady?.(app);
            },
            (err: unknown) => {
                if (cancelled) {
                    return;
                }
                const { onError } = latestRef.current.props;
                if (onError) {
                    onError(err);
                } else {
                    console.error(err);
                }
            }
        );

        return () => {
            cancelled = true;
            onPending(false);
            disposeSession();
            if (sessionRef.current === session) {
                sessionRef.current = null;
            }
            lease.release();
        };
    }, [canvas, configKey, overlayStore, onPending]);

    useEffect(() => {
        const session = sessionRef.current;
        if (session && !session.disposed) {
            renderScene(session, overlayStore, Bridge, onPending, children);
        }
    }, [sessionVersion, overlayStore, Bridge, onPending, children]);

    useEffect(() => {
        const session = sessionRef.current;
        if (session && !session.disposed) {
            session.root.container.scheduler.setMode(frameloop);
            session.root.store.setState({ frameloop });
        }
    }, [sessionVersion, frameloop]);

    useEffect(() => {
        const session = sessionRef.current;
        if (session && !session.disposed) {
            session.dprHandle.update(maxPixelRatio);
        }
    }, [sessionVersion, maxPixelRatio]);

    if (sceneError) {
        throw sceneError.error;
    }

    return null;
}
