import { useContext, useId, useLayoutEffect, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { OverlayStoreContext } from './overlay-store.ts';
import type { OverlayEntry, OverlayStore } from './overlay-store.ts';

const EMPTY: readonly OverlayEntry[] = Object.freeze([]);
const getServerSnapshot = (): readonly OverlayEntry[] => EMPTY;

export interface OverlayHostProps {
    store: OverlayStore;
    container?: HTMLElement | null;
}

/** Renders `<DomPortal>` children in `<Application>`'s own `react-dom` tree. */
export function OverlayHost({ store, container }: OverlayHostProps): ReactNode {
    const entries = useSyncExternalStore(store.subscribe, store.getSnapshot, getServerSnapshot);
    return entries.map(({ id, target, children }) => {
        const el = target ?? container;
        return el ? createPortal(children, el, id) : null;
    });
}

export interface DomPortalProps {
    target?: Element | null;
    children?: ReactNode;
}

/**
 * Renders DOM from inside the PlayCanvas tree into `<Application>`'s overlay layer (or a custom
 * `target`). No-ops in headless `createRoot`.
 */
export function DomPortal({ target, children }: DomPortalProps): null {
    const store = useContext(OverlayStoreContext);
    const id = useId();

    useLayoutEffect(() => {
        store?.upsert({ id, target, children });
    }, [store, id, target, children]);

    useLayoutEffect(() => () => store?.remove(id), [store, id]);

    return null;
}
