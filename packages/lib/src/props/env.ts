import { EventHandler } from 'playcanvas';

import { HOST_RESOURCE, HOST_SCRIPT } from '../reconciler/host-types.ts';
import type { HostNode } from '../reconciler/host-types.ts';

import type { TargetDescriptor } from './types.ts';

type ProtoPropKind = 'writable' | 'readonly' | 'method';

const metaEnv = (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env;

export const IS_DEV: boolean =
    typeof metaEnv?.DEV === 'boolean'
        ? metaEnv.DEV
        : typeof process !== 'undefined'
          ? process.env?.NODE_ENV !== 'production'
          : false;

const warnedKeys = new Set<string>();

/**
 * Emits a synchronous `console.warn` at most once per `key` in development.
 * Synchronous logging preserves React 19 Owner Stacks.
 */
export function warnOnce(key: string, message: string): void {
    if (!IS_DEV || warnedKeys.has(key)) {
        return;
    }
    warnedKeys.add(key);
    console.warn(message);
}

/**
 * Clears the deduplication cache used by `warnOnce`. Intended for unit tests.
 */
export function resetWarningsForTests(): void {
    warnedKeys.clear();
}

const protoPropCache = new WeakMap<object, Map<string, ProtoPropKind>>();

function getProtoPropMap(proto: object | null): Map<string, ProtoPropKind> | null {
    if (proto === null || proto === Object.prototype || proto === EventHandler.prototype) {
        return null;
    }

    const cached = protoPropCache.get(proto);
    if (cached !== undefined) {
        return cached;
    }

    const map = new Map<string, ProtoPropKind>();
    let cur: object | null = proto;

    while (cur !== null && cur !== Object.prototype && cur !== EventHandler.prototype) {
        const names = Object.getOwnPropertyNames(cur);
        for (let i = 0; i < names.length; i++) {
            const name = names[i];
            if (name === 'constructor' || map.has(name)) {
                continue;
            }
            const desc = Object.getOwnPropertyDescriptor(cur, name);
            if (!desc) {
                continue;
            }
            if (desc.get !== undefined || desc.set !== undefined) {
                map.set(name, desc.set !== undefined ? 'writable' : 'readonly');
            } else if (typeof desc.value === 'function') {
                map.set(name, 'method');
            } else {
                map.set(name, desc.writable === false ? 'readonly' : 'writable');
            }
        }
        cur = Object.getPrototypeOf(cur) as object | null;
    }

    protoPropCache.set(proto, map);
    return map;
}

/**
 * Classifies `key` on `target` by checking own descriptors first, then lazily
 * walking the prototype chain stopping before `EventHandler.prototype` and `Object.prototype`.
 */
function validateWritableProp(target: object, key: string): ProtoPropKind | 'unknown' {
    const own = Object.getOwnPropertyDescriptor(target, key);
    if (own !== undefined) {
        if (own.get !== undefined || own.set !== undefined) {
            return own.set !== undefined ? 'writable' : 'readonly';
        }
        // A function here is a callback field, such as a script's `onHit = null`, not a method
        return own.writable === false ? 'readonly' : 'writable';
    }

    const proto = Object.getPrototypeOf(target) as object | null;
    const map = getProtoPropMap(proto);
    if (map !== null) {
        const kind = map.get(key);
        if (kind !== undefined) {
            return kind;
        }
    }

    return 'unknown';
}

function levenshteinBounded(a: string, b: string, maxDist: number): number {
    const m = a.length;
    const n = b.length;
    if (Math.abs(m - n) > maxDist) {
        return maxDist + 1;
    }
    if (m === 0) {
        return n;
    }
    if (n === 0) {
        return m;
    }

    let prev: number[] = [];
    let curr: number[] = [];
    for (let j = 0; j <= n; j++) {
        prev.push(j);
        curr.push(0);
    }

    for (let i = 1; i <= m; i++) {
        curr[0] = i;
        let rowMin = i;
        const ai = a.charCodeAt(i - 1);
        for (let j = 1; j <= n; j++) {
            const cost = ai === b.charCodeAt(j - 1) ? 0 : 1;
            const del = prev[j] + 1;
            const ins = curr[j - 1] + 1;
            const sub = prev[j - 1] + cost;
            const v = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
            curr[j] = v;
            if (v < rowMin) {
                rowMin = v;
            }
        }
        if (rowMin > maxDist) {
            return maxDist + 1;
        }
        const tmp = prev;
        prev = curr;
        curr = tmp;
    }

    return prev[n];
}

/**
 * Finds the closest writable property name on `target` within Levenshtein distance `<= maxDistance`
 * (defaults to `2`). Ignores internal `_`-prefixed properties.
 */
function findClosestProp(target: object, key: string, maxDistance = 2, extraKeys?: Iterable<string>): string | null {
    if (key.length === 0) {
        return null;
    }

    const lowerKey = key.toLowerCase();
    let bestName: string | null = null;
    let bestDist = maxDistance + 1;

    const consider = (candidate: string): void => {
        if (candidate.charCodeAt(0) === 95 || candidate === key) {
            return;
        }
        const dist = levenshteinBounded(lowerKey, candidate.toLowerCase(), bestDist - 1);
        if (dist < bestDist) {
            bestDist = dist;
            bestName = candidate;
        }
    };

    if (extraKeys !== undefined) {
        for (const k of extraKeys) {
            consider(k);
        }
    }

    const ownKeys = Object.keys(target);
    for (let i = 0; i < ownKeys.length; i++) {
        const k = ownKeys[i];
        const desc = Object.getOwnPropertyDescriptor(target, k);
        if (
            desc &&
            typeof desc.value !== 'function' &&
            (desc.set !== undefined || (!desc.get && desc.writable !== false))
        ) {
            consider(k);
        }
    }

    const proto = Object.getPrototypeOf(target) as object | null;
    const map = getProtoPropMap(proto);
    if (map !== null) {
        for (const [k, kind] of map) {
            if (kind === 'writable') {
                consider(k);
            }
        }
    }

    return bestName;
}

// Atomic construction and ordinary writes share this check. Production skips the same props, without a warning.
export function canWriteProp(node: HostNode, target: object, key: string, desc?: TargetDescriptor): boolean {
    if (desc?.props?.[key]?.set) return true;
    const access = validateWritableProp(target, key);
    if (access === 'writable') return true;

    const warningKey = `${node.descriptorKey}:${access}:${key}`;
    const name = `"${key}" on "${node.descriptorKey}"`;
    if (access === 'unknown') {
        if (!IS_DEV) return true;
        const extraKeys = desc?.props ? Object.keys(desc.props) : undefined;
        const closest = findClosestProp(target, key, 2, extraKeys);
        if (closest !== null || (node.kind !== HOST_SCRIPT && node.kind !== HOST_RESOURCE)) {
            const hint = closest !== null ? ` Did you mean "${closest}"?` : '';
            warnOnce(warningKey, `[@playcanvas/react] Unknown prop ${name}.${hint}`);
        }
        return true;
    }
    const reason = access === 'readonly' ? 'read-only and was skipped' : 'a method and cannot be set as a prop';
    warnOnce(warningKey, `[@playcanvas/react] Prop ${name} is ${reason}.`);
    return false;
}
