import type { ComponentSystem, Entity } from 'playcanvas';

import { HOST_COMPONENT, HOST_ENTITY, HOST_SCRIPT, POINTER_EVENT_KEYS } from '../reconciler/host-types.ts';
import type { ComponentNode, HostNode, PhysicsQueueLike } from '../reconciler/host-types.ts';
import { ensureDefaultEnabled, PHYSICS_SYSTEMS, readAuthoredEnabled } from '../reconciler/node.ts';

import { getDescriptor } from './descriptors.ts';
import { canWriteProp, IS_DEV } from './env.ts';
import { propValuesEqual } from './equality.ts';
import { applyUnknownProp, cloneSnapshotValue, coerceAssetId, coerceValueFresh } from './math.ts';
import type { PropDescriptor, TargetDescriptor } from './types.ts';

type Props = Record<string, unknown>;

function shouldSkipProp(node: HostNode, key: string): boolean {
    return (
        key === 'children' ||
        key === 'ref' ||
        key === 'key' ||
        key.startsWith('__') ||
        (key === 'remove' && node.kind === HOST_COMPONENT) ||
        POINTER_EVENT_KEYS.has(key)
    );
}

function getPriority(key: string, desc: TargetDescriptor | undefined): number {
    return desc?.props?.[key]?.priority ?? (key === 'enabled' ? 100 : 50);
}

function sortKeysByPriority(keys: string[], desc: TargetDescriptor | undefined): void {
    // Stable insertion sort avoids allocating a comparator for short prop lists.
    for (let i = 1; i < keys.length; i++) {
        const key = keys[i];
        const prio = getPriority(key, desc);
        let j = i - 1;
        while (j >= 0 && getPriority(keys[j], desc) > prio) {
            keys[j + 1] = keys[j];
            j--;
        }
        keys[j + 1] = key;
    }
}

function isAdopted(node: HostNode): boolean {
    return (node.kind === HOST_ENTITY && !node.owned) || (node.kind === HOST_COMPONENT && node.adopted);
}

function readDefault(node: HostNode, target: Props, key: string, prop?: PropDescriptor): unknown {
    if (prop?.getDefault) return prop.getDefault(target);
    if (key !== 'enabled') return target[key];
    // Owned nodes may be temporarily disabled to defer activation.
    if (
        node.kind === HOST_SCRIPT ||
        (node.kind === HOST_ENTITY && node.owned) ||
        (node.kind === HOST_COMPONENT && !node.adopted)
    ) {
        return true;
    }
    return readAuthoredEnabled(target);
}

// A missing prop restores its captured value through the same setter as an ordinary write.
function writeProp(
    node: HostNode,
    target: Props,
    key: string,
    value: unknown,
    desc: TargetDescriptor | undefined
): void {
    const prop = desc?.props?.[key];
    if (value === undefined) {
        if (!node.defaults?.has(key)) return;
        value = node.defaults.get(key);
        // Activity and remove can still mask the original enabled state after an override is gone.
        if (key !== 'enabled' || !isAdopted(node)) node.defaults.delete(key);
        if (prop?.reset) {
            prop.reset(target, value, node);
            return;
        }
    } else {
        if (IS_DEV && !canWriteProp(node, target, key, desc)) return;
        const defaults = (node.defaults ??= new Map());
        if (!defaults.has(key)) {
            defaults.set(key, cloneSnapshotValue(readDefault(node, target, key, prop)));
        }
    }

    if (prop?.set) {
        prop.set(target, value, node);
    } else if (key === 'enabled') {
        node.userEnabled = Boolean(value);
        if (!node.hiddenByActivity) target.enabled = node.userEnabled;
    } else if (prop?.coercion) {
        target[key] = coerceValueFresh(value, prop.coercion);
    } else {
        applyUnknownProp(target, key, value);
    }
}

function writeKeys(
    node: HostNode,
    target: Props,
    keys: string[],
    props: Props | undefined,
    desc: TargetDescriptor | undefined
): void {
    sortKeysByPriority(keys, desc);
    for (const key of keys) writeProp(node, target, key, props?.[key], desc);
}

// Mounts and full restores only need a batch for multiple keys.
function applyAll(node: HostNode, target: Props, keys: string[], props?: Props): void {
    const desc = getDescriptor(node.descriptorKey);
    if (desc?.batchUpdate && keys.length > 1) {
        desc.batchUpdate(target, () => writeKeys(node, target, keys, props, desc));
    } else {
        writeKeys(node, target, keys, props, desc);
    }
}

export function applyInitialProps(node: HostNode, target: object, props: Props, skipKeys?: ReadonlySet<string>): void {
    const keys: string[] = [];
    for (const key in props) {
        if (!shouldSkipProp(node, key) && !skipKeys?.has(key) && props[key] !== undefined) keys.push(key);
    }
    if (keys.length) applyAll(node, target as Props, keys, props);
}

export function restoreAllDefaults(node: HostNode, target = node.target): void {
    const defaults = node.defaults;
    if (!defaults?.size) return;
    const record = target as Props | null;
    if (record && record._destroyed !== true) {
        // An adopted target outlives its React owner, including a hidden owner.
        node.hiddenByActivity = false;
        applyAll(node, record, [...defaults.keys()]);
    }
    defaults.clear();
}

// Diff React values only. Allocate key lists lazily so unchanged commits stay allocation-free.
// Queues can safely retain the lists while a nested commit collects its own changes.
export function applyPropUpdate(
    node: HostNode,
    prevProps: Props,
    nextProps: Props,
    physics?: PhysicsQueueLike
): boolean {
    if (node.target === null && !physics) return false;

    const desc = getDescriptor(node.descriptorKey);
    const subtype = desc?.subtypeKey;
    const newSubtype = subtype !== undefined && !propValuesEqual(prevProps[subtype], nextProps[subtype]);
    const baseKeys = newSubtype ? desc?.baseKeys : undefined;
    const masked =
        node.hiddenByActivity &&
        (node.kind === HOST_ENTITY || node.kind === HOST_COMPONENT || node.kind === HOST_SCRIPT);
    // A hidden override bypasses writeProp, but can still be removed after reveal.
    if (masked && nextProps.enabled !== undefined) ensureDefaultEnabled(node);

    let removed: string[] | undefined;
    let changed: string[] | undefined;
    for (const key in prevProps) {
        if (prevProps[key] === undefined || nextProps[key] !== undefined) continue;
        if (key === subtype || (masked && key === 'enabled') || shouldSkipProp(node, key)) continue;
        if (!baseKeys || baseKeys.has(key)) (removed ??= []).push(key);
    }
    for (const key in nextProps) {
        if (key === subtype || (masked && key === 'enabled') || shouldSkipProp(node, key)) continue;
        const next = nextProps[key];
        if (next === undefined) continue;
        const equals = desc?.props?.[key]?.equals ?? propValuesEqual;
        // A subtype change recreates sub-objects, even if their props stayed equal.
        if ((baseKeys && !baseKeys.has(key)) || !equals(prevProps[key], next)) (changed ??= []).push(key);
    }
    if (!changed && !removed && !newSubtype) return false;

    if (physics && node.kind === HOST_COMPONENT) {
        physics.enqueueUpdate(node, changed ?? [], removed ?? []);
    } else {
        applyChangedProps(node, nextProps, changed, removed, newSubtype ? subtype : undefined);
    }
    return true;
}

// Physics flushes already know the changed keys and must read the latest props.
export function applyChangedProps(
    node: HostNode,
    props: Props,
    changed?: string[],
    removed?: string[],
    subtype?: string
): void {
    const target = node.target as Props;
    const desc = getDescriptor(node.descriptorKey);
    const write = (): void => {
        if (subtype) {
            writeProp(node, target, subtype, props[subtype], desc);
            if (node.defaults && desc?.baseKeys) {
                for (const key of node.defaults.keys()) {
                    if (!desc.baseKeys.has(key)) node.defaults.delete(key);
                }
            }
        }
        // Restore removals first, e.g. rotation before writing the new quaternion.
        if (removed) writeKeys(node, target, removed, undefined, desc);
        if (changed) writeKeys(node, target, changed, props, desc);
    };

    const onlyEnabled =
        (removed?.length ?? 0) + (changed?.length ?? 0) === 1 && (removed?.[0] ?? changed?.[0]) === 'enabled';
    if (desc?.batchUpdate && !onlyEnabled) desc.batchUpdate(target, write);
    else write();
}

const atomicDefaultsCache = new WeakMap<ComponentSystem, Props>();

const noop = (): void => undefined;

const DUMMY_ENTITY = {
    enabled: false,
    _enabled: true,
    on: noop,
    off: noop,
    once: noop,
    fire: noop
};

function getAtomicDefaultsTemplate(system: ComponentSystem): Props {
    const cached = atomicDefaultsCache.get(system);
    if (cached !== undefined) {
        return cached;
    }

    const sys = system as unknown as {
        DataType?: new () => Props;
        ComponentType?: new (system: ComponentSystem, entity: unknown) => Props;
    };

    let template: Props = {};
    if (typeof sys.DataType === 'function') {
        template = new sys.DataType();
    } else if (typeof sys.ComponentType === 'function') {
        try {
            template = new sys.ComponentType(system, DUMMY_ENTITY);
        } catch {
            template = {};
        }
    }

    atomicDefaultsCache.set(system, template);
    return template;
}

// PlayCanvas can mutate init data. Give it only fresh values required at construction,
// then apply the remaining props before enabling the component.
export function addHostComponent(
    node: ComponentNode,
    entity: Entity,
    system: ComponentSystem,
    deferActivation = false
): void {
    const { props } = node;
    const desc = getDescriptor(node.system);
    const data: Props = {};
    const consumed = new Set<string>();
    const creationKeys = desc?.atomic ? props : desc?.creationDefaults;
    if (creationKeys) {
        for (const key in creationKeys) {
            if (shouldSkipProp(node, key)) continue;
            const value = props[key];
            if (value === undefined) continue;
            const coercion = desc?.props?.[key]?.coercion;
            data[key] = coercion ? coerceValueFresh(value, coercion) : Array.isArray(value) ? value.slice() : value;
            consumed.add(key);
        }
    }
    if (node.system === 'collision') {
        if (data.type === undefined) data.type = 'box';
        if (
            data.type === 'mesh' &&
            data.renderAsset === undefined &&
            data.asset === undefined &&
            data.render === undefined &&
            data.model === undefined &&
            entity.render?.asset != null
        ) {
            data.renderAsset = coerceAssetId(entity.render.asset);
        }
    }

    const staged = !desc?.atomic && (entity.enabled || PHYSICS_SYSTEMS.has(node.system));
    if (staged || deferActivation || node.hiddenByActivity) data.enabled = false;
    const component = entity.addComponent(node.system, data);
    node.target = component ?? null;
    if (!component) return;

    // Creation bypasses normal capture. Use pristine system defaults for atomic
    // components and the descriptor's declared defaults for staged creation keys.
    const template = desc?.atomic ? getAtomicDefaultsTemplate(system) : desc?.creationDefaults;
    if (template) {
        for (const key of consumed) {
            if (IS_DEV && desc?.atomic) canWriteProp(node, component, key, desc);
            const defaults = (node.defaults ??= new Map());
            if (!defaults.has(key)) defaults.set(key, key === 'enabled' ? true : cloneSnapshotValue(template[key]));
        }
    }
    if (!desc?.atomic) {
        if (deferActivation) {
            consumed.add('enabled');
            if (props.enabled !== undefined) ensureDefaultEnabled(node);
        }
        applyInitialProps(node, component, props, consumed);
    }
    if (node.hiddenByActivity || deferActivation) {
        component.enabled = false;
        if (deferActivation && !node.hiddenByActivity) node.container!.pendingActivations.push(node);
    } else if (staged && props.enabled === undefined) {
        component.enabled = true;
    }
}
