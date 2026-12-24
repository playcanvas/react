import type { AppBase } from 'playcanvas';
import { useLayoutEffect, useRef, useState } from 'react';

import { getDeviceTracker } from '../runtime/device-tracker.ts';
import { useStore } from '../runtime/store.ts';
import type { AppStoreState } from '../runtime/store.ts';
import type { DisposableResource } from '../runtime/types.ts';

const selectApp = (s: AppStoreState): AppBase => s.app;

interface ResourceState<T> {
    readonly app: AppBase;
    readonly deps: readonly unknown[];
    readonly value: T;
}

interface ResourceLifecycle {
    pendingDispose: boolean;
    disposed: boolean;
    untrack: (() => void) | null;
}

// Stored out-of-band so the `ResourceState` object held in React state stays strictly immutable.
const lifecycles = new WeakMap<object, ResourceLifecycle>();

function getLifecycle(state: object): ResourceLifecycle {
    let entry = lifecycles.get(state);
    if (!entry) {
        entry = { pendingDispose: false, disposed: false, untrack: null };
        lifecycles.set(state, entry);
    }
    return entry;
}

function depsEqual(a: readonly unknown[], b: readonly unknown[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (!Object.is(a[i], b[i])) return false;
    }
    return true;
}

function isDisposable(value: unknown): value is DisposableResource {
    return (
        typeof value === 'object' && value !== null && typeof (value as { destroy?: unknown }).destroy === 'function'
    );
}

function createResourceState<T>(app: AppBase, deps: readonly unknown[], create: (app: AppBase) => T): ResourceState<T> {
    return {
        app,
        deps,
        value: create(app)
    };
}

/**
 * Creates and manages an imperative PlayCanvas resource (such as procedural `Sprite`s,
 * `Texture`s, or `Mesh`es) with React StrictMode, `<Activity>`, and `graphicsDevice`
 * teardown safety.
 *
 * Recreates the resource whenever `app` or any value in `deps` changes, disposing the
 * previous instance automatically. When `dispose` is omitted and the resource exposes a
 * `destroy()` method, `resource.destroy()` is called on cleanup and device teardown.
 */
export function useResource<T>(
    create: (app: AppBase) => T,
    deps: readonly unknown[],
    dispose?: (resource: T) => void
): T {
    const app = useStore(selectApp);
    const [state, setState] = useState<ResourceState<T>>(() => createResourceState(app, deps, create));

    let current = state;
    if (current.app !== app || !depsEqual(current.deps, deps)) {
        current = createResourceState(app, deps, create);
        setState(current);
    }

    const latestRef = useRef({ create, deps, dispose });
    useLayoutEffect(() => {
        latestRef.current = { create, deps, dispose };
    });

    useLayoutEffect(() => {
        const life = getLifecycle(current);
        if (life.disposed) {
            // Re-allocate after returning from React 19 <Activity mode="hidden">
            setState(createResourceState(app, latestRef.current.deps, latestRef.current.create));
            return;
        }

        // Cancel deferred disposal scheduled by StrictMode's simulated unmount
        life.pendingDispose = false;

        const destroyOnce = (): void => {
            if (life.disposed) return;
            life.disposed = true;
            const untrack = life.untrack;
            life.untrack = null;
            untrack?.();
            const customDispose = latestRef.current.dispose;
            if (customDispose) {
                customDispose(current.value);
            } else if (isDisposable(current.value)) {
                current.value.destroy();
            }
        };

        if (!life.untrack) {
            const tracker = getDeviceTracker(current.app);
            if (!latestRef.current.dispose && isDisposable(current.value)) {
                life.untrack = tracker.track(current.value);
            } else {
                life.untrack = tracker.track({ destroy: destroyOnce });
            }
        }

        return () => {
            life.pendingDispose = true;
            queueMicrotask(() => {
                if (!life.pendingDispose || life.disposed) return;
                destroyOnce();
            });
        };
    }, [app, current]);

    return current.value;
}
