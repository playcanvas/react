import { createContext } from 'react';
import type { CSSProperties, Context, ReactNode } from 'react';

export interface OverlayEntry {
    id: string;
    children: ReactNode;
    target?: Element | null;
    wrapperClassName?: string;
    wrapperStyle?: CSSProperties;
    onSlotRef?: (el: HTMLDivElement | null) => void;
}

export interface OverlayStore {
    upsert: (entry: OverlayEntry) => void;
    remove: (id: string) => void;
    getSnapshot: () => readonly OverlayEntry[];
    subscribe: (listener: () => void) => () => void;
}

const EMPTY_SNAPSHOT: readonly OverlayEntry[] = Object.freeze([]);

function entriesEqual(a: OverlayEntry, b: OverlayEntry): boolean {
    return (
        Object.is(a.children, b.children) &&
        Object.is(a.target, b.target) &&
        Object.is(a.wrapperClassName, b.wrapperClassName) &&
        Object.is(a.wrapperStyle, b.wrapperStyle) &&
        Object.is(a.onSlotRef, b.onSlotRef)
    );
}

/**
 * Creates a minimal external store backing single-tree DOM overlays (`<Html>` and `<DomPortal>`).
 * Returns a cached frozen snapshot array so `useSyncExternalStore` never triggers redundant re-renders.
 */
export function createOverlayStore(): OverlayStore {
    const entries = new Map<string, OverlayEntry>();
    const listeners = new Set<() => void>();
    let snapshot: readonly OverlayEntry[] = EMPTY_SNAPSHOT;

    const notify = (): void => {
        snapshot = entries.size === 0 ? EMPTY_SNAPSHOT : Object.freeze(Array.from(entries.values()));
        listeners.forEach((listener) => {
            listener();
        });
    };

    return {
        upsert(entry: OverlayEntry): void {
            const existing = entries.get(entry.id);
            if (existing && entriesEqual(existing, entry)) {
                return;
            }
            entries.set(entry.id, entry);
            notify();
        },
        remove(id: string): void {
            if (!entries.has(id)) {
                return;
            }
            entries.delete(id);
            notify();
        },
        getSnapshot(): readonly OverlayEntry[] {
            return snapshot;
        },
        subscribe(listener: () => void): () => void {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        }
    };
}

const OVERLAY_STORE_CONTEXT_SYMBOL = Symbol.for('@playcanvas/react.overlayStore');

type GlobalWithOverlayStoreContext = typeof globalThis & {
    [OVERLAY_STORE_CONTEXT_SYMBOL]?: Context<OverlayStore | null>;
};

function getOrCreateOverlayStoreContext(): Context<OverlayStore | null> {
    const g = globalThis as GlobalWithOverlayStoreContext;
    if (!g[OVERLAY_STORE_CONTEXT_SYMBOL]) {
        g[OVERLAY_STORE_CONTEXT_SYMBOL] = createContext<OverlayStore | null>(null);
        g[OVERLAY_STORE_CONTEXT_SYMBOL].displayName = 'PlayCanvasOverlayStoreContext';
    }
    return g[OVERLAY_STORE_CONTEXT_SYMBOL];
}

/**
 * Provides the active `OverlayStore` to `<Html>` and `<DomPortal>` inside `<Application>`.
 * Defaults to `null` in headless `createRoot` so DOM overlay components gracefully no-op.
 */
export const OverlayStoreContext: Context<OverlayStore | null> = getOrCreateOverlayStoreContext();
