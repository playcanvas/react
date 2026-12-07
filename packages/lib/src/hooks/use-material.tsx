import { StandardMaterial } from 'playcanvas';
import { useLayoutEffect, useMemo } from 'react';

import type { PublicProps, Serializable } from '../utils/types-utils.ts';
import { createComponentDefinition, applyProps, validatePropsPartial } from '../utils/validation.ts';

import { useApp } from './use-app.tsx';

/**
 * This hook is used to create a material instance and update its properties when the props change.
 * @param {Materialrops} props - The props to pass to the material.
 * @returns {StandardMaterial} material - The material instance.
 * @see https://api.playcanvas.com/engine/classes/StandardMaterial.html
 *
 * @example
 * const material = useMaterial({
 *   diffuse: 'red',
 *   opacity: 0.5,
 * });
 *
 * // use the material
 * <Render type="box" material={material} />
 */
export const useMaterial = (props: MaterialProps): StandardMaterial => {
    const app = useApp();

    const safeProps = validatePropsPartial(props, componentDefinition);

    // Create the material instance only once when 'app' changes
    const material: StandardMaterial = useMemo(() => new StandardMaterial(), [app]);

    // Update material properties when 'props' change
    useLayoutEffect(() => {
        if (material) {
            applyProps(material, componentDefinition.schema, safeProps);
            material.update();
        }
    });

    // Destroy the material when the component unmounts, or with the graphics device if that goes
    // first: <Application> destroys the app before the components inside it clean up. From engine
    // 2.23 a material that has rendered owns a GPU buffer, and it can only be freed while the
    // device exists. The device fires `destroy` so that its resources can free themselves.
    useLayoutEffect(() => {
        const device = app.graphicsDevice;
        let destroyed = false;
        const destroy = () => {
            if (destroyed) return;
            destroyed = true;
            material.destroy();
        };
        device.on('destroy', destroy);

        return () => {
            device.off('destroy', destroy);
            destroy();
        };
    }, [app, material]);

    return material;
};

type MaterialProps = Partial<Serializable<PublicProps<StandardMaterial>>>;

// create a schema for the material props
const componentDefinition = createComponentDefinition<MaterialProps, StandardMaterial>(
    'Material',
    () => new StandardMaterial(),
    (material) => material.destroy(),
    { apiName: 'StandardMaterial' }
);
