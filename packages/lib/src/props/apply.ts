import type { ComponentSystem, Entity } from 'playcanvas';

import {
    HOST_COMPONENT,
    HOST_ENTITY,
    HOST_RESOURCE,
    HOST_SCRIPT,
    POINTER_EVENT_KEYS
} from '../reconciler/host-types.ts';
import type { HostNode } from '../reconciler/host-types.ts';

import { getDescriptor } from './descriptors.ts';
import { findClosestProp, IS_DEV, validateWritableProp, warnOnce } from './env.ts';
import { propValuesEqual } from './equality.ts';
import { applyUnknownProp, cloneSnapshotValue, coerceAssetId, coerceValueFresh, writeCoercedProp } from './math.ts';
import type { PreparedComponentData, PropDescriptor, TargetDescriptor } from './types.ts';

const DEFAULT_PRIORITY = 50;
const ENABLED_PRIORITY = 100;

const CREATION_KEY_DEFAULTS: Record<string, Record<string, unknown>> = {
    element: { type: 'group' },
    light: { type: 'directional' }
};

// Module-level scratch key buffers for zero-allocation commitUpdate.
const _removedKeys: string[] = [];
const _changedKeys: string[] = [];
const _initialKeys: string[] = [];
let _updateDepth = 0;
let _initialDepth = 0;

function shouldSkipProp(key: string): boolean {
    if (key === 'children' || key === 'ref' || key === 'key') {
        return true;
    }
    if (key.length >= 2 && key.charCodeAt(0) === 95 && key.charCodeAt(1) === 95) {
        return true;
    }
    return POINTER_EVENT_KEYS.has(key);
}

function getPriority(key: string, desc: TargetDescriptor | undefined): number {
    const p = desc?.props?.[key]?.priority;
    if (p !== undefined) {
        return p;
    }
    if (key === 'enabled') {
        return ENABLED_PRIORITY;
    }
    return DEFAULT_PRIORITY;
}

function sortKeysByPriority(keys: string[], desc: TargetDescriptor | undefined): void {
    const len = keys.length;
    if (len <= 1) {
        return;
    }
    // Stable in-place insertion sort — zero allocations, optimal for small prop counts.
    for (let i = 1; i < len; i++) {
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

function readDefaultValue(
    node: HostNode,
    target: Record<string, unknown>,
    key: string,
    propDesc: PropDescriptor | undefined
): unknown {
    if (propDesc?.getDefault !== undefined) {
        return propDesc.getDefault(target, node);
    }
    if (key === 'enabled') {
        if (node.kind === HOST_ENTITY && node.owned) {
            return true;
        }
        if (node.kind === HOST_COMPONENT && !node.adopted) {
            return true;
        }
        if (node.kind === HOST_SCRIPT) {
            return true;
        }
        const raw = target._enabled;
        return typeof raw === 'boolean' ? raw : Boolean(target.enabled ?? true);
    }
    return target[key];
}

function captureDefault(
    node: HostNode,
    target: Record<string, unknown>,
    key: string,
    propDesc: PropDescriptor | undefined
): void {
    let defaults = node.defaults;
    if (defaults !== null && defaults.has(key)) {
        return;
    }
    if (defaults === null) {
        defaults = new Map<string, unknown>();
        node.defaults = defaults;
    }
    const raw = readDefaultValue(node, target, key, propDesc);
    defaults.set(key, cloneSnapshotValue(raw));
}

function writePropValue(
    node: HostNode,
    target: Record<string, unknown>,
    key: string,
    value: unknown,
    desc: TargetDescriptor | undefined
): void {
    const propDesc = desc?.props?.[key];

    if (propDesc?.set === undefined) {
        const access = validateWritableProp(target, key);
        if (access === 'readonly') {
            warnOnce(
                `${node.descriptorKey}:readonly:${key}`,
                `[@playcanvas/react] Prop "${key}" on "${node.descriptorKey}" is read-only and was skipped.`
            );
            return;
        }
        if (access === 'method') {
            warnOnce(
                `${node.descriptorKey}:method:${key}`,
                `[@playcanvas/react] Prop "${key}" on "${node.descriptorKey}" is a method and cannot be set as a prop.`
            );
            return;
        }
        if (IS_DEV && access === 'unknown') {
            const extraKeys = desc?.props ? Object.keys(desc.props) : undefined;
            const closest = findClosestProp(target, key, 2, extraKeys);
            if (closest !== null) {
                warnOnce(
                    `${node.descriptorKey}:unknown:${key}`,
                    `[@playcanvas/react] Unknown prop "${key}" on "${node.descriptorKey}". Did you mean "${closest}"?`
                );
            } else if (node.kind !== HOST_SCRIPT && node.kind !== HOST_RESOURCE) {
                warnOnce(
                    `${node.descriptorKey}:unknown:${key}`,
                    `[@playcanvas/react] Unknown prop "${key}" on "${node.descriptorKey}".`
                );
            }
        }
    }

    captureDefault(node, target, key, propDesc);

    if (propDesc?.set !== undefined) {
        propDesc.set(target, value, node);
        return;
    }

    if (key === 'enabled') {
        const next = Boolean(value);
        node.userEnabled = next;
        if (!node.hiddenByActivity) {
            target.enabled = next;
        }
        return;
    }

    if (propDesc?.coercion !== undefined) {
        writeCoercedProp(target, key, value, propDesc.coercion);
        return;
    }

    applyUnknownProp(target, key, value);
}

function restorePropValue(
    node: HostNode,
    target: Record<string, unknown>,
    key: string,
    desc: TargetDescriptor | undefined
): void {
    const defaults = node.defaults;
    if (defaults === null || !defaults.has(key)) {
        return;
    }
    const defaultValue = defaults.get(key);
    defaults.delete(key);

    const propDesc = desc?.props?.[key];

    if (propDesc?.reset !== undefined) {
        propDesc.reset(target, defaultValue, node);
        return;
    }

    if (propDesc?.set !== undefined) {
        propDesc.set(target, defaultValue, node);
        return;
    }

    if (key === 'enabled') {
        const next = Boolean(defaultValue);
        node.userEnabled = next;
        if (!node.hiddenByActivity) {
            target.enabled = next;
        }
        return;
    }

    if (propDesc?.coercion !== undefined) {
        writeCoercedProp(target, key, defaultValue, propDesc.coercion);
        return;
    }

    applyUnknownProp(target, key, defaultValue);
}

/**
 * Applies all initial props to a freshly created or adopted PlayCanvas target
 * in descriptor priority order, lazily capturing defaults before first overwrite.
 */
export function applyInitialProps(
    node: HostNode,
    target: object,
    props: Record<string, unknown>,
    skipKeys?: ReadonlySet<string>
): void {
    const desc = getDescriptor(node.descriptorKey);
    const record = target as Record<string, unknown>;

    // Ensure creation keys consumed into addComponent (e.g. Element.type, Light.type)
    // still have their PlayCanvas default seeded so later removal restores cleanly.
    if (skipKeys !== undefined && skipKeys.size > 0) {
        const creationDefaults = CREATION_KEY_DEFAULTS[node.descriptorKey];
        if (creationDefaults !== undefined) {
            for (const key of skipKeys) {
                if (Object.prototype.hasOwnProperty.call(creationDefaults, key)) {
                    const defaults = (node.defaults ??= new Map<string, unknown>());
                    if (!defaults.has(key)) {
                        defaults.set(key, creationDefaults[key]);
                    }
                }
            }
        }
    }

    // In __DEV__, validate consumed atomic keys (e.g. collision/particlesystem) that bypassed writePropValue
    if (IS_DEV && skipKeys !== undefined && skipKeys.size > 0 && desc?.mode === 'atomic') {
        const extraKeys = desc.props ? Object.keys(desc.props) : undefined;
        for (const key of skipKeys) {
            if (desc.props?.[key]?.set !== undefined) {
                continue;
            }
            const access = validateWritableProp(record, key);
            if (access === 'readonly') {
                warnOnce(
                    `${node.descriptorKey}:readonly:${key}`,
                    `[@playcanvas/react] Prop "${key}" on "${node.descriptorKey}" is read-only and was skipped.`
                );
            } else if (access === 'method') {
                warnOnce(
                    `${node.descriptorKey}:method:${key}`,
                    `[@playcanvas/react] Prop "${key}" on "${node.descriptorKey}" is a method and cannot be set as a prop.`
                );
            } else if (access === 'unknown') {
                const closest = findClosestProp(record, key, 2, extraKeys);
                if (closest !== null) {
                    warnOnce(
                        `${node.descriptorKey}:unknown:${key}`,
                        `[@playcanvas/react] Unknown prop "${key}" on "${node.descriptorKey}". Did you mean "${closest}"?`
                    );
                } else {
                    warnOnce(
                        `${node.descriptorKey}:unknown:${key}`,
                        `[@playcanvas/react] Unknown prop "${key}" on "${node.descriptorKey}".`
                    );
                }
            }
        }
    }

    const useScratch = _initialDepth === 0;
    const keys = useScratch ? _initialKeys : [];
    if (useScratch) {
        keys.length = 0;
    }
    _initialDepth++;

    try {
        for (const key in props) {
            if (shouldSkipProp(key)) {
                continue;
            }
            if (skipKeys !== undefined && skipKeys.has(key)) {
                continue;
            }
            if (props[key] === undefined) {
                continue;
            }
            keys.push(key);
        }

        if (keys.length === 0) {
            return;
        }

        sortKeysByPriority(keys, desc);

        const applyAll = (): void => {
            for (let i = 0; i < keys.length; i++) {
                const key = keys[i];
                writePropValue(node, record, key, props[key], desc);
            }
        };

        if (desc?.batchUpdate !== undefined && keys.length > 1) {
            desc.batchUpdate(record, applyAll, node);
        } else {
            applyAll();
        }
    } finally {
        if (useScratch) {
            keys.length = 0;
        }
        _initialDepth--;
    }
}

/**
 * Diffs `prevProps` against `nextProps` (never reading live engine state) and
 * applies only removed / changed props in priority order.
 * Returns `false` with zero allocations when nothing changed.
 */
export function applyPropUpdate(
    node: HostNode,
    prevProps: Record<string, unknown>,
    nextProps: Record<string, unknown>
): boolean {
    const target = node.target as Record<string, unknown> | null;
    if (target === null) {
        return false;
    }

    const desc = getDescriptor(node.descriptorKey);
    const subtypeKey = desc?.subtypeKey;
    const baseKeys = desc?.baseKeys;
    const subtypeChanged = subtypeKey !== undefined && !propValuesEqual(prevProps[subtypeKey], nextProps[subtypeKey]);

    const useScratch = _updateDepth === 0;
    const removedKeys = useScratch ? _removedKeys : [];
    const changedKeys = useScratch ? _changedKeys : [];
    if (useScratch) {
        removedKeys.length = 0;
        changedKeys.length = 0;
    }
    _updateDepth++;

    try {
        // Pass 1: removed keys (defined -> undefined)
        for (const key in prevProps) {
            if (shouldSkipProp(key) || key === subtypeKey) {
                continue;
            }
            if (prevProps[key] !== undefined && nextProps[key] === undefined) {
                if (subtypeChanged && baseKeys !== undefined && !baseKeys.has(key)) {
                    continue;
                }
                removedKeys.push(key);
            }
        }

        // Pass 2: changed / added keys (plus still-present non-base keys when subtype changed)
        for (const key in nextProps) {
            if (shouldSkipProp(key) || key === subtypeKey) {
                continue;
            }
            const nextVal = nextProps[key];
            if (nextVal === undefined) {
                continue;
            }
            const prevVal = prevProps[key];
            const propDesc = desc?.props?.[key];
            const isEqual = propDesc?.equals ? propDesc.equals(prevVal, nextVal) : propValuesEqual(prevVal, nextVal);
            if (!isEqual || (subtypeChanged && baseKeys !== undefined && !baseKeys.has(key))) {
                changedKeys.push(key);
            }
        }

        // Fast path: 0 allocations, demand renderer stays asleep.
        if (!subtypeChanged && removedKeys.length === 0 && changedKeys.length === 0) {
            return false;
        }

        if (node.container !== null) {
            node.container.mutatedInCommit = true;
        }

        const applyAll = (): void => {
            if (subtypeChanged && subtypeKey !== undefined) {
                const nextSubtype = nextProps[subtypeKey];
                if (nextSubtype === undefined) {
                    restorePropValue(node, target, subtypeKey, desc);
                } else {
                    writePropValue(node, target, subtypeKey, nextSubtype, desc);
                }

                // Purge stale subtype defaults so new subtype defaults are lazily captured.
                if (node.defaults !== null && baseKeys !== undefined) {
                    for (const k of node.defaults.keys()) {
                        if (!baseKeys.has(k)) {
                            node.defaults.delete(k);
                        }
                    }
                }
            }

            // Restore removed keys BEFORE applying changed keys (e.g. removing rotation before quaternion writes).
            if (removedKeys.length > 0) {
                sortKeysByPriority(removedKeys, desc);
                for (let i = 0; i < removedKeys.length; i++) {
                    restorePropValue(node, target, removedKeys[i], desc);
                }
            }

            if (changedKeys.length > 0) {
                sortKeysByPriority(changedKeys, desc);
                for (let i = 0; i < changedKeys.length; i++) {
                    const key = changedKeys[i];
                    writePropValue(node, target, key, nextProps[key], desc);
                }
            }
        };

        const onlyEnabledToggled =
            !subtypeChanged &&
            removedKeys.length + changedKeys.length === 1 &&
            (removedKeys[0] === 'enabled' || changedKeys[0] === 'enabled');

        if (desc?.batchUpdate !== undefined && !onlyEnabledToggled) {
            desc.batchUpdate(target, applyAll, node);
        } else {
            applyAll();
        }

        return true;
    } finally {
        if (useScratch) {
            removedKeys.length = 0;
            changedKeys.length = 0;
        }
        _updateDepth--;
    }
}

/**
 * Restores every lazily snapshotted property in `node.defaults` in priority
 * order and clears `node.defaults`. Used when unmounting adopted GLB/portal nodes.
 */
export function restoreAllDefaults(node: HostNode): void {
    const defaults = node.defaults;
    if (defaults === null || defaults.size === 0) {
        return;
    }

    const target = node.target as (Record<string, unknown> & { _destroyed?: boolean }) | null;
    if (target === null || target._destroyed === true) {
        defaults.clear();
        return;
    }

    const desc = getDescriptor(node.descriptorKey);
    const keys: string[] = [];
    for (const key of defaults.keys()) {
        keys.push(key);
    }
    sortKeysByPriority(keys, desc);

    const run = (): void => {
        for (let i = 0; i < keys.length; i++) {
            restorePropValue(node, target, keys[i], desc);
        }
    };

    if (desc?.batchUpdate !== undefined && keys.length > 1) {
        desc.batchUpdate(target, run, node);
    } else {
        run();
    }

    defaults.clear();
}

/**
 * Prepares a fresh plain `initData` object for `entity.addComponent(system, initData)`
 * so PlayCanvas never mutates frozen React props or receives shared scratch objects.
 *
 * - For `atomic` components (`collision`, `particlesystem`): includes all defined props.
 * - For `staged` components with `creationKeys` (`element`, `light`): includes only `creationKeys`.
 */
export function prepareInitialComponentData(
    system: string,
    props: Record<string, unknown>,
    entity?: Entity | null
): PreparedComponentData {
    const desc = getDescriptor(system);
    const isAtomic = desc?.mode === 'atomic';
    const initData: Record<string, unknown> = {};
    const consumedKeys = new Set<string>();

    if (isAtomic) {
        for (const key in props) {
            if (shouldSkipProp(key)) {
                continue;
            }
            const value = props[key];
            if (value === undefined) {
                continue;
            }
            const propDesc = desc?.props?.[key];
            if (propDesc?.coercion !== undefined) {
                initData[key] = coerceValueFresh(value, propDesc.coercion);
            } else if (Array.isArray(value)) {
                initData[key] = value.slice();
            } else {
                initData[key] = value;
            }
            consumedKeys.add(key);
        }

        if (system === 'collision') {
            if (initData.type === undefined) {
                initData.type = 'box';
            }
            if (
                initData.type === 'mesh' &&
                initData.renderAsset === undefined &&
                initData.asset === undefined &&
                initData.render === undefined &&
                initData.model === undefined
            ) {
                const renderAsset = entity?.render?.asset;
                if (renderAsset != null) {
                    initData.renderAsset = coerceAssetId(renderAsset);
                }
            }
        }
    } else if (desc?.creationKeys !== undefined) {
        for (let i = 0; i < desc.creationKeys.length; i++) {
            const key = desc.creationKeys[i];
            const value = props[key];
            if (value === undefined) {
                continue;
            }
            const propDesc = desc.props?.[key];
            if (propDesc?.coercion !== undefined) {
                initData[key] = coerceValueFresh(value, propDesc.coercion);
            } else if (Array.isArray(value)) {
                initData[key] = value.slice();
            } else {
                initData[key] = value;
            }
            consumedKeys.add(key);
        }
    }

    return { initData, consumedKeys, isAtomic };
}

const atomicDefaultsCache = new WeakMap<ComponentSystem, Record<string, unknown>>();

const noop = (): void => undefined;

const DUMMY_ENTITY = {
    enabled: false,
    _enabled: true,
    on: noop,
    off: noop,
    once: noop,
    fire: noop
};

function getAtomicDefaultsTemplate(system: ComponentSystem): Record<string, unknown> {
    const cached = atomicDefaultsCache.get(system);
    if (cached !== undefined) {
        return cached;
    }

    const sys = system as unknown as {
        DataType?: new () => Record<string, unknown>;
        ComponentType?: new (system: ComponentSystem, entity: unknown) => Record<string, unknown>;
    };

    let template: Record<string, unknown> = {};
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

/**
 * Seeds `node.defaults` for keys written during atomic `entity.addComponent(type, initData)`
 * using one lazily cached pure-JS template per `ComponentSystem` (zero GPU/WASM).
 */
export function seedAtomicDefaults(node: HostNode, system: ComponentSystem, writtenKeys: Iterable<string>): void {
    const template = getAtomicDefaultsTemplate(system);
    const defaults = (node.defaults ??= new Map<string, unknown>());

    for (const key of writtenKeys) {
        if (defaults.has(key)) {
            continue;
        }
        if (key === 'enabled') {
            defaults.set(key, true);
            continue;
        }
        defaults.set(key, cloneSnapshotValue(template[key]));
    }
}
