import { Application, Camera, Entity, Environment, Light, Model, Script, useAssets } from '@playcanvas/react';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { Vec2 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';
import { Rotate } from '../scripts/rotate.mjs';

const DECODERS = { meshopt: { decoder: MeshoptDecoder } };

const ASSETS = [
    {
        src: asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp'),
        type: 'texture',
        options: { encoding: 'rgbe' as const }
    },
    { src: asset('models/playcanvas-cube.glb'), type: 'container' }
] as const;

const ZOOM_RANGE = new Vec2(1, 10);

export default function GlbLoader() {
    return (
        <Application decoders={DECODERS}>
            <Scene />
        </Application>
    );
}

function Scene() {
    const [sky, cube] = useAssets(ASSETS);

    return (
        <>
            <Environment src={sky} encoding="rgbe" lighting />
            <Entity name="camera-root">
                <Entity name="camera" position={[0, 0, 3]}>
                    <Camera />
                    <Script script={CameraControls} enableFly={false} enablePan={false} zoomRange={ZOOM_RANGE} />
                </Entity>
                <XrScripts />
            </Entity>
            <Entity name="light" rotation={[45, 0, 0]}>
                <Light type="directional" />
            </Entity>
            <Model name="cube" asset={cube}>
                <Script script={Rotate} />
            </Model>
        </>
    );
}
