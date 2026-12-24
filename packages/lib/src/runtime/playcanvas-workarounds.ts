import type * as pc from 'playcanvas';

/**
 * Isolated workarounds for upstream PlayCanvas 2.24.x engine quirks.
 * Every helper here is tagged with `WORKAROUND(playcanvas)` so it can be
 * deleted cleanly once the corresponding upstream PlayCanvas fix lands.
 */

interface SpriteClipInternal {
    stop?: () => void;
    _destroy?: () => void;
}

/**
 * WORKAROUND(playcanvas): `SpriteComponent.removeClip(name)` does not stop or
 * destroy the clip's internal `AssetReference` listener and leaves `_currentClip`
 * pointing at the removed clip. Stop, destroy, clear `_currentClip`, then remove.
 */
export function workaroundRemoveSpriteClip(component: pc.SpriteComponent, name: string): void {
    const clip = component.clip(name) as SpriteClipInternal | null | undefined;
    if (clip) {
        clip.stop?.();
        clip._destroy?.();
        const internal = component as unknown as { _currentClip?: unknown };
        if (internal._currentClip === clip) {
            internal._currentClip = null;
        }
    }
    component.removeClip(name);
}

/**
 * WORKAROUND(playcanvas): `SoundSlot.set asset(null)` unsubscribes `add:${id}`
 * and `remove`, but omits `oldAsset.off('load', slot._onAssetLoad, slot)`,
 * leaking the slot on pending unloaded assets after swap or unmount.
 */
export function workaroundDetachSoundSlotAssetListener(slot: pc.SoundSlot, parent: pc.SoundComponent): void {
    const prevId = slot.asset;
    if (prevId == null) {
        return;
    }
    const oldAsset = parent.system?.app?.assets?.get(prevId);
    const onAssetLoad = (slot as unknown as { _onAssetLoad?: (...args: unknown[]) => void })._onAssetLoad;
    if (oldAsset && typeof onAssetLoad === 'function') {
        oldAsset.off('load', onAssetLoad, slot);
    }
}

/**
 * WORKAROUND(playcanvas): `AnimController.removeNodeAnimations(name)` empties
 * `state.animations = []` without deleting the auto-created state from
 * `_states` / `_stateNames`, making `AnimState.playable` (and `AnimComponent.playable`)
 * permanently `false`. Prune emptied states so remaining sibling clips stay playable.
 */
export function workaroundRemoveAnimNodeState(layer: pc.AnimComponentLayer, clipName: string): void {
    layer.removeNodeAnimations(clipName);
    const internal = layer as unknown as {
        _controller?: {
            _states?: Record<string, { animations?: unknown[] }>;
            _stateNames?: string[];
            _activeStateName?: string;
        };
    };
    const controller = internal._controller;
    const states = controller?._states;
    const state = states?.[clipName];
    if (controller && states && state && Array.isArray(state.animations) && state.animations.length === 0) {
        delete states[clipName];
        if (Array.isArray(controller._stateNames)) {
            const idx = controller._stateNames.indexOf(clipName);
            if (idx !== -1) {
                controller._stateNames.splice(idx, 1);
            }
        }
        if (controller._activeStateName === clipName) {
            controller._activeStateName = 'START';
        }
    }
}

/**
 * WORKAROUND(playcanvas): `AnimComponentLayer.assignAnimation()` updates `AnimState`
 * metadata but does not propagate `speed` / `loop` onto an already-playing `AnimClip`
 * in `animEvaluator` until the next state transition.
 */
export function workaroundSyncActiveAnimClip(
    layer: pc.AnimComponentLayer,
    clipName: string,
    speed: number,
    loop: boolean
): void {
    const internal = layer as unknown as {
        _controller?: {
            _animEvaluator?: {
                _clips?: { name?: string; speed?: number; loop?: boolean }[];
            };
        };
    };
    const clips = internal._controller?._animEvaluator?._clips;
    if (!Array.isArray(clips)) {
        return;
    }
    for (let i = 0; i < clips.length; i++) {
        const clip = clips[i];
        if (clip && clip.name === clipName) {
            clip.speed = speed;
            clip.loop = loop;
        }
    }
}

/**
 * WORKAROUND(playcanvas): `AnimComponent` has no `removeLayer(name)` method in 2.24.x.
 * Use `removeLayer` if a future PlayCanvas version adds it; otherwise reset the layer,
 * splice `_layers`, rebuild `_layerIndices` + binder `layerIndex`, and rebind.
 */
export function workaroundRemoveAnimLayer(anim: pc.AnimComponent, layer: pc.AnimComponentLayer): void {
    const internalAnim = anim as unknown as {
        removeLayer?: (name: string) => void;
        _layers?: pc.AnimComponentLayer[];
        _layerIndices?: Record<string, number>;
    };
    if (typeof internalAnim.removeLayer === 'function') {
        internalAnim.removeLayer(layer.name);
        return;
    }
    if (!Array.isArray(internalAnim._layers)) {
        return;
    }
    layer.reset();
    const idx = internalAnim._layers.indexOf(layer);
    if (idx === -1) {
        return;
    }
    internalAnim._layers.splice(idx, 1);
    const nextIndices: Record<string, number> = {};
    for (let i = 0; i < internalAnim._layers.length; i++) {
        const remaining = internalAnim._layers[i];
        nextIndices[remaining.name] = i;
        const internalLayer = remaining as unknown as {
            _controller?: { _animEvaluator?: { _binder?: { layerIndex?: number } } };
        };
        if (internalLayer._controller?._animEvaluator?._binder) {
            internalLayer._controller._animEvaluator._binder.layerIndex = i;
        }
    }
    internalAnim._layerIndices = nextIndices;
    anim.rebind();
}
