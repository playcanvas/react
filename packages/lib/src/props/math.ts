import { Asset, Color, Mat4, Quat, Vec2, Vec3, Vec4 } from 'playcanvas';

import { parseColorInto } from './color.ts';
import type { PropCoercion } from './types.ts';

export function isNumericArrayLike(value: unknown): value is ArrayLike<number> {
    if (Array.isArray(value)) {
        return true;
    }
    return ArrayBuffer.isView(value) && !(value instanceof DataView);
}

function coerceVec2Into(value: unknown, out: Vec2): boolean {
    if (value instanceof Vec2) {
        out.copy(value);
        return true;
    }
    if (isNumericArrayLike(value)) {
        if (value.length < 2) return false;
        out.set(value[0], value[1]);
        return true;
    }
    if (value !== null && typeof value === 'object') {
        const obj = value as { x?: unknown; y?: unknown };
        if (typeof obj.x === 'number' && typeof obj.y === 'number') {
            out.set(obj.x, obj.y);
            return true;
        }
    }
    return false;
}

export function coerceVec3Into(value: unknown, out: Vec3): boolean {
    if (value instanceof Vec3) {
        out.copy(value);
        return true;
    }
    if (isNumericArrayLike(value)) {
        if (value.length < 3) return false;
        out.set(value[0], value[1], value[2]);
        return true;
    }
    if (value !== null && typeof value === 'object') {
        const obj = value as { x?: unknown; y?: unknown; z?: unknown };
        if (typeof obj.x === 'number' && typeof obj.y === 'number' && typeof obj.z === 'number') {
            out.set(obj.x, obj.y, obj.z);
            return true;
        }
    }
    return false;
}

function coerceVec4Into(value: unknown, out: Vec4): boolean {
    if (value instanceof Vec4) {
        out.copy(value);
        return true;
    }
    if (isNumericArrayLike(value)) {
        if (value.length < 4) return false;
        out.set(value[0], value[1], value[2], value[3]);
        return true;
    }
    if (value !== null && typeof value === 'object') {
        const obj = value as { x?: unknown; y?: unknown; z?: unknown; w?: unknown };
        if (
            typeof obj.x === 'number' &&
            typeof obj.y === 'number' &&
            typeof obj.z === 'number' &&
            typeof obj.w === 'number'
        ) {
            out.set(obj.x, obj.y, obj.z, obj.w);
            return true;
        }
    }
    return false;
}

export function coerceQuatInto(value: unknown, out: Quat): boolean {
    if (value instanceof Quat) {
        out.copy(value);
        return true;
    }
    if (isNumericArrayLike(value)) {
        if (value.length === 4) {
            out.set(value[0], value[1], value[2], value[3]);
            return true;
        }
        if (value.length === 3) {
            out.setFromEulerAngles(value[0], value[1], value[2]);
            return true;
        }
        return false;
    }
    if (value !== null && typeof value === 'object') {
        const obj = value as { x?: unknown; y?: unknown; z?: unknown; w?: unknown };
        if (
            typeof obj.x === 'number' &&
            typeof obj.y === 'number' &&
            typeof obj.z === 'number' &&
            typeof obj.w === 'number'
        ) {
            out.set(obj.x, obj.y, obj.z, obj.w);
            return true;
        }
    }
    return false;
}

function coerceMat4Into(value: unknown, out: Mat4): boolean {
    if (value instanceof Mat4) {
        out.copy(value);
        return true;
    }
    if (isNumericArrayLike(value)) {
        if (value.length < 16) return false;
        const data = out.data;
        for (let i = 0; i < 16; i++) {
            data[i] = value[i];
        }
        return true;
    }
    return false;
}

export function coerceAssetId(value: unknown): unknown {
    if (value instanceof Asset) {
        return value.id;
    }
    return value;
}

function convert<T>(value: unknown, out: T, write: (value: unknown, out: T) => boolean): unknown {
    return write(value, out) ? out : value;
}

// PlayCanvas setters can retain their argument and skip same-reference writes.
export function coerceValueFresh(value: unknown, coercion: PropCoercion): unknown {
    if (value == null) return value;
    switch (coercion) {
        case 'assetId':
            return coerceAssetId(value);
        case 'color':
            return convert(value, new Color(), parseColorInto);
        case 'vec2':
            return convert(value, new Vec2(), coerceVec2Into);
        case 'vec3':
            return convert(value, new Vec3(), coerceVec3Into);
        case 'vec4':
            return convert(value, new Vec4(), coerceVec4Into);
        case 'quat':
            return convert(value, new Quat(), coerceQuatInto);
        case 'mat4':
            return convert(value, new Mat4(), coerceMat4Into);
    }
}

function detectMathCoercion(current: unknown): PropCoercion | null {
    if (current instanceof Vec3) return 'vec3';
    if (current instanceof Color) return 'color';
    if (current instanceof Vec2) return 'vec2';
    if (current instanceof Vec4) return 'vec4';
    if (current instanceof Quat) return 'quat';
    if (current instanceof Mat4) return 'mat4';
    return null;
}

/**
 * Generic fallback for unlisted properties (`StandardMaterial`, `Camera`, `Button`,
 * `LayoutGroup`, `Scene`, `Sky`, `Fog`, custom `Script`s, future PlayCanvas classes):
 * detects PlayCanvas math instances via `instanceof` and assigns a freshly coerced
 * instance (preventing aliasing and `===` setter skips automatically).
 */
export function applyUnknownProp(target: Record<string, unknown>, key: string, value: unknown): void {
    const current = value == null ? null : target[key];
    const kind = current && typeof current === 'object' ? detectMathCoercion(current) : null;
    target[key] = kind ? coerceValueFresh(value, kind) : value;
}

/**
 * Snapshots a default property value so later mutations to the live engine
 * object cannot corrupt the saved baseline.
 */
export function cloneSnapshotValue(value: unknown): unknown {
    if (value === null || value === undefined || typeof value !== 'object') {
        return value;
    }
    if (Array.isArray(value)) {
        return value.slice();
    }
    if (ArrayBuffer.isView(value)) {
        if (value instanceof DataView) {
            return value;
        }
        return (value as unknown as { slice: () => unknown }).slice();
    }
    if (
        value instanceof Vec3 ||
        value instanceof Color ||
        value instanceof Vec2 ||
        value instanceof Vec4 ||
        value instanceof Quat ||
        value instanceof Mat4
    ) {
        return value.clone();
    }
    return value;
}
