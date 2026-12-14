import { Asset, Entity, ShaderMaterial as PcShaderMaterial, StandardMaterial as PcStandardMaterial } from 'playcanvas';
import type * as pc from 'playcanvas';
import { createElement, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';

import { useApp, useInvalidate } from '../hooks/index.ts';
import { applyInitialProps, applyPropUpdate } from '../props/apply.ts';
import { HOST_RESOURCE } from '../reconciler/host-types.ts';
import type { ResourceNode } from '../reconciler/host-types.ts';
import { createResourceNode } from '../reconciler/node.ts';
import { getDeviceTracker } from '../runtime/device-tracker.ts';
import type { IsAny, PlayCanvasWritableProps, Prettify, TextureInput } from '../types/props.ts';

import type { ResourceAttach } from './factory.ts';

type MaterialInternalKeys =
    'id' | 'variants' | 'defines' | 'parameters' | 'chunks' | 'shader' | 'userAttributes' | 'shaderOptBuilder';

type WithTextureInputs<T> = {
    [K in keyof T]: IsAny<T[K]> extends true
        ? T[K]
        : [NonNullable<T[K]>] extends [never]
          ? T[K]
          : [NonNullable<T[K]>] extends [pc.Texture]
            ? TextureInput | Extract<T[K], undefined>
            : T[K];
};

type StandardMaterialWritableProps = WithTextureInputs<
    PlayCanvasWritableProps<pc.StandardMaterial, MaterialInternalKeys>
> & {
    onUpdateShader?: pc.StandardMaterial['onUpdateShader'];
    msdfMap?: TextureInput;
};

type ShaderMaterialWritableProps = PlayCanvasWritableProps<pc.ShaderMaterial, MaterialInternalKeys>;

export type StandardMaterialProps = Prettify<
    StandardMaterialWritableProps & {
        attach?: ResourceAttach<unknown, pc.StandardMaterial>;
        /** MeshInstance material slot selector when mounted inside `<Node>` / `<Model>` (e.g. `'name:Paint'`, `'index:0'`, `'*'`) */
        slot?: string;
        ref?: Ref<pc.StandardMaterial>;
        children?: ReactNode;
    }
>;

export type ShaderMaterialProps = Prettify<
    ShaderMaterialWritableProps & {
        attach?: ResourceAttach<unknown, pc.ShaderMaterial>;
        /** MeshInstance material slot selector when mounted inside `<Node>` / `<Model>` (e.g. `'name:Paint'`, `'index:0'`, `'*'`) */
        slot?: string;
        ref?: Ref<pc.ShaderMaterial>;
        children?: ReactNode;
    }
>;

export type UseMaterialProps = Prettify<StandardMaterialWritableProps>;
export type UseShaderMaterialProps = Prettify<ShaderMaterialWritableProps>;

const STANDARD_MATERIAL_TEXTURE_SLOTS: ReadonlySet<string> = new Set([
    'anisotropyMap',
    'aoDetailMap',
    'aoMap',
    'clearCoatGlossMap',
    'clearCoatMap',
    'clearCoatNormalMap',
    'cubeMap',
    'diffuseDetailMap',
    'diffuseMap',
    'diffuseTransmissionColorMap',
    'diffuseTransmissionMap',
    'emissiveMap',
    'envAtlas',
    'glossMap',
    'heightMap',
    'iridescenceMap',
    'iridescenceThicknessMap',
    'lightMap',
    'metalnessMap',
    'msdfMap',
    'normalDetailMap',
    'normalMap',
    'opacityMap',
    'planarReflectionMap',
    'refractionMap',
    'sheenGlossMap',
    'sheenMap',
    'specularMap',
    'specularityFactorMap',
    'sphereMap',
    'thicknessMap'
]);

const EMPTY_PROPS: Record<string, unknown> = Object.freeze({});

function unwrapTextureSlot(value: unknown): unknown {
    if (value instanceof Asset) {
        return (value.resource as pc.Texture | null | undefined) ?? null;
    }
    return value;
}

/**
 * Shared prop normalizer for both `<StandardMaterial>` and `useMaterial`:
 * - Unwraps `pc.Asset` texture slots (`Asset | Texture | null` -> `Texture | null`).
 * - Defaults `useMetalness = true` when `metalness` or `metalnessMap` is supplied
 *   and `useMetalness` was not explicitly specified (respecting `useMetalness={false}`).
 */
function normalizeStandardMaterialProps(rawProps: Record<string, unknown>): Record<string, unknown> {
    const normalized: Record<string, unknown> = {};
    let hasMetalnessProp = false;
    let hasExplicitUseMetalness = false;

    for (const key in rawProps) {
        const value = rawProps[key];
        if (value === undefined) {
            continue;
        }
        if (key === 'useMetalness') {
            hasExplicitUseMetalness = true;
            normalized[key] = value;
            continue;
        }
        if (key === 'metalness') {
            hasMetalnessProp = true;
            normalized[key] = value;
            continue;
        }
        if (STANDARD_MATERIAL_TEXTURE_SLOTS.has(key)) {
            const unwrapped = unwrapTextureSlot(value);
            if (key === 'metalnessMap' && unwrapped !== null) {
                hasMetalnessProp = true;
            }
            normalized[key] = unwrapped;
            continue;
        }
        normalized[key] = value;
    }

    if (hasMetalnessProp && !hasExplicitUseMetalness) {
        normalized.useMetalness = true;
    }

    return normalized;
}

function constructStandardMaterial(): PcStandardMaterial {
    return new PcStandardMaterial();
}

function constructShaderMaterial(): PcShaderMaterial {
    return new PcShaderMaterial();
}

function updateMaterial(material: pc.Material): void {
    material.update();
}

function disposeMaterial(material: pc.Material): void {
    material.destroy();
}

const MAX_SLOT_CACHE_SIZE = 256;
const slotAttachCache = new Map<string, ResourceAttach<unknown, pc.Material>>();
const authoredMeshMaterials = new WeakMap<pc.MeshInstance, pc.Material | null>();
const meshOverrideStacks = new WeakMap<pc.MeshInstance, { owner: object; material: pc.Material }[]>();

/**
 * Returns (and lazily snapshots once) the original authored material on a MeshInstance
 * before any declarative `<StandardMaterial slot=...>` or `<Node materialOverrides>` touched it.
 */
export function getAuthoredMeshMaterial(mi: pc.MeshInstance): pc.Material | null {
    if (!authoredMeshMaterials.has(mi)) {
        authoredMeshMaterials.set(mi, mi.material ?? null);
    }
    return authoredMeshMaterials.get(mi) ?? null;
}

/**
 * Matches a material slot selector (`'*'`, `'index:N'`, `'name:Foo'`, or `'Foo'`)
 * against a MeshInstance's index and authored baseline material.
 */
export function slotMatchesMeshInstance(
    slot: string,
    index: number,
    authoredMaterial: pc.Material | null | undefined
): boolean {
    if (slot === '*') {
        return true;
    }
    if (slot.startsWith('index:')) {
        const raw = slot.slice(6);
        if (raw.length === 0) {
            return false;
        }
        const targetIndex = Number(raw);
        return Number.isInteger(targetIndex) && targetIndex >= 0 && index === targetIndex;
    }
    const targetName = slot.startsWith('name:') ? slot.slice(5) : slot;
    return authoredMaterial?.name === targetName;
}

/**
 * Pushes (or updates) a material override owned by `owner` on `mi`'s override stack
 * and applies the top override to `mi.material`.
 */
export function pushMeshMaterialOverride(mi: pc.MeshInstance, owner: object, material: pc.Material): void {
    getAuthoredMeshMaterial(mi);
    let stack = meshOverrideStacks.get(mi);
    if (!stack) {
        stack = [];
        meshOverrideStacks.set(mi, stack);
    }
    const existingIdx = stack.findIndex((entry) => entry.owner === owner);
    if (existingIdx !== -1) {
        stack[existingIdx].material = material;
    } else {
        stack.push({ owner, material });
    }
    mi.material = stack[stack.length - 1].material;
}

/**
 * Pops `owner`'s override from `mi`'s override stack and restores either the next active
 * override or the snapshotted authored baseline — never reinstating a destroyed sibling material.
 */
export function popMeshMaterialOverride(mi: pc.MeshInstance, owner: object): boolean {
    const stack = meshOverrideStacks.get(mi);
    if (!stack || stack.length === 0) {
        return false;
    }
    const idx = stack.findIndex((entry) => entry.owner === owner);
    if (idx === -1) {
        return false;
    }
    const [removed] = stack.splice(idx, 1);
    if (mi.material === removed.material) {
        const nextMat = stack.length > 0 ? stack[stack.length - 1].material : getAuthoredMeshMaterial(mi);
        mi.material = nextMat;
        return true;
    }
    return false;
}

function attachDefaultMaterial(parent: unknown, material: pc.Material): (() => void) | void {
    // Do not write a stray `.material` property onto a PlayCanvas Entity (e.g. when `slot` is
    // removed from `<StandardMaterial>` directly inside `<Node>`).
    if (!parent || typeof parent !== 'object' || parent instanceof Entity) {
        return undefined;
    }
    const target = parent as { material?: pc.Material | null };
    const prev = target.material;
    target.material = material;
    return () => {
        if (target.material === material) {
            target.material = prev;
        }
    };
}

function getSlotAttach(slot: string): ResourceAttach<unknown, pc.Material> {
    let fn = slotAttachCache.get(slot);
    if (fn) {
        return fn;
    }
    fn = (parent, material) => {
        let renderComp: pc.RenderComponent | undefined;
        if (parent && typeof parent === 'object' && 'render' in parent) {
            renderComp = (parent as { render?: pc.RenderComponent }).render;
            if (!renderComp && parent instanceof Entity && parent.children.length > 0) {
                const firstChild = parent.children[0];
                if (firstChild instanceof Entity) {
                    renderComp = firstChild.render;
                }
            }
        } else {
            renderComp = parent as pc.RenderComponent | undefined;
        }
        const meshInstances = renderComp?.meshInstances;
        if (!Array.isArray(meshInstances) || meshInstances.length === 0) {
            return undefined;
        }

        const owner = {};
        const matched: pc.MeshInstance[] = [];

        for (let i = 0; i < meshInstances.length; i++) {
            const mi = meshInstances[i];
            const authored = getAuthoredMeshMaterial(mi);
            if (slotMatchesMeshInstance(slot, i, authored)) {
                pushMeshMaterialOverride(mi, owner, material);
                matched.push(mi);
            }
        }

        return () => {
            for (let i = 0; i < matched.length; i++) {
                popMeshMaterialOverride(matched[i], owner);
            }
        };
    };
    if (slotAttachCache.size >= MAX_SLOT_CACHE_SIZE) {
        slotAttachCache.clear();
    }
    slotAttachCache.set(slot, fn);
    return fn;
}

/**
 * Declarative PlayCanvas `StandardMaterial` backed by `pc-resource`.
 * Defaults to `attach="material"`, supports nested resource children (e.g.
 * `<Resource attach="diffuseMap" ... />`), `slot="name:Paint"` overrides inside
 * `<Node>`, unwraps `Asset` texture slots, batches `material.update()` per commit,
 * and disposes safely on unmount or `graphicsDevice` teardown.
 */
export function StandardMaterial({ attach, slot, ref, children, ...props }: StandardMaterialProps) {
    const normalized = normalizeStandardMaterialProps(props);
    const resolvedAttach = attach ?? (slot !== undefined ? getSlotAttach(slot) : attachDefaultMaterial);
    return createElement(
        HOST_RESOURCE as never,
        {
            ...normalized,
            __descriptorKey: 'standardmaterial',
            __construct: constructStandardMaterial,
            __dispose: disposeMaterial,
            __afterUpdate: updateMaterial,
            __attach: resolvedAttach,
            ref
        } as never,
        children
    );
}

/**
 * Declarative PlayCanvas `ShaderMaterial` backed by `pc-resource`.
 * Defaults to `attach="material"`, supports all base `Material` render-state
 * props, batches `material.update()` per commit, and disposes safely on unmount
 * or `graphicsDevice` teardown.
 */
export function ShaderMaterial({ attach, slot, ref, children, ...props }: ShaderMaterialProps) {
    const resolvedAttach = attach ?? (slot !== undefined ? getSlotAttach(slot) : attachDefaultMaterial);
    return createElement(
        HOST_RESOURCE as never,
        {
            ...props,
            __descriptorKey: 'shadermaterial',
            __construct: constructShaderMaterial,
            __dispose: disposeMaterial,
            __afterUpdate: updateMaterial,
            __attach: resolvedAttach,
            ref
        } as never,
        children
    );
}

interface HookMaterialState<T extends pc.Material> {
    material: T;
    node: ResourceNode;
    initialized: boolean;
    prevProps: Record<string, unknown>;
    tracker: ReturnType<typeof getDeviceTracker> | null;
    untrack: (() => void) | null;
    pendingDispose: boolean;
    disposed: boolean;
}

function useMaterialResource<T extends PcStandardMaterial | PcShaderMaterial>(
    descriptorKey: 'standardmaterial' | 'shadermaterial',
    createMaterial: () => T,
    normalizedProps: Record<string, unknown>
): T {
    const app = useApp();
    const invalidate = useInvalidate();
    const [material, setMaterial] = useState<T>(createMaterial);
    const stateRef = useRef<HookMaterialState<T> | null>(null);

    // Lifecycle, app-change re-tracking, StrictMode deferred disposal, and <Activity> recovery
    useLayoutEffect(() => {
        const tracker = getDeviceTracker(app);
        let state = stateRef.current;
        if (state !== null && state.material === material && state.disposed) {
            // Material was disposed while hidden under <Activity mode="hidden">; allocate a fresh live instance.
            setMaterial(createMaterial);
            return;
        }
        if (state === null || state.material !== material) {
            const node = createResourceNode({ __descriptorKey: descriptorKey });
            node.target = material;
            node.mounted = true;
            state = {
                material,
                node,
                initialized: false,
                prevProps: EMPTY_PROPS,
                tracker: null,
                untrack: null,
                pendingDispose: false,
                disposed: false
            };
            stateRef.current = state;
        }

        // Cancel any deferred disposal queued by React 19 StrictMode simulated unmount
        state.pendingDispose = false;

        if (state.tracker !== tracker && !state.disposed) {
            state.untrack?.();
            state.tracker = tracker;
            state.untrack = tracker.track(material);
        }

        const currentState = state;
        return () => {
            currentState.pendingDispose = true;
            queueMicrotask(() => {
                if (!currentState.pendingDispose || currentState.disposed) {
                    return;
                }
                currentState.disposed = true;
                const untrack = currentState.untrack;
                currentState.untrack = null;
                currentState.tracker = null;
                untrack?.();
                currentState.material.destroy();
            });
        };
    }, [app, createMaterial, descriptorKey, material]);

    // Shared prop diffing & single batched material.update() per commit
    useLayoutEffect(() => {
        const state = stateRef.current;
        if (state === null || state.disposed || state.material !== material) {
            return;
        }
        if (!state.initialized) {
            state.initialized = true;
            state.prevProps = normalizedProps;
            applyInitialProps(state.node, material, normalizedProps);
            material.update();
            invalidate(1);
            return;
        }
        const mutated = applyPropUpdate(state.node, state.prevProps, normalizedProps);
        state.prevProps = normalizedProps;
        if (mutated) {
            material.update();
            invalidate(1);
        }
    });

    return material;
}

/**
 * Creates a reusable `StandardMaterial` instance for sharing across multiple
 * entities. Shares the exact same prop coercion, `Asset` texture unwrapping,
 * `useMetalness` defaulting, and `DeviceResourceTracker` safety as
 * `<StandardMaterial>`, with StrictMode-safe deferred disposal.
 */
export function useMaterial(props?: UseMaterialProps): PcStandardMaterial {
    const normalized = props ? normalizeStandardMaterialProps(props as Record<string, unknown>) : EMPTY_PROPS;
    return useMaterialResource('standardmaterial', constructStandardMaterial, normalized);
}

/**
 * Creates a reusable `ShaderMaterial` instance for sharing across multiple
 * entities. Shares the exact same prop engine and `DeviceResourceTracker`
 * safety as `<ShaderMaterial>`, with StrictMode-safe deferred disposal.
 */
export function useShaderMaterial(props?: UseShaderMaterialProps): PcShaderMaterial {
    const normalized = props ? (props as Record<string, unknown>) : EMPTY_PROPS;
    return useMaterialResource('shadermaterial', constructShaderMaterial, normalized);
}
