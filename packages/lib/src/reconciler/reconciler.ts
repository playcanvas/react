import type { Script } from 'playcanvas';
import { createContext } from 'react';
import Reconciler from 'react-reconciler';
import {
    ContinuousEventPriority,
    DefaultEventPriority,
    DiscreteEventPriority,
    NoEventPriority
} from 'react-reconciler/constants.js';

import type { HostNode, HostType, RenderContainer } from './host-types.ts';
import { HOST_ENTITY, HOST_SCRIPT } from './host-types.ts';
import { mountSubtree } from './mount.ts';
import { countMountedScriptsBefore, createHostNode, findNearestEntityNode, insertEntityIntoParent } from './node.ts';
import { unmountSubtree } from './unmount.ts';
import { setHidden, updateNode } from './update.ts';

const PKG_VERSION = '1.0.0-alpha.0';

const noop = (): void => undefined;

let currentUpdatePriority: number = NoEventPriority;

/**
 * Runs a callback with the specified react-reconciler event priority active.
 */
export function runWithPriority<T>(priority: number, fn: () => T): T {
    const prev = currentUpdatePriority;
    currentUpdatePriority = priority;
    try {
        return fn();
    } finally {
        currentUpdatePriority = prev;
    }
}

// Only commit hooks reach here. appendInitialChild builds the detached tree during render.
function placeChild(parent: HostNode, child: HostNode, before: HostNode | null = null): void {
    if (child.parent) {
        const siblings = child.parent.children;
        const index = siblings.indexOf(child);
        if (index !== -1) siblings.splice(index, 1);
    }
    const index = before ? parent.children.indexOf(before) : -1;
    if (index === -1) parent.children.push(child);
    else parent.children.splice(index, 0, child);
    child.parent = parent;

    const { container } = parent;
    if (!parent.mounted || !container) return;
    if (!child.mounted) {
        mountSubtree(child, parent, container, before);
        return;
    }

    if (child.kind === HOST_ENTITY && child.owned && child.target && parent.kind === HOST_ENTITY && parent.target) {
        insertEntityIntoParent(child, parent.target, parent, before);
        container.mutatedInCommit = true;
    } else if (child.kind === HOST_SCRIPT && !child.orphaned && child.scriptClass && child.target) {
        const owner = findNearestEntityNode(parent);
        if (owner?.target?.script) {
            owner.target.script.move(
                child.scriptClass as unknown as typeof Script,
                countMountedScriptsBefore(owner, child)
            );
            container.mutatedInCommit = true;
        }
    }
}

function removeChildNode(parent: HostNode, child: HostNode): void {
    const idx = parent.children.indexOf(child);
    if (idx !== -1) {
        parent.children.splice(idx, 1);
    }

    const container = child.container ?? parent.container;
    if (child.mounted && container) {
        unmountSubtree(child, container);
    } else {
        child.parent = null;
        child.container = null;
    }
}

type TimeoutHandle = ReturnType<typeof setTimeout>;

const HostTransitionContext = createContext<null>(null);
const ROOT_HOST_CONTEXT: Record<string, never> = Object.freeze({});

const hostConfig: Reconciler.HostConfig<
    HostType,
    Record<string, unknown>,
    RenderContainer,
    HostNode,
    never,
    never,
    never,
    never,
    never,
    unknown,
    Record<string, never>,
    never,
    TimeoutHandle,
    -1,
    null,
    null,
    null,
    never,
    never,
    never,
    null,
    null,
    object
> = {
    // Modes
    supportsMutation: true,
    supportsPersistence: false,
    supportsHydration: false,
    isPrimaryRenderer: false,
    supportsMicrotasks: true,
    scheduleMicrotask:
        typeof queueMicrotask === 'function'
            ? queueMicrotask
            : (cb) => {
                  Promise.resolve().then(cb);
              },
    scheduleTimeout: setTimeout,
    cancelTimeout: clearTimeout,
    noTimeout: -1,

    // Renderer metadata
    rendererPackageName: '@playcanvas/react',
    rendererVersion: PKG_VERSION,
    extraDevToolsConfig: null,
    NotPendingTransition: null,
    HostTransitionContext,

    bindToConsole(methodName, args) {
        const fn = (console as unknown as Record<string, ((...a: unknown[]) => unknown) | undefined>)[methodName];
        if (typeof fn === 'function') {
            return fn.bind(console, ...args);
        }
        return noop;
    },

    // Priority tracking
    setCurrentUpdatePriority(newPriority) {
        currentUpdatePriority = newPriority;
    },

    getCurrentUpdatePriority() {
        return currentUpdatePriority;
    },

    resolveUpdatePriority() {
        if (currentUpdatePriority !== NoEventPriority) {
            return currentUpdatePriority;
        }
        const currentEvent =
            typeof window !== 'undefined' ? (window as Window & { event?: { type?: string } }).event : undefined;
        if (currentEvent && typeof currentEvent.type === 'string') {
            switch (currentEvent.type) {
                case 'click':
                case 'dblclick':
                case 'pointerdown':
                case 'pointerup':
                case 'mousedown':
                case 'mouseup':
                case 'keydown':
                case 'keyup':
                case 'input':
                case 'change':
                case 'submit':
                    return DiscreteEventPriority;
                case 'pointermove':
                case 'mousemove':
                case 'wheel':
                case 'scroll':
                case 'drag':
                case 'touchmove':
                    return ContinuousEventPriority;
            }
        }
        return DefaultEventPriority;
    },

    // Render phase (100% pure JS — zero PlayCanvas calls)
    getRootHostContext() {
        return ROOT_HOST_CONTEXT;
    },

    getChildHostContext(parentHostContext) {
        return parentHostContext;
    },

    getPublicInstance(instance) {
        return instance.target;
    },

    shouldSetTextContent() {
        return false;
    },

    createInstance(type, props) {
        return createHostNode(type, props);
    },

    createTextInstance(text) {
        throw new Error(
            `@playcanvas/react: Raw text ("${text}") is not allowed inside a PlayCanvas scene tree. ` +
                `Use <Element type="text" text="..." /> for 2D/3D UI text or <DomPortal> for DOM.`
        );
    },

    appendInitialChild(parentInstance, child) {
        child.parent = parentInstance;
        parentInstance.children.push(child);
    },

    finalizeInitialChildren() {
        return false;
    },

    // Commit phase
    prepareForCommit(container) {
        container.inCommit = true;
        container.mutatedInCommit = false;
        return null;
    },

    resetAfterCommit(container) {
        // React calls this outside its own error handling: an error that escaped would leave the
        // reconciler unable to commit again, in any root. So one is reported once the work is done.
        const attempt = (work: () => void): void => {
            try {
                work();
            } catch (error) {
                queueMicrotask(() => container.reportError(error));
            }
        };

        // 1. Flush topological physics teardown & creation
        attempt(() => container.physics?.flush());

        // 2. Flush dirty GPU resources (e.g. batched material.update())
        const dirtyResources = Array.from(container.dirtyResources);
        container.dirtyResources.clear();
        for (const node of dirtyResources) {
            node.dirty = false;
            if (node.mounted && node.target !== null && node.afterUpdate) {
                attempt(() => node.afterUpdate!(node.target));
            }
        }

        // 3. Activate newly mounted owned roots/components/scripts that were not hidden by <Activity>
        const pending = container.pendingActivations.splice(0, container.pendingActivations.length);
        for (const node of pending) {
            if (!node.mounted || !node.target || node.hiddenByActivity) {
                continue;
            }
            const active = node.kind === 'pc-entity' ? !container.destroyedEntities.has(node.target) : !node.orphaned;
            if (active) {
                attempt(() => {
                    (node.target as { enabled: boolean }).enabled = node.userEnabled;
                });
            }
        }

        // 4. Wake demand scheduler ONLY when this commit actually mutated the engine
        container.inCommit = false;
        if (container.mutatedInCommit) {
            container.mutatedInCommit = false;
            container.scheduler.invalidate(1);
        }
    },

    preparePortalMount(container) {
        container.rootNode.mounted = true;
    },

    // Mutation methods (main root & portal containers share the exact same RenderContainer shape)
    appendChild(parentInstance, child) {
        placeChild(parentInstance, child);
    },

    appendChildToContainer(container, child) {
        placeChild(container.rootNode, child);
    },

    insertBefore(parentInstance, child, beforeChild) {
        placeChild(parentInstance, child, beforeChild);
    },

    insertInContainerBefore(container, child, beforeChild) {
        placeChild(container.rootNode, child, beforeChild);
    },

    removeChild(parentInstance, child) {
        removeChildNode(parentInstance, child);
    },

    removeChildFromContainer(container, child) {
        removeChildNode(container.rootNode, child);
    },

    clearContainer(container) {
        const children = container.rootNode.children;
        while (children.length > 0) {
            const child = children.pop()!;
            if (child.mounted) {
                unmountSubtree(child, container);
            } else {
                child.parent = null;
                child.container = null;
            }
        }
    },

    commitUpdate(instance, _type, prevProps, nextProps) {
        updateNode(instance, prevProps, nextProps);
    },

    commitMount: noop,
    resetTextContent: noop,
    commitTextUpdate: noop,

    hideInstance(instance) {
        setHidden(instance, true);
    },

    unhideInstance(instance, props) {
        setHidden(instance, false, props);
    },

    hideTextInstance: noop,
    unhideTextInstance: noop,

    // Focus / scope / cleanup hooks
    getInstanceFromNode() {
        return null;
    },

    beforeActiveInstanceBlur: noop,
    afterActiveInstanceBlur: noop,
    prepareScopeUpdate: noop,

    getInstanceFromScope() {
        return null;
    },

    detachDeletedInstance: noop,

    // React 19.2 / 19.3 commit suspension, scheduler & form stubs
    maySuspendCommit() {
        return false;
    },

    maySuspendCommitOnUpdate() {
        return false;
    },

    maySuspendCommitInSyncRender() {
        return false;
    },

    preloadInstance() {
        return true;
    },

    startSuspendingCommit() {
        return null;
    },

    suspendInstance: noop,
    suspendOnActiveViewTransition: noop,

    waitForCommitToBeReady() {
        return null;
    },

    getSuspendedCommitReason() {
        return null;
    },

    trackSchedulerEvent: noop,

    resolveEventType() {
        return null;
    },

    resolveEventTimeStamp() {
        return -1.1;
    },

    shouldAttemptEagerTransition() {
        return false;
    },

    requestPostPaintCallback: noop,
    resetFormInstance: noop,

    // React 19.2 / 19.3 ViewTransition hooks
    createViewTransitionInstance() {
        return null;
    },

    applyViewTransitionName: noop,
    restoreViewTransitionName: noop,
    cancelViewTransitionName: noop,
    cancelRootViewTransitionName: noop,
    restoreRootViewTransitionName: noop,

    cloneRootViewTransitionContainer(rootContainer) {
        return rootContainer.rootNode;
    },

    removeRootViewTransitionClone: noop,

    measureInstance() {
        return null;
    },

    measureClonedInstance() {
        return null;
    },

    wasInstanceInViewport() {
        return true;
    },

    hasInstanceChanged() {
        return false;
    },

    hasInstanceAffectedParent() {
        return false;
    },

    startViewTransition(
        _suspendedState,
        _rootContainer,
        _transitionTypes,
        mutationCallback,
        layoutCallback,
        afterMutationCallback,
        spawnedWorkCallback,
        _passiveCallback,
        _errorCallback,
        _blockedCallback,
        finishedAnimation
    ) {
        mutationCallback();
        layoutCallback();
        afterMutationCallback();
        finishedAnimation?.();
        spawnedWorkCallback();
        return null;
    },

    stopViewTransition: noop,

    addViewTransitionFinishedListener(_transition, callback) {
        callback();
    },

    // React 19.2 / 19.3 FragmentInstance hooks
    createFragmentInstance() {
        return {};
    },

    updateFragmentInstanceFiber: noop,
    commitNewChildToFragmentInstance: noop,
    deleteChildFromFragmentInstance: noop
};

export const reconciler = Reconciler(hostConfig);

reconciler.injectIntoDevTools();

export function flushSync<R>(fn: () => R): R;
export function flushSync(): void;
export function flushSync<R>(fn?: () => R): R | void {
    if (fn) {
        return reconciler.flushSyncFromReconciler(fn);
    }
    reconciler.flushSyncFromReconciler();
}
