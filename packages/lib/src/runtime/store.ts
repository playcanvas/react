import type { AppBase } from 'playcanvas';
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import type { Context } from 'react';

import type { FrameloopMode } from './types.ts';

export interface AppStoreState {
    readonly app: AppBase;
    readonly frameloop: FrameloopMode;
    readonly invalidate: (frames?: number) => void;
    readonly advance: (dt: number, shouldRender?: boolean) => void;
    readonly size: { readonly width: number; readonly height: number };
    readonly dpr: number;
    readonly physicsReady: boolean;
    readonly loadingProgress: number;
}

export type StoreListener = () => void;

export interface AppStore {
    getState: () => AppStoreState;
    setState: (partial: Partial<AppStoreState> | ((prev: AppStoreState) => Partial<AppStoreState>)) => void;
    subscribe: (listener: StoreListener) => () => void;
}

export function createAppStore(initial: AppStoreState): AppStore {
    let state: AppStoreState = initial;
    const listeners = new Set<StoreListener>();

    return {
        getState() {
            return state;
        },
        setState(partial) {
            const nextPatch = typeof partial === 'function' ? partial(state) : partial;
            if (!nextPatch) return;

            let changed = false;
            const keys = Object.keys(nextPatch) as (keyof AppStoreState)[];
            for (let i = 0; i < keys.length; i++) {
                const key = keys[i];
                if (!Object.is(state[key], nextPatch[key])) {
                    changed = true;
                    break;
                }
            }
            if (!changed) return;

            state = { ...state, ...nextPatch };
            listeners.forEach((listener) => {
                listener();
            });
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        }
    };
}

const STORE_CONTEXT_SYMBOL = Symbol.for('@playcanvas/react.store');

type GlobalWithStoreContext = typeof globalThis & {
    [STORE_CONTEXT_SYMBOL]?: Context<AppStore | null>;
};

function getOrCreateStoreContext(): Context<AppStore | null> {
    const g = globalThis as GlobalWithStoreContext;
    if (!g[STORE_CONTEXT_SYMBOL]) {
        g[STORE_CONTEXT_SYMBOL] = createContext<AppStore | null>(null);
        g[STORE_CONTEXT_SYMBOL].displayName = 'PlayCanvasStoreContext';
    }
    return g[STORE_CONTEXT_SYMBOL];
}

/**
 * Holds ONLY the immutable AppStore reference — zero context re-renders on store updates.
 */
export const StoreContext: Context<AppStore | null> = getOrCreateStoreContext();

export function useStoreApi(): AppStore {
    const store = useContext(StoreContext);
    if (!store) {
        throw new Error(
            '@playcanvas/react: useStore must be used inside a PlayCanvas root (<Application>, <AppBase>, or createRoot).'
        );
    }
    return store;
}

function createSelectorSnapshot<T>(
    store: AppStore,
    selector: (state: AppStoreState) => T,
    equalityFn: (a: T, b: T) => boolean
): () => T {
    let hasValue = false;
    let lastState: AppStoreState | undefined;
    let lastSelected: T;
    return () => {
        const nextState = store.getState();
        if (hasValue && Object.is(lastState, nextState)) {
            return lastSelected;
        }
        const nextSelected = selector(nextState);
        if (hasValue && equalityFn(lastSelected, nextSelected)) {
            lastState = nextState;
            return lastSelected;
        }
        hasValue = true;
        lastState = nextState;
        lastSelected = nextSelected;
        return nextSelected;
    };
}

export function useStore<T>(selector: (state: AppStoreState) => T, equalityFn: (a: T, b: T) => boolean = Object.is): T {
    const store = useStoreApi();
    const getSnapshot = useMemo(
        () => createSelectorSnapshot(store, selector, equalityFn),
        [store, selector, equalityFn]
    );

    return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}
