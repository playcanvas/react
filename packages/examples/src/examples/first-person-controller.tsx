// Ported from https://github.com/playcanvas/web-components/blob/main/examples/first-person-controller.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Collision, RigidBody, Script } from '@playcanvas/react/components';
import { usePhysics } from '@playcanvas/react/hooks';
import { DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU } from 'playcanvas';
import type { Entity as PcEntity } from 'playcanvas';
import { FirstPersonController as FirstPersonControllerScript } from 'playcanvas/scripts/esm/first-person-controller.mjs';
import { useState } from 'react';

import { asset } from '../assets.ts';
import { Model } from '../lib/Model.tsx';
import { Sky } from '../lib/Sky.tsx';
import { Wasm } from '../lib/Wasm.tsx';
import { StaticBody } from '../scripts/static-body.mjs';

// <pc-app> with no `backend` asks for WebGPU and falls back to WebGL 2. <Application> asks for
// WebGL 2 alone unless told.
const DEVICE_TYPES = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2];

export default function FirstPersonController() {
    // The original starts once every asset has loaded. Here the map arrives while the scene is
    // already running, so the controller waits for it: a player with no ground under it falls
    // for good.
    const [map, setMap] = useState(false);

    return (
        <Application usePhysics deviceTypes={DEVICE_TYPES}>
            <Sky src={asset('skies/autumn-field-puresky.webp')} lighting />
            {map && <Controller />}
            <Wasm modules={['Basis']}>
                <Model name="map" src={asset('models/fps-map.glb')} onReady={() => setMap(true)}>
                    <Script script={StaticBody} />
                </Model>
            </Wasm>
        </Application>
    );
}

function Controller() {
    const { isPhysicsLoaded } = usePhysics();
    const [camera, setCamera] = useState<PcEntity | null>(null);

    return (
        <Entity name="controller" position={[5, 2, 10]}>
            <Entity name="camera" ref={setCamera} position={[0, 0.8, 0]}>
                <Camera />
            </Entity>
            <Collision type="capsule" radius={0.5} height={1.8} />
            <RigidBody type="dynamic" angularFactor={[0, 0, 0]} mass={100} friction={0.5} restitution={0} />
            {/* The script takes the entity's collision and rigid body as it finds them and adds
                its own if there are none, so it waits for physics to have put them there. */}
            {isPhysicsLoaded && camera && <Script script={FirstPersonControllerScript} camera={camera} />}
        </Entity>
    );
}
