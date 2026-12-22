import type { Script } from 'playcanvas';

import { restoreAllDefaults } from '../props/apply.ts';

import { HOST_COMPONENT, HOST_ENTITY, HOST_RESOURCE, HOST_SCRIPT, HOST_SINGLETON, HOST_SUBITEM } from './host-types.ts';
import type { HostNode, RenderContainer } from './host-types.ts';
import { PHYSICS_SYSTEMS, findNearestEntityNode, hasPointerHandlers, isEntityDestroyed } from './node.ts';
import { safeDisposeResource, setAttachment } from './resource.ts';

/**
 * Bottom-up teardown of a mounted HostNode subtree.
 */
export function unmountSubtree(node: HostNode, container: RenderContainer): void {
    if (!node.mounted) {
        node.parent = null;
        node.container = null;
        return;
    }

    const children = node.children;
    for (let i = children.length - 1; i >= 0; i--) {
        unmountSubtree(children[i], container);
    }

    switch (node.kind) {
        case HOST_ENTITY: {
            const entity = node.target;
            if (!entity) break;
            if (container.pointer && (node.pointerHandlers !== null || hasPointerHandlers(node.props))) {
                container.pointer.unregisterEntity(node);
            }
            const pending = container.pendingActivations.indexOf(node);
            if (pending !== -1) container.pendingActivations.splice(pending, 1);

            node.onUnmount?.(entity, node, container);
            if (isEntityDestroyed(entity, container)) break;
            if (!node.owned) {
                restoreAllDefaults(node);
            } else if (!container.physics?.deferEntityDestroy?.(entity, container)) {
                container.destroyedEntities.add(entity);
                entity.destroy();
            }
            break;
        }
        case HOST_COMPONENT: {
            if (node.orphaned) break;
            const owner = findNearestEntityNode(node.parent);
            if (owner?.componentOwners.get(node.system) === node) owner.componentOwners.delete(node.system);
            if (!node.adopted && PHYSICS_SYSTEMS.has(node.system) && container.physics) {
                container.physics.enqueueRemove(node);
                break;
            }
            const entity = owner?.target;
            if (!entity || isEntityDestroyed(entity, container)) break;
            if (node.adopted) {
                restoreAllDefaults(node);
            } else if ((entity.c as Record<string, unknown>)[node.system] === node.target && node.target) {
                entity.removeComponent(node.system);
            }
            break;
        }
        case HOST_SCRIPT: {
            const owner = findNearestEntityNode(node.parent);
            if (node.orphaned || !owner) break;
            if (owner.scriptOwners.get(node.scriptKey) === node) {
                owner.scriptOwners.delete(node.scriptKey);
                owner.scriptRefCount = owner.scriptOwners.size;
            }
            const entity = owner.target;
            if (!entity || isEntityDestroyed(entity, container)) break;
            if (node.scriptClass) entity.script?.destroy(node.scriptClass as unknown as typeof Script);
            if (owner.ownsScriptComponent && owner.scriptOwners.size === 0 && entity.script?.scripts.length === 0) {
                entity.removeComponent('script');
                owner.ownsScriptComponent = false;
            }
            break;
        }
        case HOST_SUBITEM: {
            const parent = node.parent?.target;
            if (node.target !== null && parent != null) node.adapter?.detach(node.target, parent, node);
            break;
        }
        case HOST_SINGLETON: {
            if (node.orphaned) break;
            if (container.singletons.get(node.slot) === node) container.singletons.delete(node.slot);
            restoreAllDefaults(node);
            break;
        }
        case HOST_RESOURCE: {
            if (node.detachCleanup) setAttachment(node, null, container);
            node.untrackDevice?.();
            node.untrackDevice = null;
            if (node.target !== null) {
                safeDisposeResource(node.target, node.dispose);
            }
            container.dirtyResources.delete(node);
            node.dirty = false;
            break;
        }
    }

    node.target = null;
    node.mounted = false;
    node.parent = null;
    node.container = null;
    container.mutatedInCommit = true;
}
