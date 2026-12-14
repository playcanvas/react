const MAX_INLINE_ARRAY_LENGTH = 32;

interface EqualsComparable {
    equals: (other: unknown) => boolean;
}

/**
 * Zero-allocation equality check for React prop diffing:
 * 1. `a === b || (a !== a && b !== b)` (`+0 === -0`, `NaN === NaN`)
 * 2. Flat arrays (`length <= 32`) scalar element loop
 * 3. Same-constructor small TypedArrays (`length <= 32`) scalar element loop
 * 4. Same-constructor PlayCanvas math objects exposing `.equals(other)`
 */
export function propValuesEqual(a: unknown, b: unknown): boolean {
    if (a === b) {
        return true;
    }
    if (a !== a && b !== b) {
        return true;
    }
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
        return false;
    }

    if (Array.isArray(a)) {
        if (!Array.isArray(b)) {
            return false;
        }
        const len = a.length;
        if (len !== b.length || len > MAX_INLINE_ARRAY_LENGTH) {
            return false;
        }
        for (let i = 0; i < len; i++) {
            const ai = a[i];
            const bi = b[i];
            if (ai !== bi && !(ai !== ai && bi !== bi)) {
                return false;
            }
        }
        return true;
    }

    if (Array.isArray(b)) {
        return false;
    }

    if (a.constructor !== b.constructor) {
        return false;
    }

    if (ArrayBuffer.isView(a)) {
        if (a instanceof DataView) {
            return false;
        }
        const ta = a as unknown as ArrayLike<number | bigint>;
        const tb = b as unknown as ArrayLike<number | bigint>;
        const len = ta.length;
        if (len !== tb.length || len > MAX_INLINE_ARRAY_LENGTH) {
            return false;
        }
        for (let i = 0; i < len; i++) {
            const ai = ta[i];
            const bi = tb[i];
            if (ai !== bi && !(ai !== ai && bi !== bi)) {
                return false;
            }
        }
        return true;
    }

    if (typeof (a as Partial<EqualsComparable>).equals === 'function') {
        return Boolean((a as EqualsComparable).equals(b));
    }

    return false;
}
