import { Entity } from 'playcanvas';
import type * as pc from 'playcanvas';
import { createElement } from 'react';

import { IS_DEV, warnOnce } from '../props/env.ts';
import { HOST_ENTITY } from '../reconciler/host-types.ts';
import type { EntityNode, HostNode, RenderContainer } from '../reconciler/host-types.ts';
import { findNearestEntityNode, isEntityDestroyed } from '../reconciler/node.ts';
import type { EntityProps } from '../types/components.ts';

import {
    getAuthoredMeshMaterial,
    popMeshMaterialOverride,
    pushMeshMaterialOverride,
    slotMatchesMeshInstance
} from './Material.ts';

/**
 * Material overrides keyed by slot selector:
 * - `'name:Paint'` (or bare `'Paint'`): matches mesh instances whose authored material has that name.
 * - `'index:0'`: matches the mesh instance at index `0`.
 * - `'*'`: matches all mesh instances on the entity's `RenderComponent`.
 * Passing `null` or `undefined` removes the override and restores the authored GLB material.
 */
export type MaterialOverrides = Record<string, pc.Material | null | undefined>;

export interface ModelProps extends EntityProps {
    /** Loaded PlayCanvas container asset (`useModel(...)` or `useAsset(url, 'container')`). */
    asset: pc.Asset | null | undefined;
    /** Optional glTF `KHR_materials_variants` variant name. Pass `null` or `undefined` to restore default materials. */
    variant?: string | null;
    /** Invoked synchronously during commit when the instantiated model entity mounts. */
    onReady?: (entity: pc.Entity, asset: pc.Asset) => void;
}

export type NodeTargetProps =
    | { name: string; index?: number; path?: never; entity?: never }
    | { path: string; name?: never; index?: never; entity?: never }
    | { entity: pc.Entity | null | undefined; name?: never; index?: never; path?: never };

export type NodeProps = Omit<EntityProps, 'name'> &
    NodeTargetProps & {
        /** Per-slot material overrides applied to this node's `RenderComponent` and restored on removal/unmount. */
        materialOverrides?: MaterialOverrides;
    };

interface DescendantEntry {
    entity: pc.Entity;
    path: string;
}

interface MaterialOverrideState {
    /** Lazily snapshotted authored GLB material per MeshInstance before first overwrite. */
    authored: Map<pc.MeshInstance, pc.Material | null>;
    /** Currently active override material applied by this `<Node>`. */
    applied: Map<pc.MeshInstance, pc.Material>;
}

interface ContainerResourceLike extends Partial<pc.ContainerResource> {
    _defaultMaterial?: pc.Material;
}

const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;

const modelAuthoredMaterials = new WeakMap<EntityNode, Map<pc.MeshInstance, pc.Material | null>>();
const nodeMaterialOverrides = new WeakMap<EntityNode, MaterialOverrideState>();

function getObjectKey(obj: object | null | undefined, prefix: string): string {
    if (!obj) {
        return `${prefix}:none`;
    }
    let id = objectIds.get(obj);
    if (id === undefined) {
        id = nextObjectId++;
        objectIds.set(obj, id);
    }
    return `${prefix}:${id}`;
}

function isDestroyedEntity(entity: pc.Entity): boolean {
    const internal = entity as unknown as { _destroyed?: boolean; _destroying?: boolean };
    return internal._destroyed === true || internal._destroying === true;
}

// ---------------------------------------------------------------------------
// Hierarchy traversal & path / name / glob matching helpers
// ---------------------------------------------------------------------------

function collectDescendants(root: pc.Entity): DescendantEntry[] {
    const results: DescendantEntry[] = [];
    const visit = (parent: pc.Entity, prefix: string): void => {
        const children = parent.children;
        for (let i = 0; i < children.length; i++) {
            const child = children[i];
            if (child instanceof Entity) {
                const childPath = prefix.length > 0 ? `${prefix}/${child.name}` : child.name;
                results.push({ entity: child, path: childPath });
                visit(child, childPath);
            }
        }
    };
    visit(root, '');
    return results;
}

function findByPathSegments(node: pc.Entity, segments: string[], segIdx: number): pc.Entity | null {
    if (segIdx >= segments.length) {
        return node;
    }
    const targetName = segments[segIdx];
    const children = node.children;
    for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (child instanceof Entity && child.name === targetName) {
            const found = findByPathSegments(child, segments, segIdx + 1);
            if (found !== null) {
                return found;
            }
        }
    }
    return null;
}

/**
 * Walks child names segment-by-segment using `/` separators (never `.`, so
 * Blender names like `Armature/Wheel.001` resolve cleanly).
 */
function findByPath(root: pc.Entity, rawPath: string): pc.Entity | null {
    const segments = rawPath.split('/').filter((s) => s.length > 0 && s !== '.');
    if (segments.length === 0) {
        return root;
    }
    const direct = findByPathSegments(root, segments, 0);
    if (direct !== null) {
        return direct;
    }
    if (segments[0] === root.name) {
        return findByPathSegments(root, segments, 1);
    }
    return null;
}

const modelContentRoots = new WeakMap<pc.Entity, pc.Entity>();

function getModelContentRoot(entity: pc.Entity): pc.Entity {
    return modelContentRoots.get(entity) ?? entity;
}

function findScopeRoot(parent: HostNode, container: RenderContainer): { root: pc.Entity; isModelRoot: boolean } | null {
    let cur: HostNode | null = parent;
    while (cur !== null) {
        if (cur.kind === HOST_ENTITY && cur.props.__isNodeScope === true) {
            if (!cur.target) {
                return null;
            }
            const contentRoot = modelContentRoots.get(cur.target);
            if (contentRoot) {
                return { root: contentRoot, isModelRoot: true };
            }
            return { root: cur.target, isModelRoot: false };
        }
        cur = cur.parent;
    }
    const nearest = findNearestEntityNode(parent);
    if (nearest?.target) {
        const contentRoot = modelContentRoots.get(nearest.target);
        return contentRoot ? { root: contentRoot, isModelRoot: true } : { root: nearest.target, isModelRoot: false };
    }
    return { root: container.rootEntity, isModelRoot: false };
}

// ---------------------------------------------------------------------------
// Material variant & override helpers
// ---------------------------------------------------------------------------

function snapshotModelAuthoredMaterials(entity: pc.Entity, node: EntityNode): Map<pc.MeshInstance, pc.Material | null> {
    let snapshot = modelAuthoredMaterials.get(node);
    if (snapshot !== undefined) {
        return snapshot;
    }
    snapshot = new Map<pc.MeshInstance, pc.Material | null>();
    const renders = entity.findComponents('render') as pc.RenderComponent[];
    for (let i = 0; i < renders.length; i++) {
        const meshInstances = renders[i].meshInstances;
        if (!Array.isArray(meshInstances)) {
            continue;
        }
        for (let j = 0; j < meshInstances.length; j++) {
            const mi = meshInstances[j];
            if (mi && !snapshot.has(mi)) {
                snapshot.set(mi, mi.material);
            }
        }
    }
    modelAuthoredMaterials.set(node, snapshot);
    return snapshot;
}

function applyModelVariant(
    entity: pc.Entity,
    node: EntityNode,
    resource: ContainerResourceLike | null | undefined,
    variant: string | null | undefined
): boolean {
    if (!resource || typeof resource.applyMaterialVariant !== 'function') {
        return false;
    }

    const variantName = typeof variant === 'string' && variant.length > 0 ? variant : null;

    if (variantName !== null) {
        // WORKAROUND(playcanvas): PlayCanvas 2.24 GlbContainerResource.applyMaterialVariant(entity, name)
        // indexes `this.data.variants[name]` without checking if `this.data.variants` is defined,
        // throwing TypeError on GLBs without KHR_materials_variants. Validate via getMaterialVariants() first.
        if (typeof resource.getMaterialVariants === 'function') {
            const available = resource.getMaterialVariants();
            if (Array.isArray(available) && !available.includes(variantName)) {
                if (IS_DEV) {
                    const list = available.length > 0 ? available.join(', ') : '(none)';
                    warnOnce(
                        `model-unknown-variant:${variantName}:${list}`,
                        `[@playcanvas/react] <Model> material variant "${variantName}" was not found. Available variants: ${list}.`
                    );
                }
                return false;
            }
        }

        snapshotModelAuthoredMaterials(entity, node);
        resource.applyMaterialVariant(entity, variantName);
        return true;
    }

    // Resetting variant back to null/undefined
    const snapshot = modelAuthoredMaterials.get(node);
    resource.applyMaterialVariant(entity, undefined);

    // WORKAROUND(playcanvas): PlayCanvas 2.24 GlbContainerResource._applyMaterialVariant(null, instances)
    // assigns `this._defaultMaterial` (flat gray fallback) instead of restoring authored `meshDefaultMaterials`.
    // Restore snapshotted authored GLB materials for any mesh instance PlayCanvas reset to `_defaultMaterial`.
    const fallbackMaterial = resource._defaultMaterial;
    if (snapshot !== undefined && fallbackMaterial !== undefined) {
        for (const [mi, authoredMat] of snapshot) {
            if (mi.material === fallbackMaterial) {
                mi.material = authoredMat;
            }
        }
    }
    return true;
}

function getSlotSpecificity(slot: string): number {
    if (slot === '*') {
        return 0;
    }
    if (slot.startsWith('index:')) {
        return 2;
    }
    return 1;
}

function reconcileMaterialOverrides(
    entity: pc.Entity,
    node: EntityNode,
    nextOverrides: MaterialOverrides | undefined
): boolean {
    if (node.container ? isEntityDestroyed(entity, node.container) : isDestroyedEntity(entity)) {
        return false;
    }
    const meshInstances = entity.render?.meshInstances;
    if (!Array.isArray(meshInstances) || meshInstances.length === 0) {
        return false;
    }

    let state = nodeMaterialOverrides.get(node);
    const activeEntries: { slot: string; material: pc.Material; specificity: number; order: number }[] = [];

    if (nextOverrides !== undefined) {
        let order = 0;
        for (const slot in nextOverrides) {
            if (!Object.prototype.hasOwnProperty.call(nextOverrides, slot)) {
                continue;
            }
            const mat = nextOverrides[slot];
            if (mat !== null && mat !== undefined) {
                activeEntries.push({
                    slot,
                    material: mat,
                    specificity: getSlotSpecificity(slot),
                    order: order++
                });
            }
        }
    }

    if (activeEntries.length === 0 && (state === undefined || state.applied.size === 0)) {
        return false;
    }

    if (state === undefined) {
        state = {
            authored: new Map(),
            applied: new Map()
        };
        nodeMaterialOverrides.set(node, state);
    }

    activeEntries.sort((a, b) => a.specificity - b.specificity || a.order - b.order);

    const desired = new Map<pc.MeshInstance, pc.Material>();
    for (let e = 0; e < activeEntries.length; e++) {
        const entry = activeEntries[e];
        for (let i = 0; i < meshInstances.length; i++) {
            const mi = meshInstances[i];
            const authoredMat = getAuthoredMeshMaterial(mi);
            if (slotMatchesMeshInstance(entry.slot, i, authoredMat)) {
                desired.set(mi, entry.material);
            }
        }
    }

    let mutated = false;

    for (const [mi] of state.applied) {
        if (!desired.has(mi)) {
            if (popMeshMaterialOverride(mi, node)) {
                mutated = true;
            }
            state.applied.delete(mi);
        }
    }

    for (const [mi, nextMat] of desired) {
        const prevApplied = state.applied.get(mi);
        if (prevApplied !== nextMat) {
            pushMeshMaterialOverride(mi, node, nextMat);
            state.applied.set(mi, nextMat);
            mutated = true;
        }
    }

    return mutated;
}

function restoreMaterialOverrides(entity: pc.Entity, node: EntityNode, container: RenderContainer): void {
    const state = nodeMaterialOverrides.get(node);
    if (state === undefined) {
        return;
    }
    nodeMaterialOverrides.delete(node);

    if (isEntityDestroyed(entity, container)) {
        return;
    }

    for (const [mi] of state.applied) {
        popMeshMaterialOverride(mi, node);
    }
}

// ---------------------------------------------------------------------------
// <Model> host callbacks & component
// ---------------------------------------------------------------------------

function resolveModelEntity(
    _parent: HostNode,
    container: RenderContainer,
    props: Record<string, unknown>
): pc.Entity | null {
    const asset = props.__asset as pc.Asset | null | undefined;
    if (!asset) {
        return null;
    }
    const resource = asset.resource as ContainerResourceLike | null | undefined;
    if (!resource || typeof resource.instantiateRenderEntity !== 'function') {
        if (IS_DEV && resource !== null && resource !== undefined) {
            warnOnce(
                `model-invalid-resource:${asset.name || asset.id}`,
                `[@playcanvas/react] <Model> asset "${asset.name || asset.id}" does not have a ContainerResource (missing instantiateRenderEntity). ` +
                    `Load GLB/glTF assets with useModel() or useAsset(url, 'container').`
            );
        }
        return null;
    }
    const glbRoot = resource.instantiateRenderEntity();
    // Wrap the instantiated GLB root in an owned host Entity so <Model position/rotation/scale>
    // composes with the GLB root's own authored transform (e.g. Blender Z-up -> Y-up -90deg X)
    // instead of overwriting it.
    const wrapper = new Entity(glbRoot.name || 'Untitled', container.app);
    wrapper.addChild(glbRoot);
    modelContentRoots.set(wrapper, glbRoot);
    return wrapper;
}

function onModelMount(entity: pc.Entity, node: EntityNode, _container: RenderContainer): void {
    const asset = node.props.__asset as pc.Asset | null | undefined;
    const variant = node.props.__variant as string | null | undefined;
    const onReady = node.props.__onReady as ((e: pc.Entity, a: pc.Asset) => void) | undefined;
    const contentRoot = getModelContentRoot(entity);

    if (typeof variant === 'string' && variant.length > 0 && asset) {
        applyModelVariant(contentRoot, node, asset.resource as ContainerResourceLike | null | undefined, variant);
    }

    if (onReady && asset) {
        onReady(entity, asset);
    }
}

function onModelUpdate(
    entity: pc.Entity,
    prevProps: Record<string, unknown>,
    nextProps: Record<string, unknown>,
    node: EntityNode
): boolean {
    const prevVariant = (prevProps.__variant as string | null | undefined) ?? null;
    const nextVariant = (nextProps.__variant as string | null | undefined) ?? null;
    if (prevVariant === nextVariant) {
        return false;
    }
    const asset = nextProps.__asset as pc.Asset | null | undefined;
    if (!asset) {
        return false;
    }
    const contentRoot = getModelContentRoot(entity);
    return applyModelVariant(
        contentRoot,
        node,
        asset.resource as ContainerResourceLike | null | undefined,
        nextVariant
    );
}

function onModelUnmount(_entity: pc.Entity, node: EntityNode): void {
    modelAuthoredMaterials.delete(node);
}

function getModelHostKey(asset: pc.Asset | null | undefined): string {
    const assetKey = getObjectKey(asset, 'asset');
    const resourceKey = getObjectKey(asset?.resource as object | null | undefined, 'res');
    return `${assetKey}:${resourceKey}`;
}

function ModelEntityElement({ asset, variant, onReady, ref, children, ...entityProps }: ModelProps) {
    return createElement(
        HOST_ENTITY as never,
        {
            ...entityProps,
            __owned: true,
            __isNodeScope: true,
            __asset: asset,
            __variant: variant,
            __onReady: onReady,
            __resolveEntity: resolveModelEntity,
            __onCustomMount: onModelMount,
            __onCustomUpdate: onModelUpdate,
            __onUnmount: onModelUnmount,
            ref
        } as never,
        children
    );
}

/**
 * Instantiates a loaded PlayCanvas `ContainerResource` (GLB/glTF) synchronously
 * during commit and destroys the instantiated entity on unmount without unloading
 * the shared container asset.
 */
export function Model(props: ModelProps) {
    const hostKey = getModelHostKey(props.asset);
    return createElement(ModelEntityElement, { ...props, key: hostKey });
}
Model.displayName = 'PlayCanvas(Model)';

// ---------------------------------------------------------------------------
// <Node> host callbacks & component
// ---------------------------------------------------------------------------

function resolveNodeEntity(
    parent: HostNode,
    container: RenderContainer,
    props: Record<string, unknown>
): pc.Entity | null {
    if (props.__hasTargetEntity === true) {
        const explicit = props.__targetEntity as pc.Entity | null | undefined;
        return explicit ?? null;
    }

    const scope = findScopeRoot(parent, container);
    if (!scope) {
        return null;
    }
    const scopeRoot = scope.root;

    const targetPath = props.__targetPath as string | undefined;
    if (targetPath !== undefined) {
        let found = findByPath(scopeRoot, targetPath);
        if (found === null && scope.isModelRoot) {
            const segments = targetPath.split('/').filter((s) => s.length > 0);
            if (segments.length > 0 && segments[0] === scopeRoot.name) {
                found = findByPathSegments(scopeRoot, segments, 1);
            }
        }
        if (found === null && IS_DEV) {
            warnOnce(
                `node-missing-path:${scopeRoot.name}:${targetPath}`,
                `[@playcanvas/react] <Node path="${targetPath}"> did not match any entity under "${scopeRoot.name}".`
            );
        }
        return found;
    }

    const targetName = props.__targetName as string | undefined;
    if (targetName !== undefined) {
        const targetIndex = props.__targetIndex as number | undefined;
        const descendants = collectDescendants(scopeRoot);
        const matches: DescendantEntry[] = [];
        if (scope.isModelRoot && scopeRoot.name === targetName) {
            matches.push({ entity: scopeRoot, path: scopeRoot.name });
        }
        for (let i = 0; i < descendants.length; i++) {
            if (descendants[i].entity.name === targetName) {
                matches.push(descendants[i]);
            }
        }

        if (matches.length === 0) {
            if (IS_DEV) {
                warnOnce(
                    `node-missing-name:${scopeRoot.name}:${targetName}`,
                    `[@playcanvas/react] <Node name="${targetName}"> did not match any entity under "${scopeRoot.name}".`
                );
            }
            return null;
        }

        if (targetIndex !== undefined) {
            const picked = matches[targetIndex]?.entity ?? null;
            if (picked === null && IS_DEV) {
                warnOnce(
                    `node-oob-index:${scopeRoot.name}:${targetName}:${targetIndex}`,
                    `[@playcanvas/react] <Node name="${targetName}" index={${targetIndex}}> is out of bounds (${matches.length} match${matches.length === 1 ? '' : 'es'} found under "${scopeRoot.name}").`
                );
            }
            return picked;
        }

        if (matches.length > 1 && IS_DEV) {
            const pathList = matches.map((m, idx) => `  [${idx}] "${m.path}"`).join('\n');
            warnOnce(
                `node-ambiguous:${scopeRoot.name}:${targetName}:${matches.map((m) => m.path).join('|')}`,
                `[@playcanvas/react] <Node name="${targetName}"> matched ${matches.length} entities under "${scopeRoot.name}". ` +
                    `Pass \`index\` or \`path\` to disambiguate (defaulting to index 0):\n${pathList}`
            );
        }

        return matches[0].entity;
    }

    if (IS_DEV) {
        warnOnce('node-missing-selector', '[@playcanvas/react] <Node> requires one of `path`, `name`, or `entity`.');
    }
    return null;
}

function onNodeMount(entity: pc.Entity, node: EntityNode): void {
    const overrides = node.props.__materialOverrides as MaterialOverrides | undefined;
    if (overrides !== undefined) {
        reconcileMaterialOverrides(entity, node, overrides);
    }
}

function onNodeUpdate(
    entity: pc.Entity,
    prevProps: Record<string, unknown>,
    nextProps: Record<string, unknown>,
    node: EntityNode
): boolean {
    const prevOverrides = prevProps.__materialOverrides as MaterialOverrides | undefined;
    const nextOverrides = nextProps.__materialOverrides as MaterialOverrides | undefined;
    if (prevOverrides === nextOverrides) {
        return false;
    }
    return reconcileMaterialOverrides(entity, node, nextOverrides);
}

function onNodeUnmount(entity: pc.Entity, node: EntityNode, container: RenderContainer): void {
    restoreMaterialOverrides(entity, node, container);
}

function getNodeTargetKey(props: NodeProps): string {
    if ('entity' in props && props.entity !== undefined) {
        return getObjectKey(props.entity, 'entity');
    }
    if ('path' in props && props.path !== undefined) {
        return `path:${props.path}`;
    }
    if ('name' in props && props.name !== undefined) {
        const idx = props.index !== undefined ? String(props.index) : 'default';
        return `name:${props.name}:${idx}`;
    }
    return 'none';
}

function NodeEntityElement(props: NodeProps) {
    const { materialOverrides, ref, children, ...rest } = props;

    const hasTargetEntity = 'entity' in rest;
    const targetEntity = hasTargetEntity ? rest.entity : undefined;
    const targetPath = 'path' in rest ? rest.path : undefined;
    const targetName = 'name' in rest ? rest.name : undefined;
    const targetIndex = 'index' in rest ? rest.index : undefined;

    // Strip selector props so they are never forwarded as Entity properties (e.g. `name` does not rename the GLB node).
    const entityProps: Record<string, unknown> = {};
    for (const key in rest) {
        if (
            key === 'entity' ||
            key === 'path' ||
            key === 'name' ||
            key === 'index' ||
            !Object.prototype.hasOwnProperty.call(rest, key)
        ) {
            continue;
        }
        entityProps[key] = (rest as Record<string, unknown>)[key];
    }

    return createElement(
        HOST_ENTITY as never,
        {
            ...entityProps,
            __owned: false,
            __isNodeScope: true,
            __hasTargetEntity: hasTargetEntity,
            __targetEntity: targetEntity,
            __targetPath: targetPath,
            __targetName: targetName,
            __targetIndex: targetIndex,
            __materialOverrides: materialOverrides,
            __resolveEntity: resolveNodeEntity,
            __onCustomMount: onNodeMount,
            __onCustomUpdate: onNodeUpdate,
            __onUnmount: onNodeUnmount,
            ref
        } as never,
        children
    );
}

/**
 * Adopts an existing PlayCanvas `Entity` inside an enclosing `<Model>` (or parent `<Node>`,
 * or via an explicit `entity` prop) without owning or destroying it. Patches transforms,
 * enabled state, tags, material overrides, and child components/scripts/entities, and
 * restores all authored GLB baselines on prop removal or unmount.
 */
export function Node(props: NodeProps) {
    const targetKey = getNodeTargetKey(props);
    return createElement(NodeEntityElement, { ...props, key: targetKey });
}
Node.displayName = 'PlayCanvas(Node)';
