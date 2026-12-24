import type { Entity } from 'playcanvas';

import {
    HOST_COMPONENT,
    HOST_ENTITY,
    HOST_RESOURCE,
    HOST_SCRIPT,
    HOST_SINGLETON,
    HOST_SUBITEM,
    POINTER_EVENT_KEYS
} from './host-types.ts';
import type {
    EntityNode,
    HostNode,
    HostType,
    RenderContainer,
    ResourceNode,
    ScriptClassConstructor,
    ScriptNode,
    SubItemAdapter
} from './host-types.ts';
import { readAttachment } from './resource.ts';

// Iteration order is the dependency order for physics creation.
export const PHYSICS_SYSTEMS: ReadonlySet<string> = new Set(['collision', 'rigidbody', 'joint']);
export const SKIP_ENABLED_KEYS: ReadonlySet<string> = new Set(['enabled']);

const anonScriptIds = new WeakMap<ScriptClassConstructor, string>();
let nextAnonScriptId = 1;

export function isEntityDestroyed(entity: Entity, container: RenderContainer | null): boolean {
    if (container?.destroyedEntities.has(entity)) {
        return true;
    }
    const internal = entity as unknown as { _destroyed?: boolean; _destroying?: boolean };
    return internal._destroyed === true || internal._destroying === true;
}

export function getScriptKey(scriptClass: ScriptClassConstructor | null): string {
    if (!scriptClass) {
        return '';
    }
    const ctor = scriptClass as unknown as { __name?: string; scriptName?: string; name?: string };
    if (Object.prototype.hasOwnProperty.call(ctor, '__name') && typeof ctor.__name === 'string' && ctor.__name) {
        return ctor.__name;
    }
    if (
        Object.prototype.hasOwnProperty.call(ctor, 'scriptName') &&
        typeof ctor.scriptName === 'string' &&
        ctor.scriptName
    ) {
        return ctor.scriptName;
    }
    if (typeof ctor.name === 'string' && ctor.name.length > 0) {
        return ctor.name.charAt(0).toLowerCase() + ctor.name.slice(1);
    }
    let fallback = anonScriptIds.get(scriptClass);
    if (!fallback) {
        fallback = `__anon_script_${nextAnonScriptId++}`;
        anonScriptIds.set(scriptClass, fallback);
    }
    return fallback;
}

export function findNearestEntityNode(node: HostNode | null): EntityNode | null {
    let cur: HostNode | null = node;
    while (cur !== null) {
        if (cur.kind === HOST_ENTITY) {
            return cur;
        }
        cur = cur.parent;
    }
    return null;
}

export function hasPointerHandlers(props: Record<string, unknown>): boolean {
    for (const key of POINTER_EVENT_KEYS) {
        if (typeof props[key] === 'function') {
            return true;
        }
    }
    return false;
}

export function hasPointerHandlerDiff(prevProps: Record<string, unknown>, nextProps: Record<string, unknown>): boolean {
    for (const key of POINTER_EVENT_KEYS) {
        if (prevProps[key] !== nextProps[key]) {
            return true;
        }
    }
    return false;
}

export function readAuthoredEnabled(target: unknown): boolean {
    if (target && typeof target === 'object') {
        const rec = target as { _enabled?: unknown; enabled?: unknown };
        if (typeof rec._enabled === 'boolean') {
            return rec._enabled;
        }
        if (typeof rec.enabled === 'boolean') {
            return rec.enabled;
        }
    }
    return true;
}

export function resolveUserEnabled(node: HostNode, props: Record<string, unknown>): boolean {
    if (props.enabled !== undefined) {
        return Boolean(props.enabled);
    }
    if (node.defaults?.has('enabled')) {
        return Boolean(node.defaults.get('enabled'));
    }
    if ((node.kind === HOST_ENTITY && !node.owned) || (node.kind === HOST_COMPONENT && node.adopted)) {
        return node.userEnabled;
    }
    return true;
}

export function ensureDefaultEnabled(node: HostNode, value = true): void {
    if (!node.defaults) {
        node.defaults = new Map();
    }
    if (!node.defaults.has('enabled')) {
        node.defaults.set('enabled', value);
    }
}

export function countMountedScriptsBefore(entityNode: EntityNode, targetChild: ScriptNode): number {
    let count = 0;
    const children = entityNode.children;
    for (let i = 0; i < children.length; i++) {
        const sibling = children[i];
        if (sibling === targetChild) {
            break;
        }
        if (sibling.kind === HOST_SCRIPT && !sibling.orphaned && sibling.mounted && sibling.target !== null) {
            count++;
        }
    }
    return count;
}

/**
 * Inserts an owned Entity into its PlayCanvas parent GraphNode, accounting for:
 * 1. GraphNode.insertChild removing the node before splicing.
 * 2. SpriteComponent injecting hidden unnamed GraphNodes into entity.children.
 * 3. Non-entity React siblings (components, scripts, singletons) in parentNode.children.
 */
export function insertEntityIntoParent(
    entityNode: EntityNode,
    parentEntity: Entity,
    parentNode: HostNode,
    beforeChild?: HostNode | null
): void {
    const entity = entityNode.target;
    if (!entity) {
        return;
    }

    // Compute engine indices after removal. A React sibling may not own a graph node.
    entity.parent?.removeChild(entity);
    const siblings = parentNode.children;
    const start = beforeChild ? siblings.indexOf(beforeChild) : -1;
    if (start !== -1) {
        for (let i = start; i < siblings.length; i++) {
            const next = siblings[i];
            if (next.kind === HOST_ENTITY && next.mounted && next.target?.parent === parentEntity) {
                parentEntity.insertChild(entity, parentEntity.children.indexOf(next.target));
                return;
            }
        }
    }
    parentEntity.addChild(entity);
}

// Build fresh host records during render. Only the commit phase attaches engine objects.
function defaults(props: Record<string, unknown>, descriptorKey: string) {
    return {
        descriptorKey: typeof props.__descriptorKey === 'string' ? props.__descriptorKey : descriptorKey,
        target: null,
        parent: null,
        children: [],
        props,
        mounted: false,
        container: null,
        defaults: null,
        hiddenByActivity: false,
        userEnabled: props.enabled !== false
    };
}

export function createEntityNode(props: Record<string, unknown>, root: Entity | null = null): EntityNode {
    return {
        ...defaults(props, 'entity'),
        kind: HOST_ENTITY,
        target: root,
        mounted: root !== null,
        owned: root === null && props.__owned !== false,
        componentOwners: new Map(),
        scriptOwners: new Map(),
        ownsScriptComponent: false,
        scriptRefCount: 0,
        pointerHandlers: null,
        resolveEntity: props.__resolveEntity as EntityNode['resolveEntity'],
        onCustomMount: props.__onCustomMount as EntityNode['onCustomMount'],
        onCustomUpdate: props.__onCustomUpdate as EntityNode['onCustomUpdate'],
        onUnmount: props.__onUnmount as EntityNode['onUnmount']
    };
}

export function createResourceNode(props: Record<string, unknown>): ResourceNode {
    return {
        ...defaults(props, 'resource'),
        kind: HOST_RESOURCE,
        construct: typeof props.__construct === 'function' ? (props.__construct as ResourceNode['construct']) : null,
        dispose: typeof props.__dispose === 'function' ? (props.__dispose as ResourceNode['dispose']) : null,
        afterUpdate:
            typeof props.__afterUpdate === 'function' ? (props.__afterUpdate as ResourceNode['afterUpdate']) : null,
        attach: readAttachment(props),
        detachCleanup: null,
        untrackDevice: null,
        dirty: false
    };
}

export function createHostNode(type: HostType, props: Record<string, unknown>): HostNode {
    switch (type) {
        case HOST_ENTITY:
            return createEntityNode(props);
        case HOST_RESOURCE:
            return createResourceNode(props);
        case HOST_COMPONENT: {
            const system = typeof props.__system === 'string' ? props.__system : '';
            return {
                ...defaults(props, system),
                kind: type,
                system,
                adopted: false,
                orphaned: false,
                removedAdopted: false
            };
        }
        case HOST_SCRIPT: {
            const scriptClass =
                typeof props.__script === 'function' ? (props.__script as ScriptClassConstructor) : null;
            return {
                ...defaults(props, 'script'),
                kind: type,
                scriptClass,
                scriptKey: getScriptKey(scriptClass),
                orphaned: false
            };
        }
        case HOST_SUBITEM: {
            const adapter =
                props.__adapter && typeof props.__adapter === 'object' ? (props.__adapter as SubItemAdapter) : null;
            return { ...defaults(props, 'subitem'), kind: type, adapter };
        }
        case HOST_SINGLETON: {
            const key = props.__slot;
            const slot = key === 'sky' || key === 'fog' || key === 'lighting' ? key : 'scene';
            return { ...defaults(props, slot), kind: type, slot, orphaned: false };
        }
    }
}
