import {
    Application,
    Camera,
    Collision,
    Entity,
    Environment,
    Light,
    Model,
    RigidBody,
    Script,
    useAssets
} from '@playcanvas/react';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { Vec2 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { Grid } from 'playcanvas/scripts/esm/grid.mjs';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';

const DECODERS = { meshopt: { decoder: MeshoptDecoder } };

const ASSETS = [
    {
        src: asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp'),
        type: 'texture',
        options: { encoding: 'rgbe' as const }
    },
    { src: asset('models/playcanvas-cube.glb'), type: 'container' }
] as const;

const ZOOM_RANGE = new Vec2(0.1, 100);

export default function BasicPhysics() {
    return (
        <Application physics decoders={DECODERS}>
            <Scene />
        </Application>
    );
}

function Scene() {
    const [sky, cube] = useAssets(ASSETS);

    return (
        <>
            <Environment src={sky} encoding="rgbe" lighting showSkybox={false} />
            <Entity name="camera-root">
                <Entity name="camera" position={[5, 3, 5]}>
                    <Camera clearColor="#222222" />
                    <Script script={CameraControls} zoomRange={ZOOM_RANGE} />
                </Entity>
                <XrScripts />
            </Entity>
            <Entity name="light" rotation={[45, 45, 0]}>
                <Light type="directional" castShadows />
            </Entity>
            <Model name="box1" asset={cube} position={[0, 4, 0]}>
                <Collision type="box" />
                <RigidBody type="dynamic" restitution={0.9} />
            </Model>
            <Model name="box2" asset={cube} position={[0, 2, 0]}>
                <Collision type="box" />
                <RigidBody type="dynamic" restitution={0.9} />
            </Model>
            <Entity name="ground">
                <Collision type="box" halfExtents={[100, 0.5, 100]} linearOffset={[0, -0.5, 0]} />
                <RigidBody />
                <Script script={Grid} />
            </Entity>
        </>
    );
}
