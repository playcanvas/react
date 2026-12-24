import type { AppBase, Entity, GraphNode } from 'playcanvas';
import { createElement } from 'react';
import type { ReactNode, ReactPortal } from 'react';
import { ConcurrentRoot } from 'react-reconciler/constants.js';

import { IS_DEV, warnOnce } from '../props/env.ts';
import { getDeviceTracker } from '../runtime/device-tracker.ts';
import { PhysicsTransaction, configurePhysicsSystem } from '../runtime/physics.ts';
import type { PhysicsConfig } from '../runtime/physics.ts';
import { PointerManager } from '../runtime/pointer.ts';
import { FrameScheduler } from '../runtime/scheduler.ts';
import { createAppStore, StoreContext } from '../runtime/store.ts';
import type { FrameloopMode } from '../runtime/types.ts';

import type {
    InternalPlayCanvasRoot,
    PhysicsQueueLike,
    PlayCanvasRoot,
    PointerRegistryLike,
    RenderContainer
} from './host-types.ts';
import { createEntityNode } from './node.ts';
import { flushSync as reconcilerFlushSync, reconciler } from './reconciler.ts';

export interface RootErrorInfo {
    componentStack?: string | null;
}

export interface RootCaughtErrorInfo extends RootErrorInfo {
    errorBoundary?: unknown;
}

export interface CreateRootPointerOptions {
    canvas: HTMLCanvasElement;
}

export interface CreateRootOptions {
    frameloop?: FrameloopMode;
    strictMode?: boolean;
    /** Enables and configures physics on `app.systems.rigidbody` (call `loadAmmo()` beforehand). */
    physics?: PhysicsConfig;
    /** Enables 3D/UI pointer events on `canvas`, or `true` to use `app.graphicsDevice.canvas`. */
    pointer?: boolean | CreateRootPointerOptions;
    pauseWhenHidden?: boolean;
    attachInputListeners?: boolean;
    onUncaughtError?: (error: unknown, errorInfo: RootErrorInfo) => void;
    onCaughtError?: (error: unknown, errorInfo: RootCaughtErrorInfo) => void;
    onRecoverableError?: (error: unknown, errorInfo: RootErrorInfo) => void;
}

export interface InternalCreateRootOptions extends Omit<CreateRootOptions, 'physics' | 'pointer'> {
    physics?: PhysicsConfig | PhysicsQueueLike | null;
    pointer?: boolean | CreateRootPointerOptions | PointerRegistryLike | null;
}

const noop = (): void => undefined;

const containerByApp = new WeakMap<AppBase, RenderContainer>();
const containerByRootEntity = new WeakMap<GraphNode, RenderContainer>();
const portalContainers = new WeakMap<Entity, RenderContainer>();

function isPhysicsQueueLike(value: unknown): value is PhysicsQueueLike {
    return typeof value === 'object' && value !== null && 'enqueueAdd' in value && 'flush' in value;
}

function isPointerRegistryLike(value: unknown): value is PointerRegistryLike {
    return typeof value === 'object' && value !== null && 'registerEntity' in value && 'unregisterEntity' in value;
}

function resolvePointer(app: AppBase, pointer: InternalCreateRootOptions['pointer']): PointerRegistryLike | null {
    if (!pointer) {
        return null;
    }
    if (isPointerRegistryLike(pointer)) {
        return pointer;
    }
    if (pointer === true) {
        const canvas = (app.graphicsDevice as { canvas?: EventTarget } | null)?.canvas;
        if (canvas && typeof canvas.addEventListener === 'function') {
            return new PointerManager(app, canvas);
        }
        return null;
    }
    if (typeof pointer === 'object' && 'canvas' in pointer && pointer.canvas) {
        return new PointerManager(app, pointer.canvas);
    }
    return null;
}

function resolvePhysics(app: AppBase, physics: InternalCreateRootOptions['physics']): PhysicsQueueLike | null {
    if (physics === null) {
        return null;
    }
    if (isPhysicsQueueLike(physics)) {
        return physics;
    }
    if (physics) {
        configurePhysicsSystem(app, physics);
    }
    return new PhysicsTransaction(app);
}

/**
 * Returns the active RenderContainer registered for an AppBase, if any.
 */
export function getContainerForApp(app: AppBase): RenderContainer | undefined {
    return containerByApp.get(app);
}

/**
 * Internal root constructor that also exposes `container` and `store` to `<Application>` and tests.
 */
export function createInternalRoot(app: AppBase, options: InternalCreateRootOptions = {}): InternalPlayCanvasRoot {
    const frameloop: FrameloopMode = options.frameloop ?? 'always';
    const scheduler = new FrameScheduler(app, {
        mode: frameloop,
        pauseWhenHidden: options.pauseWhenHidden,
        attachInputListeners: options.attachInputListeners
    });
    const deviceTracker = getDeviceTracker(app);

    const physics = resolvePhysics(app, options.physics);
    const pointer = resolvePointer(app, options.pointer);

    const gd = app.graphicsDevice as {
        width?: number;
        height?: number;
        maxPixelRatio?: number;
        canvas?: { clientWidth?: number; clientHeight?: number };
    } | null;
    const width =
        typeof gd?.canvas?.clientWidth === 'number' && gd.canvas.clientWidth > 0
            ? gd.canvas.clientWidth
            : typeof gd?.width === 'number'
              ? gd.width
              : 0;
    const height =
        typeof gd?.canvas?.clientHeight === 'number' && gd.canvas.clientHeight > 0
            ? gd.canvas.clientHeight
            : typeof gd?.height === 'number'
              ? gd.height
              : 0;
    const dpr = typeof gd?.maxPixelRatio === 'number' ? gd.maxPixelRatio : 1;
    const rbSystem = app.systems?.rigidbody as { physicsWorld?: unknown } | undefined;
    const physicsReady = Boolean(rbSystem?.physicsWorld);

    const invalidate = (frames?: number): void => scheduler.invalidate(frames);
    const advance = (dt: number, shouldRender?: boolean): void => scheduler.advance(dt, shouldRender);

    const store = createAppStore({
        app,
        frameloop,
        invalidate,
        advance,
        size: { width, height },
        dpr,
        physicsReady,
        loadingProgress: 1
    });

    const onUncaughtError = options.onUncaughtError ?? reconciler.defaultOnUncaughtError;
    const onCaughtError = options.onCaughtError ?? reconciler.defaultOnCaughtError;
    const onRecoverableError = options.onRecoverableError ?? reconciler.defaultOnRecoverableError;

    const rootNode = createEntityNode({}, app.root);
    const container: RenderContainer = {
        app,
        rootEntity: app.root,
        rootNode,
        isPortal: false,
        scheduler,
        physics,
        pointer,
        deviceTracker,
        singletons: new Map(),
        pendingActivations: [],
        dirtyResources: new Set(),
        destroyedEntities: new WeakSet(),
        store,
        reportError: (error) => onUncaughtError(error, { componentStack: '' }),
        mutatedInCommit: false,
        inCommit: false
    };
    rootNode.container = container;

    containerByApp.set(app, container);
    containerByRootEntity.set(app.root, container);

    const fiberRoot = reconciler.createContainer(
        container,
        ConcurrentRoot,
        null,
        Boolean(options.strictMode),
        null,
        '',
        onUncaughtError,
        onCaughtError,
        onRecoverableError,
        noop,
        null
    );

    let hasMounted = false;
    let unmounted = false;

    return {
        app,
        container,
        store,
        invalidate,
        advance,
        render(element: ReactNode): void {
            if (unmounted) {
                if (IS_DEV) {
                    warnOnce(
                        'render-after-unmount',
                        '@playcanvas/react: Cannot call render() on a root that has already been unmounted.'
                    );
                }
                return;
            }

            const wrapped = createElement(StoreContext.Provider, { value: store }, element);
            if (!hasMounted) {
                hasMounted = true;
                reconciler.updateContainerSync(wrapped, fiberRoot, null, null);
                reconciler.flushSyncWork();
            } else {
                reconciler.updateContainer(wrapped, fiberRoot, null, null);
            }
        },
        unmount(): void {
            if (unmounted) {
                return;
            }
            unmounted = true;

            reconciler.updateContainerSync(null, fiberRoot, null, null);
            reconciler.flushSyncWork();

            container.pointer?.dispose?.();
            scheduler.dispose();

            if (containerByApp.get(app) === container) {
                containerByApp.delete(app);
            }
            if (containerByRootEntity.get(app.root) === container) {
                containerByRootEntity.delete(app.root);
            }
        }
    };
}

/**
 * Creates a PlayCanvas React root attached to an existing `AppBase`.
 */
export function createRoot(app: AppBase, options: CreateRootOptions = {}): PlayCanvasRoot {
    const internal = createInternalRoot(app, options);
    return {
        app: internal.app,
        render: internal.render,
        unmount: internal.unmount,
        invalidate: internal.invalidate,
        advance: internal.advance
    };
}

/**
 * Portals React 3D children into an existing PlayCanvas Entity.
 * Unmounting the portal removes only React-added children, leaving `targetEntity` intact.
 */
export function createPortal(children: ReactNode, targetEntity: Entity, key?: string | null): ReactPortal {
    const entityApp = (targetEntity as unknown as { _app?: AppBase })._app;
    const parentContainer =
        (entityApp ? containerByApp.get(entityApp) : undefined) ?? containerByRootEntity.get(targetEntity.root);

    if (!parentContainer) {
        throw new Error(
            `@playcanvas/react: createPortal target entity "${targetEntity.name}" is not associated with an active PlayCanvas root. ` +
                `Ensure the entity belongs to an AppBase mounted with createRoot() or <Application>.`
        );
    }

    let portalContainer = portalContainers.get(targetEntity);
    if (!portalContainer || portalContainer.scheduler !== parentContainer.scheduler) {
        const rootNode = createEntityNode({}, targetEntity);
        portalContainer = {
            ...parentContainer,
            rootEntity: targetEntity,
            rootNode,
            isPortal: true,
            // Queues are shared by reference. Forward the two scalar commit flags as well.
            get mutatedInCommit(): boolean {
                return parentContainer.mutatedInCommit;
            },
            set mutatedInCommit(value: boolean) {
                parentContainer.mutatedInCommit = value;
            },
            get inCommit(): boolean {
                return parentContainer.inCommit;
            },
            set inCommit(value: boolean) {
                parentContainer.inCommit = value;
            }
        };
        rootNode.container = portalContainer;
        portalContainers.set(targetEntity, portalContainer);
    }

    return reconciler.createPortal(children, portalContainer, null, key);
}

/**
 * Synchronously flushes pending PlayCanvas React state updates inside `fn`.
 * Wrapped locally so public `.d.ts` files never re-export from `./reconciler.ts` (avoiding `react-reconciler` type leaks).
 */
export function flushSync<R>(fn: () => R): R {
    return reconcilerFlushSync(fn);
}
