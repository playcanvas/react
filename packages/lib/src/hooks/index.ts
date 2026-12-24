import type { AppBase } from 'playcanvas';

import { useUpdate } from '../runtime/frame-loop.ts';
import { useStore } from '../runtime/store.ts';
import type { AppStoreState } from '../runtime/store.ts';

import { useResource } from './use-resource.ts';

const selectApp = (s: AppStoreState): AppBase => s.app;
const selectInvalidate = (s: AppStoreState): ((frames?: number) => void) => s.invalidate;
const selectAdvance = (s: AppStoreState): ((dt: number, shouldRender?: boolean) => void) => s.advance;

/**
 * Returns the active PlayCanvas `AppBase` instance for the enclosing root.
 */
export function useApp(): AppBase {
    return useStore(selectApp);
}

/**
 * Returns the demand-rendering `invalidate(frames?)` function for the enclosing root.
 */
export function useInvalidate(): (frames?: number) => void {
    return useStore(selectInvalidate);
}

/**
 * Returns the deterministic manual stepping `advance(dt, shouldRender?)` function.
 */
export function useAdvance(): (dt: number, shouldRender?: boolean) => void {
    return useStore(selectAdvance);
}

export { useResource, useUpdate };
