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

interface ContainerResourceLike extends Partial<pc.ContainerResource> {
    _defaultMaterial?: pc.Material;
}

const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;

const modelAuthoredMaterials = new WeakMap<EntityNode, Map<pc.MeshInstance, pc.Material | null>>();
const nodeMaterialOverrides = new WeakMap<EntityNode, Map<pc.MeshInstance, pc.Material>>();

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
    const nearest = findNearestEntityNode(parent);
    let scope = nearest;
    while (scope && scope.props.__isNodeScope !== true) {
        scope = findNearestEntityNode(scope.parent);
    }
    if (scope && !scope.target) {
        return null;
    }
    const entity = scope?.target ?? nearest?.target;
    if (!entity) {
        return { root: container.rootEntity, isModelRoot: false };
    }
    const contentRoot = modelContentRoots.get(entity);
    return { root: contentRoot ?? entity, isModelRoot: !!contentRoot };
}

// ---------------------------------------------------------------------------
// Material variant & override helpers
// ---------------------------------------------------------------------------

function snapshotModelAuthoredMaterials(entity: pc.Entity, node: EntityNode): void {
    if (modelAuthoredMaterials.has(node)) {
        return;
    }
    const snapshot = new Map<pc.MeshInstance, pc.Material | null>();
    for (const render of entity.findComponents('render') as pc.RenderComponent[]) {
        if (!Array.isArray(render.meshInstances)) {
            continue;
        }
        for (const mi of render.meshInstances) {
            if (mi && !snapshot.has(mi)) {
                snapshot.set(mi, mi.material);
            }
        }
    }
    modelAuthoredMaterials.set(node, snapshot);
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
    if (isEntityDestroyed(entity, node.container)) {
        return false;
    }
    const meshInstances = entity.render?.meshInstances;
    if (!Array.isArray(meshInstances) || meshInstances.length === 0) {
        return false;
    }

    // Stable sort makes later entries win ties. An index beats a name, which beats "*".
    const slots = Object.entries(nextOverrides ?? {})
        .filter((entry): entry is [string, pc.Material] => entry[1] != null)
        .sort(([a], [b]) => getSlotSpecificity(a) - getSlotSpecificity(b));

    const desired = new Map<pc.MeshInstance, pc.Material>();
    for (const [slot, material] of slots) {
        for (let i = 0; i < meshInstances.length; i++) {
            const mi = meshInstances[i];
            if (slotMatchesMeshInstance(slot, i, getAuthoredMeshMaterial(mi))) {
                desired.set(mi, material);
            }
        }
    }

    const applied = nodeMaterialOverrides.get(node);
    let mutated = false;
    if (applied) {
        for (const mi of applied.keys()) {
            if (!desired.has(mi) && popMeshMaterialOverride(mi, node)) {
                mutated = true;
            }
        }
    }
    for (const [mi, material] of desired) {
        // An unchanged override must leave a script's intervening material swap alone.
        if (applied?.get(mi) !== material) {
            pushMeshMaterialOverride(mi, node, material);
            mutated = true;
        }
    }
    nodeMaterialOverrides.set(node, desired);
    return mutated;
}

function restoreMaterialOverrides(entity: pc.Entity, node: EntityNode, container: RenderContainer): void {
    const applied = nodeMaterialOverrides.get(node);
    nodeMaterialOverrides.delete(node);
    if (!applied || isEntityDestroyed(entity, container)) {
        return;
    }
    for (const mi of applied.keys()) {
        popMeshMaterialOverride(mi, node);
    }
}

// ModelHost and NodeHost are keyed, so another asset or target gets a new host.
function createScopedEntity(props: EntityProps & Record<string, unknown>) {
    return createElement(HOST_ENTITY as never, { ...props, __isNodeScope: true } as never);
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

function ModelHost({ asset, variant, onReady, ...props }: ModelProps) {
    return createScopedEntity({
        ...props,
        __owned: true,
        __asset: asset,
        __variant: variant,
        __onReady: onReady,
        __resolveEntity: resolveModelEntity,
        __onCustomMount: onModelMount,
        __onCustomUpdate: onModelUpdate,
        __onUnmount: onModelUnmount
    });
}

/**
 * Instantiates a loaded PlayCanvas `ContainerResource` (GLB/glTF) synchronously
 * during commit and destroys the instantiated entity on unmount without unloading
 * the shared container asset.
 */
export function Model(props: ModelProps) {
    return createElement(ModelHost, { ...props, key: getModelHostKey(props.asset) });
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
        const matches = collectDescendants(scopeRoot).filter(({ entity }) => entity.name === targetName);
        if (scope.isModelRoot && scopeRoot.name === targetName) {
            matches.unshift({ entity: scopeRoot, path: scopeRoot.name });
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

function NodeHost(props: NodeProps) {
    // Keep selectors out of entity props. In particular, a name selector must never rename a GLB node.
    const { entity, path, name, index, materialOverrides, ...entityProps } = props;
    return createScopedEntity({
        ...entityProps,
        __owned: false,
        __hasTargetEntity: 'entity' in props,
        __targetEntity: entity,
        __targetPath: path,
        __targetName: name,
        __targetIndex: index,
        __materialOverrides: materialOverrides,
        __resolveEntity: resolveNodeEntity,
        __onCustomMount: onNodeMount,
        __onCustomUpdate: onNodeUpdate,
        __onUnmount: onNodeUnmount
    });
}

/**
 * Adopts an existing PlayCanvas `Entity` inside an enclosing `<Model>` (or parent `<Node>`,
 * or via an explicit `entity` prop) without owning or destroying it. Patches transforms,
 * enabled state, tags, material overrides, and child components/scripts/entities, and
 * restores all authored GLB baselines on prop removal or unmount.
 */
export function Node(props: NodeProps) {
    return createElement(NodeHost, { ...props, key: getNodeTargetKey(props) });
}
Node.displayName = 'PlayCanvas(Node)';
