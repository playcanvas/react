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

    // Clean up the material when the component unmounts
    useLayoutEffect(() => {
        return () => {
            // <Application> destroys the app, and the graphics device with it, before its
            // children unmount. Destroying a material then throws on the device's lost context.
            if (material && app.graphicsDevice) {
                material.destroy();
            }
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
