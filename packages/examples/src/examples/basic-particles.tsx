import { Application, Camera, Entity, ParticleSystem, useAssets } from '@playcanvas/react';
import type { ComponentProps } from '@playcanvas/react';

import { asset } from '../assets.ts';

const ASSETS = [
    { src: asset('particles/snowflake.webp'), type: 'texture', options: { data: { srgb: true } } },
    { src: asset('particles/spark.webp'), type: 'texture', options: { data: { srgb: true } } },
    { src: asset('particles/snow.json'), type: 'json' },
    { src: asset('particles/sparks.json'), type: 'json' }
] as const;

export default function BasicParticles() {
    return (
        <Application>
            <BasicParticlesScene />
        </Application>
    );
}

function BasicParticlesScene() {
    const [snowflake, spark, snow, sparks] = useAssets(ASSETS);

    const snowProps = snow.resource as ComponentProps<'particlesystem'>;
    const sparksProps = sparks.resource as ComponentProps<'particlesystem'>;

    return (
        <>
            {/* Camera */}
            <Entity name="camera" position={[0, 0, 10]}>
                <Camera clearColor="black" />
            </Entity>

            {/* Snow */}
            <Entity name="snow" position={[0, 5, 0]}>
                <ParticleSystem {...snowProps} colorMapAsset={snowflake} />
            </Entity>

            {/* Sparks */}
            <Entity name="sparks">
                <ParticleSystem {...sparksProps} colorMapAsset={spark} />
            </Entity>
        </>
    );
}
