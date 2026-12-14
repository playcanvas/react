import type { AppBase } from 'playcanvas';

import { useAppEvent, useUpdate } from '../runtime/frame-loop.ts';
import { useStore, useStoreApi } from '../runtime/store.ts';
import type { AppStoreState } from '../runtime/store.ts';

const selectApp = (s: AppStoreState): AppBase => s.app;
const selectInvalidate = (s: AppStoreState): ((frames?: number) => void) => s.invalidate;
const selectAdvance = (s: AppStoreState): ((dt: number, shouldRender?: boolean) => void) => s.advance;
const selectPhysicsReady = (s: AppStoreState): boolean => s.physicsReady;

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

/**
 * Subscribes to whether the physics engine (Ammo) is initialized and ready.
 */
export function usePhysics(): boolean {
    return useStore(selectPhysicsReady);
}

export { useAppEvent, useStore, useStoreApi, useUpdate };
