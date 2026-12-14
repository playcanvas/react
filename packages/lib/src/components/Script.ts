import type * as pc from 'playcanvas';
import { createElement } from 'react';
import type { ReactElement, Ref } from 'react';

import { HOST_SCRIPT } from '../reconciler/host-types.ts';
import type { IsAny } from '../types/props.ts';
import type { ScriptConstructor, ScriptProps } from '../types/scripts.ts';

const scriptClassIds = new WeakMap<object, number>();
let nextScriptClassId = 1;

function getScriptClassKey(script: unknown): string {
    if (typeof script !== 'function' && (typeof script !== 'object' || script === null)) {
        return 'script:0';
    }
    let id = scriptClassIds.get(script);
    if (id === undefined) {
        id = nextScriptClassId++;
        scriptClassIds.set(script, id);
    }
    return `script:${id}`;
}

/**
 * Attaches a PlayCanvas `Script` class to the nearest parent `<Entity>`.
 * Infers writable script properties and `ref` type from `script={ScriptClass}`,
 * while supporting `attributes` and untyped `.mjs` scripts as an escape hatch.
 */
export function Script<T extends pc.Script = pc.Script>(props: ScriptProps<T>): ReactElement;
export function Script<C extends ScriptConstructor<pc.Script>>(
    props: {
        script: C;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped .mjs script ref fallback
        ref?: Ref<IsAny<C> extends true ? any : pc.Script>;
        enabled?: boolean;
        /** Escape hatch for legacy or untyped JS script attributes */
        attributes?: Record<string, unknown>;
    } & (IsAny<C> extends true ? Record<string, unknown> : never)
): ReactElement;
export function Script<T extends pc.Script = pc.Script>({
    script,
    ref,
    attributes,
    ...restProps
}: ScriptProps<T>): ReactElement {
    // Keying the internal host fiber by ScriptClass ensures swapping script={A} -> script={B}
    // cleanly unmounts A, runs React 19 ref cleanups, mounts B, and attaches ref to B.
    const hostKey = getScriptClassKey(script);

    return createElement(
        HOST_SCRIPT as never,
        {
            ...attributes,
            ...restProps,
            key: hostKey,
            __script: script,
            ref
        } as never
    );
}
