import { AnimComponent, AnimComponentLayer, AnimTrack, Asset } from 'playcanvas';
import type * as pc from 'playcanvas';
import { createElement } from 'react';
import type { ReactNode, Ref } from 'react';

import { IS_DEV, warnOnce } from '../props/env.ts';
import { propValuesEqual } from '../props/equality.ts';
import { HOST_SUBITEM } from '../reconciler/host-types.ts';
import type { SubItemAdapter, SubItemNode } from '../reconciler/host-types.ts';
import {
    workaroundRemoveAnimLayer,
    workaroundRemoveAnimNodeState,
    workaroundSyncActiveAnimClip
} from '../runtime/playcanvas-workarounds.ts';

import { createComponent } from './factory.ts';

export type AnimTrackInput = pc.AnimTrack | pc.Asset | null;

export interface AnimClipProps {
    name: string;
    track?: AnimTrackInput;
    layer?: string;
    speed?: number;
    loop?: boolean;
    ref?: Ref<pc.AnimComponentLayer>;
}

export type AnimLayerMask = Record<string, { children?: boolean; value?: boolean }> | null;

export interface AnimLayerProps {
    name: string;
    weight?: number;
    mask?: AnimLayerMask;
    blendType?: string;
    activeState?: string;
    children?: ReactNode;
    ref?: Ref<pc.AnimComponentLayer>;
}

interface AnimClipState {
    name: string;
    layer: pc.AnimComponentLayer | null;
    cleanupPendingLoad: (() => void) | null;
}

interface AnimLayerState {
    created: boolean;
    origWeight: number;
    origMask: unknown;
    origBlendType: string;
}

const animClipStates = new WeakMap<SubItemNode, AnimClipState>();
const animLayerStates = new WeakMap<SubItemNode, AnimLayerState>();
const desiredActiveStates = new WeakMap<pc.AnimComponentLayer, string>();

function resolveAnimTrackInput(input: unknown): { track: pc.AnimTrack | null; pendingAsset: pc.Asset | null } {
    if (input instanceof AnimTrack) {
        return { track: input, pendingAsset: null };
    }
    if (input instanceof Asset) {
        if (input.resource instanceof AnimTrack) {
            return { track: input.resource, pendingAsset: null };
        }
        return { track: null, pendingAsset: input };
    }
    return { track: null, pendingAsset: null };
}

function getAnimComponentFromLayer(layer: pc.AnimComponentLayer): pc.AnimComponent | null {
    const comp = (layer as unknown as { _component?: unknown })._component;
    return comp instanceof AnimComponent ? comp : null;
}

function sanitizeAnimStateName(rawName: string): string {
    // WORKAROUND(playcanvas): PlayCanvas 2.24's AnimState._getNodeFromPath splits state names
    // on `.` to traverse blend-tree children and throws `currNode.getChild is not a function`
    // when a flat state name contains a dot (e.g. GLB asset names like "t-rex.glb-animation-0").
    return rawName.includes('.') ? rawName.replaceAll('.', '_') : rawName;
}

function assignTrackToLayer(
    anim: pc.AnimComponent | null,
    explicitLayer: pc.AnimComponentLayer | null,
    layerName: string | undefined,
    clipName: string,
    track: pc.AnimTrack,
    speed: number,
    loop: boolean
): pc.AnimComponentLayer | null {
    let targetLayer: pc.AnimComponentLayer | null = explicitLayer;

    if (targetLayer !== null) {
        targetLayer.assignAnimation(clipName, track, speed, loop);
    } else if (anim !== null) {
        const requestedName = layerName ?? 'Base';
        const existingLayer = anim.findLayer(requestedName);
        if (existingLayer !== null) {
            existingLayer.assignAnimation(clipName, track, speed, loop);
            targetLayer = existingLayer;
        } else if (anim.layers.length > 0 || (layerName && layerName !== 'Base')) {
            // Avoid anim.assignAnimation() when layers already exist (it runs loadStateGraph()
            // and wipes existing layers and corrupts _layerIndices).
            targetLayer = anim.addLayer(requestedName);
            targetLayer.assignAnimation(clipName, track, speed, loop);
        } else {
            anim.assignAnimation(clipName, track, undefined, speed, loop);
            targetLayer = anim.baseLayer;
        }
    }

    if (targetLayer !== null) {
        workaroundSyncActiveAnimClip(targetLayer, clipName, speed, loop);
        if (desiredActiveStates.get(targetLayer) === clipName) {
            targetLayer.play(clipName);
        }
    }

    return targetLayer;
}

function ensureTargetLayer(
    anim: pc.AnimComponent | null,
    explicitLayer: pc.AnimComponentLayer | null,
    layerName: string | undefined
): pc.AnimComponentLayer | null {
    if (explicitLayer !== null) {
        return explicitLayer;
    }
    if (anim === null) {
        return null;
    }
    const requestedName = layerName ?? 'Base';
    return anim.findLayer(requestedName) ?? anim.addLayer(requestedName);
}

function attachAnimClip(
    parent: unknown,
    props: Record<string, unknown>,
    node: SubItemNode
): pc.AnimComponentLayer | null {
    let anim: pc.AnimComponent | null = null;
    let explicitLayer: pc.AnimComponentLayer | null = null;

    if (parent instanceof AnimComponentLayer) {
        explicitLayer = parent;
        anim = getAnimComponentFromLayer(parent);
    } else if (parent instanceof AnimComponent) {
        anim = parent;
    } else {
        if (IS_DEV) {
            warnOnce(
                'subitem:anim-clip:parent',
                '@playcanvas/react: <Anim.Clip> must be rendered as a child of <Anim> or <Anim.Layer>.'
            );
        }
        return null;
    }

    const rawName = typeof props.name === 'string' && props.name.length > 0 ? props.name : 'Default';
    const name = sanitizeAnimStateName(rawName);
    const layerName = typeof props.layer === 'string' && props.layer.length > 0 ? props.layer : undefined;
    const speed = typeof props.speed === 'number' ? props.speed : 1;
    const loop = typeof props.loop === 'boolean' ? props.loop : true;

    const { track, pendingAsset } = resolveAnimTrackInput(props.track);
    let targetLayer: pc.AnimComponentLayer | null = null;
    let cleanupPendingLoad: (() => void) | null = null;

    if (track !== null) {
        targetLayer = assignTrackToLayer(anim, explicitLayer, layerName, name, track, speed, loop);
    } else {
        targetLayer = ensureTargetLayer(anim, explicitLayer, layerName);
        if (pendingAsset !== null) {
            const onLoad = (loadedAsset: pc.Asset): void => {
                if (loadedAsset.resource instanceof AnimTrack) {
                    const resolved = assignTrackToLayer(
                        anim,
                        explicitLayer,
                        layerName,
                        name,
                        loadedAsset.resource,
                        speed,
                        loop
                    );
                    const state = animClipStates.get(node);
                    if (state) {
                        state.cleanupPendingLoad = null;
                        if (resolved !== null) {
                            state.layer = resolved;
                        }
                    }
                    if (resolved !== null) {
                        node.target = resolved;
                    }
                }
            };
            pendingAsset.once('load', onLoad);
            cleanupPendingLoad = () => {
                pendingAsset.off('load', onLoad);
            };
            if (!pendingAsset.loaded && !pendingAsset.loading && pendingAsset.file) {
                anim?.system.app.assets.load(pendingAsset);
            }
        }
    }

    animClipStates.set(node, {
        name,
        layer: targetLayer,
        cleanupPendingLoad
    });

    return targetLayer;
}

function detachAnimClip(_item: unknown, _parent: unknown, node: SubItemNode): void {
    const state = animClipStates.get(node);
    if (!state) {
        return;
    }
    animClipStates.delete(node);
    state.cleanupPendingLoad?.();
    if (state.layer && state.name) {
        workaroundRemoveAnimNodeState(state.layer, state.name);
    }
}

function updateAnimClip(
    _item: unknown,
    parent: unknown,
    prevProps: Record<string, unknown>,
    nextProps: Record<string, unknown>,
    node: SubItemNode
): boolean {
    if (
        propValuesEqual(prevProps.track, nextProps.track) &&
        propValuesEqual(prevProps.speed, nextProps.speed) &&
        propValuesEqual(prevProps.loop, nextProps.loop)
    ) {
        return false;
    }

    const prevState = animClipStates.get(node);
    prevState?.cleanupPendingLoad?.();

    // The host key owns layer and name changes. A missing track clears the current state.
    if (prevState?.layer && resolveAnimTrackInput(nextProps.track).track === null) {
        workaroundRemoveAnimNodeState(prevState.layer, prevState.name);
    }

    node.target = attachAnimClip(parent, nextProps, node);
    return true;
}

const ANIM_CLIP_ADAPTER: SubItemAdapter = {
    attach: attachAnimClip,
    update: updateAnimClip,
    detach: detachAnimClip
};

function AnimClip({ ref, ...props }: AnimClipProps) {
    return createElement(
        HOST_SUBITEM as never,
        {
            ...props,
            key: JSON.stringify([props.layer ?? '', props.name]),
            __descriptorKey: 'anim-clip',
            __adapter: ANIM_CLIP_ADAPTER,
            ref
        } as never
    );
}

function attachAnimLayer(
    parent: unknown,
    props: Record<string, unknown>,
    node: SubItemNode
): pc.AnimComponentLayer | null {
    if (!(parent instanceof AnimComponent)) {
        if (IS_DEV) {
            warnOnce(
                'subitem:anim-layer:parent',
                '@playcanvas/react: <Anim.Layer> must be rendered as a child of <Anim>.'
            );
        }
        return null;
    }

    const name = typeof props.name === 'string' && props.name.length > 0 ? props.name : 'Base';
    const weight = typeof props.weight === 'number' ? props.weight : undefined;
    const mask = props.mask;
    const blendType = typeof props.blendType === 'string' ? props.blendType : undefined;
    const activeState =
        typeof props.activeState === 'string' && props.activeState.length > 0 ? props.activeState : undefined;

    const existing = parent.findLayer(name) ?? (name === 'Base' ? parent.baseLayer : null);
    let layer: pc.AnimComponentLayer;

    if (existing !== null) {
        animLayerStates.set(node, {
            created: false,
            origWeight: existing.weight,
            origMask: existing.mask ?? null,
            origBlendType: existing.blendType
        });
        if (weight !== undefined) existing.weight = weight;
        if (mask !== undefined) existing.mask = mask as object;
        if (blendType !== undefined) existing.blendType = blendType;
        layer = existing;
    } else {
        layer = parent.addLayer(name, weight, (mask ?? undefined) as object | undefined, blendType);
        if (mask !== undefined) {
            layer.mask = mask as object;
        }
        animLayerStates.set(node, {
            created: true,
            origWeight: 1,
            origMask: null,
            origBlendType: 'OVERWRITE'
        });
    }

    if (activeState !== undefined) {
        desiredActiveStates.set(layer, activeState);
        if (layer.states.includes(activeState) && layer.activeState !== activeState) {
            layer.play(activeState);
        }
    }

    return layer;
}

function detachAnimLayer(item: unknown, parent: unknown, node: SubItemNode): void {
    const layer = item as pc.AnimComponentLayer;
    desiredActiveStates.delete(layer);

    const state = animLayerStates.get(node);
    animLayerStates.delete(node);

    if (!(parent instanceof AnimComponent)) {
        return;
    }

    if (state?.created && layer.name !== 'Base') {
        workaroundRemoveAnimLayer(parent, layer);
        return;
    }

    if (state) {
        if (layer.weight !== state.origWeight) layer.weight = state.origWeight;
        if (layer.mask !== state.origMask) layer.mask = state.origMask as object;
        if (layer.blendType !== state.origBlendType) layer.blendType = state.origBlendType;
    }
}

function updateAnimLayer(
    item: unknown,
    parent: unknown,
    prevProps: Record<string, unknown>,
    nextProps: Record<string, unknown>,
    node: SubItemNode
): boolean {
    if (!(parent instanceof AnimComponent)) {
        return false;
    }

    const layer = item as pc.AnimComponentLayer;
    const state = animLayerStates.get(node);
    let mutated = false;

    if (!propValuesEqual(prevProps.weight, nextProps.weight)) {
        layer.weight = typeof nextProps.weight === 'number' ? nextProps.weight : (state?.origWeight ?? 1);
        mutated = true;
    }
    if (!propValuesEqual(prevProps.mask, nextProps.mask)) {
        layer.mask = (nextProps.mask !== undefined ? nextProps.mask : (state?.origMask ?? null)) as object;
        mutated = true;
    }
    if (!propValuesEqual(prevProps.blendType, nextProps.blendType)) {
        layer.blendType =
            typeof nextProps.blendType === 'string' ? nextProps.blendType : (state?.origBlendType ?? 'OVERWRITE');
        mutated = true;
    }
    if (!propValuesEqual(prevProps.activeState, nextProps.activeState)) {
        if (typeof nextProps.activeState === 'string' && nextProps.activeState.length > 0) {
            desiredActiveStates.set(layer, nextProps.activeState);
            if (layer.activeState !== nextProps.activeState && layer.states.includes(nextProps.activeState)) {
                layer.play(nextProps.activeState);
            }
        } else {
            desiredActiveStates.delete(layer);
        }
        mutated = true;
    }

    return mutated;
}

const ANIM_LAYER_ADAPTER: SubItemAdapter = {
    attach: attachAnimLayer,
    update: updateAnimLayer,
    detach: detachAnimLayer
};

function AnimLayer({ ref, ...props }: AnimLayerProps) {
    return createElement(
        HOST_SUBITEM as never,
        {
            ...props,
            key: props.name,
            __descriptorKey: 'anim-layer',
            __adapter: ANIM_LAYER_ADAPTER,
            ref
        } as never
    );
}

export const Anim: ReturnType<typeof createComponent<'anim'>> & {
    Clip: typeof AnimClip;
    Layer: typeof AnimLayer;
} = /* @__PURE__ */ Object.assign(/* @__PURE__ */ createComponent('anim'), {
    Clip: AnimClip,
    Layer: AnimLayer
});
