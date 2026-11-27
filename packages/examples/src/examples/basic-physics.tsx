// Ported from https://github.com/playcanvas/web-components/blob/main/examples/basic-physics.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Collision, Light, RigidBody, Script } from '@playcanvas/react/components';
import { Vec2 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { Grid } from 'playcanvas/scripts/esm/grid.mjs';
import { useState } from 'react';

import { asset } from '../assets.ts';
import { Model } from '../lib/Model.tsx';
import { Sky } from '../lib/Sky.tsx';
import { XrScripts } from '../lib/XrScripts.tsx';

const ZOOM_RANGE = new Vec2(0.1, 100);

export default function BasicPhysics() {
    // The original builds its scene once every asset has loaded, so its bodies enter the physics
    // world in document order: box1, box2, ground. That order decides how the boxes bounce off
    // each other, so the ground waits for the boxes here. See notes/basic-physics.md.
    const [ready, setReady] = useState({ box1: false, box2: false });

    // Every <Collision> names its type: <pc-collision> defaults to a box, and <Collision> with no
    // type builds no shape at all (notes/basic-physics.md).
    return (
        <Application usePhysics>
            <Sky src={asset('skies/octagon-lamps-photo-studio-2k.hdr')} enabled={false} lighting />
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
            <Model
                name="box1"
                src={asset('models/playcanvas-cube.glb')}
                position={[0, 4, 0]}
                onReady={() => setReady((r) => ({ ...r, box1: true }))}
            >
                <Collision type="box" />
                <RigidBody type="dynamic" restitution={0.9} />
            </Model>
            <Model
                name="box2"
                src={asset('models/playcanvas-cube.glb')}
                position={[0, 2, 0]}
                onReady={() => setReady((r) => ({ ...r, box2: true }))}
            >
                <Collision type="box" />
                <RigidBody type="dynamic" restitution={0.9} />
            </Model>
            {ready.box1 && ready.box2 && (
                <Entity name="ground">
                    <Collision type="box" halfExtents={[100, 0.5, 100]} linearOffset={[0, -0.5, 0]} />
                    <RigidBody />
                    <Script script={Grid} />
                </Entity>
            )}
        </Application>
    );
}
