import type { PickFunction, PickHit } from '../../runtime/pointer.ts';

/** Stands in for picking on the GPU: returns the hit a test set, and counts the picks. */
export function createMockPicker(resolver?: (x: number) => ReturnType<PickFunction>) {
    let next: PickHit | null = null;
    let count = 0;
    return {
        pick: ((x) => {
            count++;
            return resolver ? resolver(x) : next;
        }) as PickFunction,
        setNextHit(hit: PickHit | null) {
            next = hit;
        },
        get pickCount() {
            return count;
        },
        resetPickCount() {
            count = 0;
        }
    };
}
