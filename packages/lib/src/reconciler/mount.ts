import { Entity } from 'playcanvas';
import type { ComponentSystem, Script } from 'playcanvas';

import { applyInitialProps, prepareInitialComponentData, seedAtomicDefaults } from '../props/apply.ts';
import { IS_DEV, warnOnce } from '../props/env.ts';

import { HOST_COMPONENT, HOST_ENTITY, HOST_RESOURCE, HOST_SCRIPT, HOST_SINGLETON, HOST_SUBITEM } from './host-types.ts';
import type {
    ComponentNode,
    EntityNode,
    HostNode,
    RenderContainer,
    ResourceNode,
    ScriptNode,
    SingletonNode,
    SubItemNode
} from './host-types.ts';
import {
    PHYSICS_SYSTEMS,
    SKIP_ENABLED_KEYS,
    countMountedScriptsBefore,
    ensureDefaultEnabled,
    findNearestEntityNode,
    hasPointerHandlers,
    insertEntityIntoParent,
    readAuthoredEnabled,
    safeDisposeResource
} from './node.ts';

const SKIP_REMOVE_KEYS = new Set<string>(['remove']);

function mountEntityNode(
    node: EntityNode,
    parent: HostNode,
    container: RenderContainer,
    beforeChild: HostNode | null | undefined,
    isEnteringRoot: boolean
): void {
    let entity: Entity | null;
    if (node.resolveEntity) {
        entity = node.resolveEntity(parent, container, node.props);
    } else {
        // Construct with PlayCanvas's default 'Untitled' so applyInitialProps snapshots 'Untitled'
        // and removing `name` later restores 'Untitled'.
        entity = new Entity('Untitled', container.app);
    }

    node.target = entity;
    if (!entity) {
        node.mounted = true;
        return;
    }

    if (!node.owned) {
        const authoredEnabled = readAuthoredEnabled(entity);
        ensureDefaultEnabled(node, authoredEnabled);
        node.userEnabled = node.props.enabled !== undefined ? Boolean(node.props.enabled) : authoredEnabled;
    }

    const parentEntityNode = findNearestEntityNode(parent);
    const parentEntity = parentEntityNode?.target ?? container.rootEntity;
    const deferActivation = node.owned && isEnteringRoot;

    if (deferActivation) {
        entity.enabled = false;
        container.pendingActivations.push(node);
    }

    if (node.owned) {
        insertEntityIntoParent(node, parentEntity, parent, beforeChild);
    }

    if (deferActivation) {
        if (node.props.enabled !== undefined) {
            ensureDefaultEnabled(node);
        }
        applyInitialProps(node, entity, node.props, SKIP_ENABLED_KEYS);
    } else {
        applyInitialProps(node, entity, node.props);
    }

    if (node.hiddenByActivity) {
        entity.enabled = false;
    }

    node.onCustomMount?.(entity, node, container);

    if (container.pointer && hasPointerHandlers(node.props)) {
        container.pointer.registerEntity(node);
    }

    node.mounted = true;
    container.mutatedInCommit = true;

    const children = node.children;

    // Pass 1: pc-component children
    for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (child.kind === HOST_COMPONENT) {
            mountComponentNode(child, node, container, false);
        }
    }

    // Pass 2: pc-subitem & pc-resource children
    for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (child.kind === HOST_SUBITEM || child.kind === HOST_RESOURCE) {
            mountSubtreeInternal(child, node, container, null, false);
        }
    }

    // Pass 3: pc-script children (strictly after sibling components)
    for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (child.kind === HOST_SCRIPT) {
            mountScriptNode(child, node, container, false);
        }
    }

    // Pass 4: nested pc-entity & pc-singleton children
    for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (child.kind === HOST_ENTITY || child.kind === HOST_SINGLETON) {
            mountSubtreeInternal(child, node, container, null, false);
        }
    }
}

function mountComponentNode(
    node: ComponentNode,
    parent: HostNode,
    container: RenderContainer,
    isEnteringRoot: boolean
): void {
    node.parent = parent;
    node.container = container;

    const entityNode = parent.kind === HOST_ENTITY ? parent : findNearestEntityNode(parent);
    if (!entityNode || !entityNode.target) {
        node.mounted = true;
        return;
    }

    const entity = entityNode.target;
    const systems = container.app.systems as unknown as Record<string, ComponentSystem | undefined>;
    const systemObj = systems[node.system];
    if (!systemObj) {
        throw new Error(
            `@playcanvas/react: the "${node.system}" component system is not registered on this app. ` +
                `Add it to the componentSystems of the AppBase you passed to createRoot().`
        );
    }

    if (entityNode.componentOwners.has(node.system)) {
        node.orphaned = true;
        node.mounted = true;
        if (IS_DEV) {
            warnOnce(
                `duplicate-component:${node.system}`,
                `@playcanvas/react: Duplicate "${node.system}" component mounted on entity "${entity.name}". ` +
                    `Only one "${node.system}" component per entity is allowed; the duplicate will be ignored.`
            );
        }
        return;
    }

    entityNode.componentOwners.set(node.system, node);

    const existing = (entity.c as unknown as Record<string, unknown>)[node.system];
    if (!entityNode.owned && existing) {
        node.adopted = true;
        node.target = existing;
        const authoredEnabled = readAuthoredEnabled(existing);
        ensureDefaultEnabled(node, authoredEnabled);
        if (node.props.remove === true) {
            node.removedAdopted = true;
            node.userEnabled = false;
            (existing as { enabled?: boolean }).enabled = false;
        } else {
            node.userEnabled = node.props.enabled !== undefined ? Boolean(node.props.enabled) : authoredEnabled;
            applyInitialProps(node, existing as object, node.props, SKIP_REMOVE_KEYS);
            if (node.hiddenByActivity) {
                (existing as { enabled?: boolean }).enabled = false;
            }
        }
        node.mounted = true;
        container.mutatedInCommit = true;
        mountChildrenOf(node, container);
        return;
    }

    if (PHYSICS_SYSTEMS.has(node.system) && container.physics) {
        container.physics.enqueueAdd(node);
        node.mounted = true;
        container.mutatedInCommit = true;
        return;
    }

    const prepared = prepareInitialComponentData(node.system, node.props, entity);
    const initData: Record<string, unknown> = { ...prepared.initData };
    // Defer activation when a component enters directly under an already-enabled entity
    // so <Activity mode="hidden"> can call hideInstance before autoPlay/init fires.
    const deferActivation = isEnteringRoot && entity.enabled;

    if (prepared.isAtomic) {
        if (node.hiddenByActivity || deferActivation) {
            initData.enabled = false;
        }
        const component = entity.addComponent(node.system, initData);
        node.target = component ?? null;
        if (component) {
            seedAtomicDefaults(node, systemObj, prepared.consumedKeys);
            if (node.props.enabled === false || (deferActivation && node.props.enabled !== undefined)) {
                ensureDefaultEnabled(node);
            }
            applyInitialProps(node, component, node.props, prepared.consumedKeys);
            if (node.hiddenByActivity) {
                component.enabled = false;
            } else if (deferActivation) {
                component.enabled = false;
                container.pendingActivations.push(node);
            }
        }
    } else {
        const stagedDisabled = deferActivation || (entity.enabled && initData.enabled !== false);
        if (stagedDisabled || node.hiddenByActivity) {
            initData.enabled = false;
        }
        const component = entity.addComponent(node.system, initData);
        node.target = component ?? null;
        if (component) {
            if ((stagedDisabled && node.props.enabled !== undefined) || node.props.enabled === false) {
                ensureDefaultEnabled(node);
            }
            const skipSet = deferActivation
                ? new Set<string>([...prepared.consumedKeys, 'enabled'])
                : prepared.consumedKeys;
            applyInitialProps(node, component, node.props, skipSet);
            if (node.hiddenByActivity) {
                component.enabled = false;
            } else if (deferActivation) {
                component.enabled = false;
                container.pendingActivations.push(node);
            } else if (stagedDisabled && node.props.enabled === undefined) {
                component.enabled = true;
            }
        }
    }

    node.mounted = true;
    container.mutatedInCommit = true;

    if (node.target) {
        mountChildrenOf(node, container);
    }
}

export function mountScriptNode(
    node: ScriptNode,
    parent: HostNode,
    container: RenderContainer,
    isEnteringRoot: boolean
): void {
    node.parent = parent;
    node.container = container;

    const entityNode = parent.kind === HOST_ENTITY ? parent : findNearestEntityNode(parent);
    if (!entityNode || !entityNode.target || !node.scriptClass) {
        node.mounted = true;
        return;
    }

    const entity = entityNode.target;
    if (!container.app.systems.script) {
        throw new Error(
            `@playcanvas/react: the "script" component system is not registered on this app. ` +
                `Add it to the componentSystems of the AppBase you passed to createRoot().`
        );
    }

    if (entityNode.scriptOwners.has(node.scriptKey)) {
        node.orphaned = true;
        node.mounted = true;
        if (IS_DEV) {
            warnOnce(
                `duplicate-script:${node.scriptKey}`,
                `@playcanvas/react: Duplicate script "${node.scriptKey}" mounted on entity "${entity.name}". ` +
                    `Only one instance of each Script class per entity is allowed; the duplicate will be ignored.`
            );
        }
        return;
    }

    if (!entity.script) {
        entity.addComponent('script');
        entityNode.ownsScriptComponent = true;
    }

    entityNode.scriptRefCount++;
    entityNode.scriptOwners.set(node.scriptKey, node);

    const ind = countMountedScriptsBefore(entityNode, node);
    // Defer activation whenever the entity is already enabled during a commit so
    // PhysicsTransaction.flush() (and sibling mounts on adopted <Node> entities)
    // complete strictly before Script.initialize() runs.
    const deferActivation = entity.enabled && (isEnteringRoot || container.inCommit);

    if (node.props.enabled !== undefined) {
        ensureDefaultEnabled(node);
    }

    // Create disabled first so applyInitialProps captures true class defaults and coerces
    // math/color props BEFORE Script.initialize() runs (and <Activity mode="hidden"> can mask it).
    const scriptInstance = entity.script!.create(node.scriptClass as unknown as new (...args: unknown[]) => Script, {
        enabled: false,
        ind,
        preloading: false
    });

    node.target = scriptInstance ?? null;
    if (scriptInstance) {
        applyInitialProps(node, scriptInstance, node.props, SKIP_ENABLED_KEYS);
        if (node.hiddenByActivity) {
            scriptInstance.enabled = false;
        } else if (deferActivation) {
            container.pendingActivations.push(node);
        } else {
            scriptInstance.enabled = node.userEnabled;
        }
    }

    node.mounted = true;
    container.mutatedInCommit = true;
}

function mountSubItemNode(node: SubItemNode, parent: HostNode, container: RenderContainer): void {
    node.parent = parent;
    node.container = container;

    if (!node.adapter || parent.target === null || parent.target === undefined) {
        node.mounted = true;
        return;
    }

    const item = node.adapter.attach(parent.target, node.props, node);
    node.target = item ?? null;
    node.mounted = true;
    container.mutatedInCommit = true;

    if (node.target !== null) {
        mountChildrenOf(node, container);
    }
}

function mountSingletonNode(node: SingletonNode, parent: HostNode, container: RenderContainer): void {
    node.parent = parent;
    node.container = container;

    if (container.singletons.has(node.slot)) {
        node.orphaned = true;
        node.mounted = true;
        if (IS_DEV) {
            warnOnce(
                `duplicate-singleton:${node.slot}`,
                `@playcanvas/react: Duplicate "${node.slot}" singleton mounted in the same root. ` +
                    `Only one "${node.slot}" singleton per application is allowed; the duplicate will be ignored.`
            );
        }
        return;
    }

    const scene = container.app.scene;
    let target: unknown;
    switch (node.slot) {
        case 'scene':
            target = scene;
            break;
        case 'sky':
            target = scene.sky;
            break;
        case 'fog':
            target = scene.fog;
            break;
        case 'lighting':
            target = scene.lighting;
            break;
    }

    container.singletons.set(node.slot, node);
    node.target = target ?? null;

    if (target && typeof target === 'object') {
        applyInitialProps(node, target, node.props);
    }

    node.mounted = true;
    container.mutatedInCommit = true;

    if (node.target !== null) {
        mountChildrenOf(node, container);
    }
}

function mountResourceNode(node: ResourceNode, parent: HostNode, container: RenderContainer): void {
    node.parent = parent;
    node.container = container;

    if (!node.construct) {
        node.mounted = true;
        return;
    }

    const resource = node.construct(container.app, node.props);
    node.target = resource ?? null;
    if (resource === null || resource === undefined) {
        node.mounted = true;
        return;
    }

    if (typeof resource === 'object') {
        applyInitialProps(node, resource, node.props);
    }

    const hasDestroy =
        typeof resource === 'object' && typeof (resource as { destroy?: unknown }).destroy === 'function';
    if (node.dispose || hasDestroy) {
        node.untrackDevice = container.deviceTracker.track({
            destroy: () => safeDisposeResource(resource, node.dispose)
        });
    }

    node.mounted = true;
    container.mutatedInCommit = true;

    // Mount nested resources (e.g. <Resource attach="diffuseMap" /> inside <StandardMaterial />)
    mountChildrenOf(node, container);

    // Attach to parent target
    if (parent.target !== null && parent.target !== undefined) {
        if (typeof node.attach === 'function') {
            const cleanup = node.attach(parent.target, resource, node);
            node.detachCleanup = typeof cleanup === 'function' ? cleanup : null;
        } else if (typeof node.attach === 'string' && typeof parent.target === 'object') {
            const parentObj = parent.target as Record<string, unknown>;
            const propKey = node.attach;
            const prevValue = parentObj[propKey];
            parentObj[propKey] = resource;
            node.detachCleanup = () => {
                if (parentObj[propKey] === resource) {
                    parentObj[propKey] = prevValue;
                }
            };
        }
        if (parent.kind === HOST_RESOURCE && parent.afterUpdate) {
            parent.dirty = true;
            container.dirtyResources.add(parent);
        }
    }

    if (node.afterUpdate) {
        node.dirty = true;
        container.dirtyResources.add(node);
    }
}

function mountChildrenOf(node: HostNode, container: RenderContainer): void {
    const children = node.children;
    for (let i = 0; i < children.length; i++) {
        mountSubtreeInternal(children[i], node, container, null, false);
    }
}

function mountSubtreeInternal(
    node: HostNode,
    parent: HostNode,
    container: RenderContainer,
    beforeChild: HostNode | null | undefined,
    isEnteringRoot: boolean
): void {
    node.parent = parent;
    node.container = container;

    switch (node.kind) {
        case HOST_ENTITY:
            mountEntityNode(node, parent, container, beforeChild, isEnteringRoot);
            break;
        case HOST_COMPONENT:
            mountComponentNode(node, parent, container, isEnteringRoot);
            break;
        case HOST_SCRIPT:
            mountScriptNode(node, parent, container, isEnteringRoot);
            break;
        case HOST_SUBITEM:
            mountSubItemNode(node, parent, container);
            break;
        case HOST_SINGLETON:
            mountSingletonNode(node, parent, container);
            break;
        case HOST_RESOURCE:
            mountResourceNode(node, parent, container);
            break;
    }
}

/**
 * Top-down commit materialization of a HostNode subtree into PlayCanvas.
 */
export function mountSubtree(
    node: HostNode,
    parent: HostNode,
    container: RenderContainer,
    beforeChild?: HostNode | null
): void {
    mountSubtreeInternal(node, parent, container, beforeChild, true);
}
