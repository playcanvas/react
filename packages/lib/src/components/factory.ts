import type * as pc from 'playcanvas';
import { createElement } from 'react';
import type { ReactNode, Ref } from 'react';

import { HOST_COMPONENT, HOST_RESOURCE } from '../reconciler/host-types.ts';
import type { ResourceNode } from '../reconciler/host-types.ts';
import type { ComponentProps } from '../types/components.ts';

/**
 * Creates a typed, tree-shakeable PascalCase React 19 component backed by `pc-component`
 * for any PlayCanvas `ComponentName` (including custom augmented `ComponentSystem`s).
 */
export function createComponent<K extends pc.ComponentName>(system: K) {
    function PlayCanvasComponent({ ref, ...props }: ComponentProps<K>) {
        return createElement(HOST_COMPONENT as never, { ...props, __system: system, ref } as never);
    }
    PlayCanvasComponent.displayName = `PlayCanvas(${system})`;
    return PlayCanvasComponent;
}

/**
 * Zero-registration generic escape hatch for any built-in, future, or custom `ComponentSystem`.
 */
export function Component<K extends pc.ComponentName>({ type, ref, ...props }: { type: K } & ComponentProps<K>) {
    return createElement(HOST_COMPONENT as never, { ...props, key: type, __system: type, ref } as never);
}
Component.displayName = 'PlayCanvas(Component)';

export type ResourceAttach<TParent = unknown, TResource = unknown> =
    string | ((parent: TParent, resource: TResource, node: ResourceNode) => (() => void) | void);

export interface CreateResourceConfig<TResource, TProps extends Record<string, unknown> = Record<string, unknown>> {
    displayName?: string;
    descriptorKey?: string;
    defaultAttach?: ResourceAttach<unknown, TResource>;
    construct: (app: pc.AppBase, props: TProps) => TResource;
    dispose?: (target: TResource) => void;
    afterUpdate?: (target: TResource) => void;
}

export type ResourceComponentProps<TResource, TProps extends Record<string, unknown>> = TProps & {
    attach?: ResourceAttach<unknown, TResource>;
    ref?: Ref<TResource>;
    children?: ReactNode;
};

/**
 * Factory for creating declarative PlayCanvas resource components (`StandardMaterial`, `Texture`, custom GPU objects)
 * backed by the `pc-resource` host archetype.
 */
export function createResource<TResource, TProps extends Record<string, unknown> = Record<string, unknown>>(
    config: CreateResourceConfig<TResource, TProps>
) {
    function PlayCanvasResource({ attach, ref, ...props }: ResourceComponentProps<TResource, TProps>) {
        return createElement(
            HOST_RESOURCE as never,
            {
                ...props,
                __descriptorKey: config.descriptorKey,
                __construct: config.construct,
                __dispose: config.dispose,
                __afterUpdate: config.afterUpdate,
                __attach: attach ?? config.defaultAttach,
                ref
            } as never
        );
    }
    PlayCanvasResource.displayName = config.displayName ?? `PlayCanvasResource(${config.descriptorKey ?? 'resource'})`;
    return PlayCanvasResource;
}

export interface GenericResourceProps<TResource = unknown> {
    construct: (app: pc.AppBase, props: Record<string, unknown>) => TResource;
    dispose?: (target: TResource) => void;
    afterUpdate?: (target: TResource) => void;
    attach?: ResourceAttach<unknown, TResource>;
    descriptorKey?: string;
    ref?: Ref<TResource>;
    children?: ReactNode;
    [key: string]: unknown;
}

/**
 * Zero-registration generic escape hatch for declarative GPU/engine resources.
 */
export function Resource<TResource = unknown>({
    construct,
    dispose,
    afterUpdate,
    attach,
    descriptorKey,
    ref,
    ...props
}: GenericResourceProps<TResource>) {
    return createElement(
        HOST_RESOURCE as never,
        {
            ...props,
            __descriptorKey: descriptorKey,
            __construct: construct,
            __dispose: dispose,
            __afterUpdate: afterUpdate,
            __attach: attach,
            ref
        } as never
    );
}
Resource.displayName = 'PlayCanvas(Resource)';
