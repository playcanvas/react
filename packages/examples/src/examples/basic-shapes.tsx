// Ported from https://github.com/playcanvas/web-components/blob/main/examples/basic-shapes.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Light, Render, Script } from '@playcanvas/react/components';
import { SHADOW_VSM_16F, Vec2, Vec3 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { useMaterial } from '../lib/Material.ts';
import { XrScripts } from '../lib/XrScripts.tsx';

const FOCUS = new Vec3(0, 0.5, 0);
const PITCH_RANGE = new Vec2(-90, 0);
const ZOOM_RANGE = new Vec2(0.1, 10);

export default function BasicShapes() {
    return (
        <Application>
            <Scene />
        </Application>
    );
}

function Scene() {
    const crimson = useMaterial({ diffuse: 'crimson' });
    const mediumseagreen = useMaterial({ diffuse: 'mediumseagreen' });
    const steelblue = useMaterial({ diffuse: 'steelblue' });
    const hotpink = useMaterial({ diffuse: 'hotpink' });
    const goldenrod = useMaterial({ diffuse: 'goldenrod' });
    const lightgray = useMaterial({ diffuse: 'lightgray' });

    return (
        <>
            <Entity name="camera-root">
                <Entity name="camera" position={[-3, 2, -3]}>
                    <Camera clearColor="lightskyblue" />
                    <Script
                        script={CameraControls}
                        enableFly={false}
                        enablePan={false}
                        focusPoint={FOCUS}
                        pitchRange={PITCH_RANGE}
                        zoomRange={ZOOM_RANGE}
                    />
                </Entity>
                <XrScripts />
            </Entity>
            <Entity name="key-light" position={[3, 5, -3]} rotation={[-45, -45, 0]}>
                <Light type="directional" intensity={0.75} castShadows shadowType={SHADOW_VSM_16F} vsmBias={0.01} />
            </Entity>
            <Entity name="fill-light" position={[0, 2, 0]}>
                <Light type="omni" intensity={0.5} />
            </Entity>
            <Entity name="rim-light" position={[-2, 4, -4]} rotation={[-40, 45, 0]}>
                <Light type="directional" intensity={0.75} castShadows shadowType={SHADOW_VSM_16F} vsmBias={0.01} />
            </Entity>
            <Entity name="box" position={[1.5, 0.5, 0]}>
                <Render type="box" material={crimson} />
            </Entity>
            <Entity name="capsule" position={[0.464, 1, 1.425]}>
                <Render type="capsule" material={mediumseagreen} />
            </Entity>
            <Entity name="cylinder" position={[-1.213, 0.5, 0.881]}>
                <Render type="cylinder" material={hotpink} />
            </Entity>
            <Entity name="cone" position={[-1.213, 0.5, -0.881]}>
                <Render type="cone" material={steelblue} />
            </Entity>
            <Entity name="sphere" position={[0.464, 0.5, -1.425]}>
                <Render type="sphere" material={goldenrod} />
            </Entity>
            <Entity name="plane" scale={[7, 1, 7]}>
                <Render type="plane" material={lightgray} />
            </Entity>
        </>
    );
}
