import type { AppBase, Entity, GraphNode, Script } from 'playcanvas';
import type { ReactNode } from 'react';

import type { AppStore } from '../runtime/store.ts';
import type { DeviceTrackerLike, SchedulerLike } from '../runtime/types.ts';
import type { PointerEventKey } from '../types/events.ts';

export type { PointerEventKey };

/**
 * The 6 private internal host archetypes.
 * Never exposed on JSX.IntrinsicElements — all public components render one of these tags.
 */
export const HOST_ENTITY = 'pc-entity' as const;
export const HOST_COMPONENT = 'pc-component' as const;
export const HOST_SCRIPT = 'pc-script' as const;
export const HOST_SUBITEM = 'pc-subitem' as const;
export const HOST_SINGLETON = 'pc-singleton' as const;
export const HOST_RESOURCE = 'pc-resource' as const;

export type HostType =
    | typeof HOST_ENTITY
    | typeof HOST_COMPONENT
    | typeof HOST_SCRIPT
    | typeof HOST_SUBITEM
    | typeof HOST_SINGLETON
    | typeof HOST_RESOURCE;

export type SingletonSlot = 'scene' | 'sky' | 'fog' | 'lighting';

export const POINTER_EVENTS = {
    onClick: { type: 'click', demand: 'press' },
    onDoubleClick: { type: 'dblclick', demand: 'press' },
    onPointerDown: { type: 'pointerdown', demand: 'press' },
    onPointerUp: { type: 'pointerup', demand: 'press' },
    onPointerMove: { type: 'pointermove', demand: 'hover' },
    onPointerEnter: { type: 'pointerenter', demand: 'hover' },
    onPointerLeave: { type: 'pointerleave', demand: 'hover' },
    onPointerOver: { type: 'pointerover', demand: 'hover' },
    onPointerOut: { type: 'pointerout', demand: 'hover' },
    onPointerCancel: { type: 'pointercancel', demand: 'press' },
    onWheel: { type: 'wheel', demand: 'wheel' }
} satisfies Record<PointerEventKey, { type: string; demand: 'hover' | 'press' | 'wheel' }>;

export const POINTER_EVENT_KEYS: ReadonlySet<string> = new Set(Object.keys(POINTER_EVENTS));

export interface EventSlot {
    fn: ((event: unknown) => void) | undefined;
}

export interface SubItemAdapter<TParent = unknown, TItem = unknown> {
    attach: (parent: TParent, props: Record<string, unknown>, node: SubItemNode) => TItem;
    update?: (
        item: TItem,
        parent: TParent,
        prevProps: Record<string, unknown>,
        nextProps: Record<string, unknown>,
        node: SubItemNode
    ) => boolean | void;
    detach: (item: TItem, parent: TParent, node: SubItemNode) => void;
}

export interface PhysicsQueueLike {
    enqueueAdd: (node: ComponentNode) => void;
    enqueueUpdate: (node: ComponentNode, changedKeys: string[], removedKeys: string[]) => void;
    enqueueRemove: (node: ComponentNode) => void;
    deferEntityDestroy?: (entity: Entity, container: RenderContainer) => boolean;
    flush: () => void;
}

export interface PointerRegistryLike {
    registerEntity: (node: EntityNode) => void;
    unregisterEntity: (node: EntityNode) => void;
    updateHandlers: (node: EntityNode, prevProps: Record<string, unknown>, nextProps: Record<string, unknown>) => void;
    dispose?: () => void;
}

export interface HostNodeBase {
    readonly kind: HostType;
    descriptorKey: string;
    target: unknown;
    parent: HostNode | null;
    children: HostNode[];
    props: Record<string, unknown>;
    mounted: boolean;
    container: RenderContainer | null;
    defaults: Map<string, unknown> | null;
    hiddenByActivity: boolean;
    userEnabled: boolean;
}

export interface EntityNode extends HostNodeBase {
    readonly kind: typeof HOST_ENTITY;
    target: Entity | null;
    /** true = React created the entity and calls destroy() on unmount; false = adopted GLB/portal node */
    owned: boolean;
    componentOwners: Map<string, ComponentNode>;
    scriptOwners: Map<string, ScriptNode>;
    ownsScriptComponent: boolean;
    scriptRefCount: number;
    pointerHandlers: Map<string, EventSlot> | null;
    resolveEntity?: (parent: HostNode, container: RenderContainer, props: Record<string, unknown>) => Entity | null;
    onCustomMount?: (entity: Entity, node: EntityNode, container: RenderContainer) => void;
    onCustomUpdate?: (
        entity: Entity,
        prevProps: Record<string, unknown>,
        nextProps: Record<string, unknown>,
        node: EntityNode
    ) => boolean | void;
    onUnmount?: (entity: Entity, node: EntityNode, container: RenderContainer) => void;
}

export interface ComponentNode extends HostNodeBase {
    readonly kind: typeof HOST_COMPONENT;
    system: string;
    adopted: boolean;
    orphaned: boolean;
    removedAdopted: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- PlayCanvas ScriptInitializationArgs allows typed optional args
export type ScriptClassConstructor = new (args: { app: AppBase; entity: Entity; [key: string]: any }) => Script;

export interface ScriptNode extends HostNodeBase {
    readonly kind: typeof HOST_SCRIPT;
    target: Script | null;
    scriptClass: ScriptClassConstructor | null;
    scriptKey: string;
    orphaned: boolean;
}

export interface SubItemNode extends HostNodeBase {
    readonly kind: typeof HOST_SUBITEM;
    adapter: SubItemAdapter<unknown, unknown> | null;
}

export interface SingletonNode extends HostNodeBase {
    readonly kind: typeof HOST_SINGLETON;
    slot: SingletonSlot;
    orphaned: boolean;
}

export interface ResourceNode extends HostNodeBase {
    readonly kind: typeof HOST_RESOURCE;
    construct: ((app: AppBase, props: Record<string, unknown>) => unknown) | null;
    dispose: ((target: unknown) => void) | null;
    afterUpdate: ((target: unknown) => void) | null;
    attach: string | ((parent: unknown, resource: unknown) => (() => void) | void) | null;
    detachCleanup: (() => void) | null;
    untrackDevice: (() => void) | null;
    dirty: boolean;
}

export type HostNode = EntityNode | ComponentNode | ScriptNode | SubItemNode | SingletonNode | ResourceNode;

export type ActivatableNode = EntityNode | ComponentNode | ScriptNode;

export interface RenderContainer {
    readonly app: AppBase;
    readonly rootEntity: Entity;
    readonly rootNode: EntityNode;
    readonly isPortal: boolean;
    readonly scheduler: SchedulerLike;
    readonly physics: PhysicsQueueLike | null;
    readonly pointer: PointerRegistryLike | null;
    readonly deviceTracker: DeviceTrackerLike;
    readonly singletons: Map<SingletonSlot, SingletonNode>;
    readonly pendingActivations: ActivatableNode[];
    readonly dirtyResources: Set<ResourceNode>;
    readonly destroyedEntities: WeakSet<GraphNode>;
    readonly store?: AppStore;
    /** Reports an error thrown by commit work that React cannot attribute to a component. */
    readonly reportError: (error: unknown) => void;
    mutatedInCommit: boolean;
    inCommit: boolean;
}

export interface PlayCanvasRoot {
    readonly app: AppBase;
    render: (element: ReactNode) => void;
    unmount: () => void;
    invalidate: (frames?: number) => void;
    advance: (dt: number, shouldRender?: boolean) => void;
}

export interface InternalPlayCanvasRoot extends PlayCanvasRoot {
    readonly container: RenderContainer;
    readonly store: AppStore;
}
