import { HOST_RESOURCE } from './host-types.ts';
import type { HostNode, RenderContainer, ResourceNode } from './host-types.ts';

const disposedResources = new WeakSet<object>();

export function safeDisposeResource(resource: unknown, disposeFn: ((target: unknown) => void) | null): void {
    if (resource === null || resource === undefined) {
        return;
    }
    if (typeof resource === 'object') {
        if (disposedResources.has(resource)) {
            return;
        }
        disposedResources.add(resource);
    }
    if (disposeFn) {
        disposeFn(resource);
    } else if (typeof resource === 'object' && typeof (resource as { destroy?: unknown }).destroy === 'function') {
        (resource as { destroy: () => void }).destroy();
    }
}

export function readAttachment(props: Record<string, unknown>): ResourceNode['attach'] {
    const attach = props.__attach;
    return typeof attach === 'function' || typeof attach === 'string' ? (attach as ResourceNode['attach']) : null;
}

export function queueResourceUpdate(node: HostNode | null, container: RenderContainer): void {
    if (node?.kind === HOST_RESOURCE && node.mounted && node.afterUpdate) {
        node.dirty = true;
        container.dirtyResources.add(node);
    }
}

// Multiple children can assign the same property. If a lower assignment goes away
// first, the one above it must restore the next live value, never the disposed child.
interface Assignment {
    key: string;
    previous: unknown;
}

const assignments = new WeakMap<object, Assignment[]>();

function assignProperty(parent: Record<string, unknown>, key: string, value: unknown): () => void {
    const active = assignments.get(parent) ?? [];
    const assignment = { key, previous: parent[key] };
    parent[key] = value;
    active.push(assignment);
    assignments.set(parent, active);

    return () => {
        const index = active.lastIndexOf(assignment);
        if (index === -1) return;
        active.splice(index, 1);
        for (let i = index; i < active.length; i++) {
            const next = active[i];
            if (next.key !== key) continue;
            if (next.previous === value) next.previous = assignment.previous;
            return;
        }
        // A script may have taken ownership since the last commit.
        if (parent[key] === value) parent[key] = assignment.previous;
    };
}

export function setAttachment(node: ResourceNode, attach: ResourceNode['attach'], container: RenderContainer): void {
    const cleanup = node.detachCleanup;
    node.detachCleanup = null;
    cleanup?.();
    node.attach = attach;

    const parent = node.parent?.target;
    const resource = node.target;
    if (parent == null) return;

    if (typeof attach === 'function') {
        const detach = attach(parent, resource, node);
        node.detachCleanup = typeof detach === 'function' ? detach : null;
    } else if (typeof attach === 'string' && typeof parent === 'object') {
        node.detachCleanup = assignProperty(parent as Record<string, unknown>, attach, resource);
    }
    queueResourceUpdate(node.parent, container);
}
