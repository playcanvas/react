// Ported from https://github.com/playcanvas/web-components/blob/main/examples/physics-cluster.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Collision, Light, Render, RigidBody, Script } from '@playcanvas/react/components';
import { useApp, usePhysics } from '@playcanvas/react/hooks';
import { DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU, TONEMAP_NEUTRAL } from 'playcanvas';
import { CameraFrame, Ssao } from 'playcanvas/scripts/esm/camera-frame.mjs';
import { useEffect, useState } from 'react';

import { asset } from '../assets.ts';
import { useMaterial } from '../lib/Material.ts';
import { Sky } from '../lib/Sky.tsx';
import { FollowPointer } from '../scripts/follow-pointer.mjs';
import { Gravity } from '../scripts/gravity.mjs';

type Vec = [number, number, number];

// <pc-app> with no `backend` asks for WebGPU and falls back to WebGL 2. <Application> defaults to WebGL 2 alone.
const DEVICE_TYPES = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2];

// The original gives cameraFrame's ssao group these values and the rest keep their defaults.
// <Script> assigns a prop whole, so the group here is the script's own with the original's
// values set on it.
const SSAO = Object.assign(new Ssao(), {
    type: 'combine',
    blurEnabled: true,
    intensity: 0.5,
    radius: 2,
    samples: 12,
    power: 6,
    minAngle: 20,
    scale: 1
});

const NO_GRAVITY: Vec = [0, 0, 0];

const rnd = (max: number) => (Math.random() - 0.5) * max;

export default function PhysicsCluster() {
    return (
        <Application usePhysics deviceTypes={DEVICE_TYPES}>
            <SceneGravity gravity={NO_GRAVITY} />
            <Sky src={asset('skies/octagon-lamps-photo-studio-2k.hdr')} enabled={false} lighting />
            <Scene />
        </Application>
    );
}

function Scene() {
    const { isPhysicsLoaded } = usePhysics();
    const mediumseagreen = useMaterial({ diffuse: 'mediumseagreen' });
    // 40 spheres, each with a random start position
    const [spheres] = useState<Vec[]>(() => Array.from({ length: 40 }, () => [rnd(10), rnd(10), rnd(10)]));

    return (
        <>
            <Entity name="camera" position={[0, 0, 5]}>
                <Camera clearColor="lightgray" toneMapping={TONEMAP_NEUTRAL} />
                <Script script={CameraFrame} ssao={SSAO} />
            </Entity>
            {/* Physical Pointer */}
            <Entity name="pointer">
                <Entity scale={[0.5, 0.5, 0.5]}>
                    <Render type="sphere" />
                </Entity>
                <Light type="omni" castShadows />
                <Collision type="sphere" radius={0.25} />
                <RigidBody type="kinematic" restitution={0.9} />
                <Script script={FollowPointer} />
            </Entity>
            {/* The 40 spheres. The original clones them from a <template> once its scene is ready,
                so they come after the pointer. The gravity script pushes its entity's rigid body
                on every frame, and <RigidBody> has none to give until physics has loaded. */}
            {isPhysicsLoaded &&
                spheres.map((position, index) => (
                    <Entity key={index} position={position}>
                        <Render type="sphere" material={mediumseagreen} />
                        <Collision type="sphere" />
                        <RigidBody type="dynamic" angularDamping={0.9} linearDamping={0.9} restitution={0.9} />
                        <Script script={Gravity} />
                    </Entity>
                ))}
        </>
    );
}

/**
 * `<pc-scene gravity>`: the gravity of the physics world.
 *
 * Library gap: `<Application>` leaves `scene` out of its props and has nothing for the rigid
 * body system, so this goes through the app.
 */
function SceneGravity({ gravity: [x, y, z] }: { gravity: Vec }) {
    const app = useApp();
    useEffect(() => {
        app.systems.rigidbody?.gravity.set(x, y, z);
    }, [app, x, y, z]);
    return null;
}
