import { Entity } from '@playcanvas/react';
import { Render } from '@playcanvas/react/components';
import { useModel } from '@playcanvas/react/hooks';
import type { Asset, Entity as PcEntity } from 'playcanvas';
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';

/**
 * The equivalent of `<pc-model asset>`: an entity holding an instance of a
 * GLB. Children (scripts, components) attach to that entity. `onReady` gives
 * the page the entity and the asset once the model is in the scene, the way
 * the originals use `whenReady('pc-model')`. Pointer handlers go to the entity,
 * as `onclick` and friends on a `<pc-model>` do.
 */
export function Model({ src, name, onReady, children, ...transform }: {
    src: string;
    name?: string;
    position?: [number, number, number];
    rotation?: [number, number, number];
    scale?: [number, number, number];
    onReady?: (entity: PcEntity, asset: Asset) => void;
    children?: ReactNode;
} & Pick<ComponentProps<typeof Entity>, 'onPointerDown' | 'onPointerUp' | 'onPointerOver' | 'onPointerOut' | 'onClick'>) {
    const { asset } = useModel(src);
    const entity = useRef<PcEntity>(null);
    const ready = useRef(onReady);
    ready.current = onReady;

    useEffect(() => {
        if (asset && entity.current) ready.current?.(entity.current, asset);
    }, [asset]);

    if (!asset) return null;
    return (
        <Entity ref={entity} name={name} {...transform}>
            <Render type="asset" asset={asset} />
            {children}
        </Entity>
    );
}
