import { createElement } from 'react';

import { HOST_ENTITY } from '../reconciler/host-types.ts';
import type { EntityProps } from '../types/components.ts';

/**
 * Declarative PlayCanvas `Entity` node.
 * Creates an owned PlayCanvas `Entity` in the scene graph and destroys it on unmount.
 */
export function Entity({ ref, ...props }: EntityProps) {
    return createElement(HOST_ENTITY as never, { ...props, __owned: true, ref } as never);
}
Entity.displayName = 'PlayCanvas(Entity)';
