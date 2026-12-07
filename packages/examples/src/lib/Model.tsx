import { Entity } from '@playcanvas/react';
import { Render } from '@playcanvas/react/components';
import { useModel, useParent } from '@playcanvas/react/hooks';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { meshoptInitialize } from 'playcanvas';
import type { Asset, Entity as PcEntity } from 'playcanvas';
import { createContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { ComponentProps, ReactNode } from 'react';

// Gives the engine the decoder for models compressed with meshoptimizer, as `<pc-asset>` does when
// it is imported. Without it such a model fails to load.
meshoptInitialize({ decoder: MeshoptDecoder });

/**
 * What a `<Model>` tells the `<Node>`s inside it: where the instantiated GLB is, the way
 * `pc-model.contentEntity` does. A new value means a new instance.
 */
export const ModelContext = createContext<{ content: () => PcEntity | null } | null>(null);

/**
 * The equivalent of `<pc-model asset>`: an entity holding an instance of a
 * GLB. Children (scripts, components) attach to that entity; a `<Node>` among
 * them (`Node.tsx`) reaches a node inside the GLB. `onReady` gives
 * the page the entity and the asset once the model is in the scene, the way
 * the originals use `whenReady('pc-model')`. Pointer handlers go to the entity,
 * as `onclick` and friends on a `<pc-model>` do.
 */
export function Model({
    src,
    name,
    onReady,
    children,
    ...transform
}: {
    src: string;
    name?: string;
    position?: [number, number, number];
    rotation?: [number, number, number];
    scale?: [number, number, number];
    onReady?: (entity: PcEntity, asset: Asset) => void;
    children?: ReactNode;
} & Pick<
    ComponentProps<typeof Entity>,
    'onPointerDown' | 'onPointerUp' | 'onPointerOver' | 'onPointerOut' | 'onClick'
>) {
    const { asset } = useModel(src);
    const entity = useRef<PcEntity>(null);
    const ready = useRef(onReady);
    // A layout effect, so it has run before the effect below reads it.
    useLayoutEffect(() => {
        ready.current = onReady;
    });

    useEffect(() => {
        if (asset && entity.current) ready.current?.(entity.current, asset);
    }, [asset]);

    if (!asset) return null;
    return (
        <Entity ref={entity} name={name} {...transform}>
            <Render type="asset" asset={asset} />
            <Content asset={asset}>{children}</Content>
        </Entity>
    );
}

/** Publishes where the instance is to the `<Node>`s among a model's children. */
function Content({ asset, children }: { asset: Asset; children?: ReactNode }) {
    const host = useParent();
    // <Render type="asset"> puts an entity of its own under the model's, first, and the GLB's
    // root under that.
    const model = useMemo(
        () => ({ content: () => (host.children[0]?.children[0] as PcEntity | undefined) ?? null }),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- a new asset is a new instance, which the <Node>s must bind again
        [host, asset]
    );
    return <ModelContext.Provider value={model}>{children}</ModelContext.Provider>;
}
