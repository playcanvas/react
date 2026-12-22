import type { AppBase, Entity, GraphNode } from 'playcanvas';
import { createElement } from 'react';
import type { ReactNode, ReactPortal } from 'react';
import { ConcurrentRoot } from 'react-reconciler/constants.js';

import { IS_DEV, warnOnce } from '../props/env.ts';
import { getDeviceTracker } from '../runtime/device-tracker.ts';
import { PhysicsTransaction } from '../runtime/physics.ts';
import { FrameScheduler } from '../runtime/scheduler.ts';
import { createAppStore, StoreContext } from '../runtime/store.ts';
import type { FrameloopMode } from '../runtime/types.ts';

import { HOST_ENTITY } from './host-types.ts';
import type {
    EntityNode,
    PhysicsQueueLike,
    PlayCanvasRoot,
    PointerRegistryLike,
    RenderContainer
} from './host-types.ts';
import { flushSync as reconcilerFlushSync, reconciler } from './reconciler.ts';

export interface RootErrorInfo {
    componentStack?: string | null;
}

export interface RootCaughtErrorInfo extends RootErrorInfo {
    errorBoundary?: unknown;
}

export interface CreateRootOptions {
    frameloop?: FrameloopMode;
    strictMode?: boolean;
    physics?: PhysicsQueueLike | null;
    pointer?: PointerRegistryLike | null;
    pauseWhenHidden?: boolean;
    attachInputListeners?: boolean;
    onUncaughtError?: (error: unknown, errorInfo: RootErrorInfo) => void;
    onCaughtError?: (error: unknown, errorInfo: RootCaughtErrorInfo) => void;
    onRecoverableError?: (error: unknown, errorInfo: RootErrorInfo) => void;
}

const noop = (): void => undefined;

const containerByApp = new WeakMap<AppBase, RenderContainer>();
const containerByRootEntity = new WeakMap<GraphNode, RenderContainer>();
const portalContainers = new WeakMap<Entity, RenderContainer>();

function createAdoptedRootNode(entity: Entity): EntityNode {
    return {
        kind: HOST_ENTITY,
        descriptorKey: 'entity',
        target: entity,
        parent: null,
        children: [],
        props: {},
        mounted: true,
        container: null,
        defaults: null,
        hiddenByActivity: false,
        userEnabled: true,
        owned: false,
        componentOwners: new Map(),
        scriptOwners: new Map(),
        ownsScriptComponent: false,
        scriptRefCount: 0,
        pointerHandlers: null
    };
}

/**
 * Returns the active RenderContainer registered for an AppBase, if any.
 */
export function getContainerForApp(app: AppBase): RenderContainer | undefined {
    return containerByApp.get(app);
}

/**
 * Creates a headless PlayCanvas React root attached to an existing AppBase.
 */
export function createRoot(app: AppBase, options: CreateRootOptions = {}): PlayCanvasRoot {
    const frameloop: FrameloopMode = options.frameloop ?? 'always';
    const scheduler = new FrameScheduler(app, {
        mode: frameloop,
        pauseWhenHidden: options.pauseWhenHidden,
        attachInputListeners: options.attachInputListeners
    });
    const deviceTracker = getDeviceTracker(app);

    const gd = app.graphicsDevice as { width?: number; height?: number; maxPixelRatio?: number } | null;
    const width = typeof gd?.width === 'number' ? gd.width : 0;
    const height = typeof gd?.height === 'number' ? gd.height : 0;
    const dpr = typeof gd?.maxPixelRatio === 'number' ? gd.maxPixelRatio : 1;

    const store = createAppStore({
        app,
        frameloop,
        invalidate: (frames?: number) => scheduler.invalidate(frames),
        advance: (dt: number, shouldRender?: boolean) => scheduler.advance(dt, shouldRender),
        size: { width, height },
        dpr,
        physicsReady: false,
        loadingProgress: 1
    });

    const onUncaughtError = options.onUncaughtError ?? reconciler.defaultOnUncaughtError;
    const onCaughtError = options.onCaughtError ?? reconciler.defaultOnCaughtError;
    const onRecoverableError = options.onRecoverableError ?? reconciler.defaultOnRecoverableError;

    const rootNode = createAdoptedRootNode(app.root);
    const container: RenderContainer = {
        app,
        rootEntity: app.root,
        rootNode,
        isPortal: false,
        scheduler,
        physics: options.physics !== undefined ? options.physics : new PhysicsTransaction(app),
        pointer: options.pointer ?? null,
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
        const rootNode = createAdoptedRootNode(targetEntity);
        portalContainer = {
            app: parentContainer.app,
            rootEntity: targetEntity,
            rootNode,
            isPortal: true,
            scheduler: parentContainer.scheduler,
            physics: parentContainer.physics,
            pointer: parentContainer.pointer,
            deviceTracker: parentContainer.deviceTracker,
            singletons: parentContainer.singletons,
            pendingActivations: parentContainer.pendingActivations,
            dirtyResources: parentContainer.dirtyResources,
            destroyedEntities: parentContainer.destroyedEntities,
            store: parentContainer.store,
            reportError: parentContainer.reportError,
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
