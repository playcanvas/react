import {
    Application,
    Camera,
    Collision,
    Entity,
    Environment,
    Model,
    RigidBody,
    Script,
    useAssets,
    usePhysics
} from '@playcanvas/react';
import type { Entity as PcEntity } from 'playcanvas';
import { FirstPersonController as FirstPersonControllerScript } from 'playcanvas/scripts/esm/first-person-controller.mjs';
import { useState } from 'react';

import { asset } from '../assets.ts';
import { StaticBody } from '../scripts/static-body.mjs';

const DECODERS = {
    basis: {
        glueUrl: asset('modules/basis/basis.wasm.js'),
        wasmUrl: asset('modules/basis/basis.wasm.wasm'),
        fallbackUrl: asset('modules/basis/basis.js')
    }
};

const ASSETS = [
    { src: asset('skies/autumn-field-puresky-1440.webp'), type: 'texture' },
    { src: asset('models/fps-map.glb'), type: 'container' }
] as const;

export default function FirstPersonController() {
    return (
        <Application physics decoders={DECODERS}>
            <Scene />
        </Application>
    );
}

function Scene() {
    const [sky, mapAsset] = useAssets(ASSETS);
    const physicsReady = usePhysics();

    return (
        <>
            <Environment src={sky} lighting />
            <Model name="map" asset={mapAsset}>
                {physicsReady && <Script script={StaticBody} />}
            </Model>
            <Controller />
        </>
    );
}

function Controller() {
    const physicsReady = usePhysics();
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
            {physicsReady && camera && <Script script={FirstPersonControllerScript} camera={camera} />}
        </Entity>
    );
}
