import { applyInitialProps, applyPropUpdate } from '../props/apply.ts';

import { HOST_COMPONENT, HOST_ENTITY, HOST_RESOURCE, HOST_SCRIPT, HOST_SINGLETON, HOST_SUBITEM } from './host-types.ts';
import type { EntityNode, HostNode, ResourceNode, ScriptClassConstructor } from './host-types.ts';
import { mountSubtree } from './mount.ts';
import {
    PHYSICS_SYSTEMS,
    getScriptKey,
    hasPointerHandlerDiff,
    hasPointerHandlers,
    resolveUserEnabled
} from './node.ts';
import { queueResourceUpdate, readAttachment, setAttachment } from './resource.ts';
import { unmountSubtree } from './unmount.ts';

/**
 * Applies React commit updates to a mounted HostNode.
 */
export function updateNode(
    node: HostNode,
    prevProps: Record<string, unknown>,
    nextProps: Record<string, unknown>
): void {
    node.props = nextProps;
    node.userEnabled = resolveUserEnabled(node, nextProps);

    if (!node.mounted || !node.container) return;

    const container = node.container;
    let changed: boolean;
    switch (node.kind) {
        case HOST_ENTITY: {
            const entity = node.target;
            if (!entity) return;
            node.onCustomUpdate = nextProps.__onCustomUpdate as EntityNode['onCustomUpdate'];
            node.onUnmount = nextProps.__onUnmount as EntityNode['onUnmount'];
            if (container.pointer && hasPointerHandlerDiff(prevProps, nextProps)) {
                const hadHandlers = hasPointerHandlers(prevProps);
                const hasHandlers = hasPointerHandlers(nextProps);
                if (!hadHandlers && hasHandlers) {
                    container.pointer.registerEntity(node);
                } else if (hadHandlers && !hasHandlers) {
                    container.pointer.unregisterEntity(node);
                } else if (hadHandlers) {
                    container.pointer.updateHandlers(node, prevProps, nextProps);
                }
            }

            changed = applyPropUpdate(node, prevProps, nextProps);
            if (node.onCustomUpdate?.(entity, prevProps, nextProps, node) === true) changed = true;
            break;
        }
        case HOST_COMPONENT: {
            if (node.orphaned) return;
            if (node.adopted && node.target) {
                const remove = nextProps.remove === true;
                if (node.removedAdopted !== remove) {
                    node.removedAdopted = remove;
                    if (!remove) applyInitialProps(node, node.target as object, nextProps);
                    syncVisibility(node);
                    return;
                }
                if (remove) return;
            }
            const physics = PHYSICS_SYSTEMS.has(node.system) ? container.physics : null;
            changed = applyPropUpdate(node, prevProps, nextProps, physics ?? undefined);
            break;
        }
        case HOST_SCRIPT: {
            const scriptClass =
                typeof nextProps.__script === 'function' ? (nextProps.__script as ScriptClassConstructor) : null;
            if (scriptClass !== node.scriptClass && node.parent) {
                const parent = node.parent;
                unmountSubtree(node, container);
                node.defaults = null;
                node.scriptClass = scriptClass;
                node.scriptKey = getScriptKey(scriptClass);
                node.orphaned = false;
                node.userEnabled = nextProps.enabled !== false;
                mountSubtree(node, parent, container);
                return;
            }
            if (node.orphaned) return;
            changed = applyPropUpdate(node, prevProps, nextProps);
            break;
        }
        case HOST_SUBITEM: {
            const parent = node.parent?.target;
            if (!node.adapter || node.target === null || parent == null) return;
            changed = node.adapter.update
                ? node.adapter.update(node.target, parent, prevProps, nextProps, node) !== false
                : applyPropUpdate(node, prevProps, nextProps);
            break;
        }
        case HOST_SINGLETON:
            if (node.orphaned) return;
            changed = applyPropUpdate(node, prevProps, nextProps);
            break;
        case HOST_RESOURCE: {
            if (node.target === null) return;
            node.afterUpdate =
                typeof nextProps.__afterUpdate === 'function'
                    ? (nextProps.__afterUpdate as ResourceNode['afterUpdate'])
                    : null;
            node.dispose =
                typeof nextProps.__dispose === 'function' ? (nextProps.__dispose as ResourceNode['dispose']) : null;
            const attach = readAttachment(nextProps);
            const moved = attach !== node.attach;
            if (moved) setAttachment(node, attach, container);
            const mutated = typeof node.target === 'object' && applyPropUpdate(node, prevProps, nextProps);
            if (mutated) queueResourceUpdate(node, container);
            changed = mutated || moved;
            break;
        }
    }
    if (changed) container.mutatedInCommit = true;
}

// Activity and adopted-component removal are independent masks over the requested enabled state.
function syncVisibility(node: HostNode): void {
    if (!node.mounted || !node.target || !node.container) return;
    if (node.kind === HOST_RESOURCE || node.kind === HOST_SUBITEM) return;
    if (node.kind === HOST_SINGLETON && node.slot !== 'sky') return;
    if (node.kind !== HOST_ENTITY && node.orphaned) return;

    const removed = node.kind === HOST_COMPONENT && node.removedAdopted;
    (node.target as { enabled: boolean }).enabled = node.userEnabled && !node.hiddenByActivity && !removed;
    node.container.mutatedInCommit = true;
}

export function setHidden(node: HostNode, hidden: boolean, props = node.props): void {
    node.hiddenByActivity = hidden;
    node.props = props;
    node.userEnabled = resolveUserEnabled(node, props);
    syncVisibility(node);
}
