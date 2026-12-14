import { Entity } from 'playcanvas';
import type { ComponentSystem, Script } from 'playcanvas';

import { addHostComponent, applyInitialProps } from '../props/apply.ts';
import { IS_DEV, warnOnce } from '../props/env.ts';
import { getRecommendedPresetForSystem } from '../runtime/presets.ts';

import { HOST_COMPONENT, HOST_ENTITY, HOST_RESOURCE, HOST_SCRIPT, HOST_SINGLETON, HOST_SUBITEM } from './host-types.ts';
import type {
    ComponentNode,
    EntityNode,
    HostNode,
    HostType,
    RenderContainer,
    ResourceNode,
    ScriptNode,
    SingletonNode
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
    resolveUserEnabled
} from './node.ts';
import { queueResourceUpdate, safeDisposeResource, setAttachment } from './resource.ts';

function mountEntityNode(
    node: EntityNode,
    parent: HostNode,
    container: RenderContainer,
    beforeChild: HostNode | null,
    isEnteringRoot: boolean
): void {
    const entity = node.resolveEntity
        ? node.resolveEntity(parent, container, node.props)
        : new Entity('Untitled', container.app);

    node.target = entity;
    if (!entity) {
        return;
    }

    if (!node.owned) {
        ensureDefaultEnabled(node, readAuthoredEnabled(entity));
        node.userEnabled = resolveUserEnabled(node, node.props);
    }

    const deferActivation = node.owned && isEnteringRoot;
    if (deferActivation) {
        entity.enabled = false;
        container.pendingActivations.push(node);
        if (node.props.enabled !== undefined) ensureDefaultEnabled(node);
    }
    if (node.owned) {
        const parentEntity = findNearestEntityNode(parent)?.target ?? container.rootEntity;
        insertEntityIntoParent(node, parentEntity, parent, beforeChild);
    }
    applyInitialProps(node, entity, node.props, deferActivation ? SKIP_ENABLED_KEYS : undefined);

    if (node.hiddenByActivity) {
        entity.enabled = false;
    }

    node.onCustomMount?.(entity, node, container);

    if (container.pointer && hasPointerHandlers(node.props)) {
        container.pointer.registerEntity(node);
    }
}

function mountComponentNode(
    node: ComponentNode,
    parent: HostNode,
    container: RenderContainer,
    isEnteringRoot: boolean
): void {
    const entityNode = findNearestEntityNode(parent);
    if (!entityNode || !entityNode.target) {
        return;
    }

    const entity = entityNode.target;
    const systems = container.app.systems as unknown as Record<string, ComponentSystem | undefined>;
    const systemObj = systems[node.system];
    if (!systemObj) {
        if (IS_DEV) {
            const preset = getRecommendedPresetForSystem(node.system);
            throw new Error(
                `@playcanvas/react: Component system "${node.system}" is not registered on this AppBase. ` +
                    `Include ${preset} (or the "${node.system}" ComponentSystem) in your <AppBase> configuration.`
            );
        }
        return;
    }

    if (entityNode.componentOwners.has(node.system)) {
        node.orphaned = true;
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

    const existing = (entity.c as Record<string, { enabled: boolean }>)[node.system];
    if (!entityNode.owned && existing) {
        node.adopted = true;
        node.target = existing;
        ensureDefaultEnabled(node, readAuthoredEnabled(existing));
        node.userEnabled = resolveUserEnabled(node, node.props);
        node.removedAdopted = node.props.remove === true;
        if (!node.removedAdopted) applyInitialProps(node, existing, node.props);
        if (node.hiddenByActivity || node.removedAdopted) existing.enabled = false;
        return;
    }

    if (PHYSICS_SYSTEMS.has(node.system) && container.physics) {
        container.physics.enqueueAdd(node);
        container.mutatedInCommit = true;
        return;
    }

    // Direct additions to a live entity stay disabled until Activity and physics settle.
    addHostComponent(node, entity, systemObj, isEnteringRoot && entity.enabled);
}

function mountScriptNode(
    node: ScriptNode,
    parent: HostNode,
    container: RenderContainer,
    isEnteringRoot: boolean
): void {
    const entityNode = findNearestEntityNode(parent);
    if (!entityNode || !entityNode.target || !node.scriptClass) {
        return;
    }

    const entity = entityNode.target;
    if (!container.app.systems.script) {
        if (IS_DEV) {
            const preset = getRecommendedPresetForSystem('script');
            throw new Error(
                `@playcanvas/react: Component system "script" is not registered on this AppBase. ` +
                    `Include ${preset} (or ScriptComponentSystem) in your <AppBase> configuration.`
            );
        }
        return;
    }

    if (entityNode.scriptOwners.has(node.scriptKey)) {
        node.orphaned = true;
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

    entityNode.scriptOwners.set(node.scriptKey, node);
    entityNode.scriptRefCount = entityNode.scriptOwners.size;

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
}

function mountSingletonNode(node: SingletonNode, container: RenderContainer): void {
    if (container.singletons.has(node.slot)) {
        node.orphaned = true;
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
    const target = node.slot === 'scene' ? scene : scene[node.slot];
    container.singletons.set(node.slot, node);
    node.target = target ?? null;
    if (target) applyInitialProps(node, target, node.props);
}

function mountResourceNode(node: ResourceNode, container: RenderContainer): void {
    const resource = node.construct?.(container.app, node.props);
    node.target = resource ?? null;
    if (resource === null || resource === undefined) {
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
}

// Preserve JSX order within each group. Scripts may inspect any sibling component at construction.
const ENTITY_CHILD_GROUPS: readonly HostType[][] = [
    [HOST_COMPONENT],
    [HOST_SUBITEM, HOST_RESOURCE],
    [HOST_SCRIPT],
    [HOST_ENTITY, HOST_SINGLETON]
];

export function mountSubtree(
    node: HostNode,
    parent: HostNode,
    container: RenderContainer,
    beforeChild: HostNode | null = null,
    isEnteringRoot = true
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
            if (node.adapter && parent.target != null) {
                node.target = node.adapter.attach(parent.target, node.props, node) ?? null;
                container.mutatedInCommit = true;
            }
            break;
        case HOST_SINGLETON:
            mountSingletonNode(node, container);
            break;
        case HOST_RESOURCE:
            mountResourceNode(node, container);
            break;
    }

    node.mounted = true;
    if (node.target === null) return;
    container.mutatedInCommit = true;

    if (node.kind === HOST_ENTITY && node.children.length) {
        for (const group of ENTITY_CHILD_GROUPS) {
            for (const child of node.children) {
                if (group.includes(child.kind)) mountSubtree(child, node, container, null, false);
            }
        }
    } else if (node.kind !== HOST_SCRIPT) {
        for (const child of node.children) mountSubtree(child, node, container, null, false);
    }

    // Nested resources must be attached before their parent is exposed to the engine.
    if (node.kind === HOST_RESOURCE) {
        setAttachment(node, node.attach, container);
        queueResourceUpdate(node, container);
    }
}
