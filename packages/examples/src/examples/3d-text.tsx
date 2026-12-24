import { Application, Camera, Entity, Light, Script, useBinary } from '@playcanvas/react';
import { Vec2, Vec3 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { Grid } from 'playcanvas/scripts/esm/grid.mjs';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';
import { Text3D } from '../scripts/text3d.mjs';

const FOCUS = new Vec3(0, 0.5, 0);
const ZOOM_RANGE = new Vec2(0.1, 10);

export default function Text3d() {
    return (
        <Application>
            <Scene />
        </Application>
    );
}

function Scene() {
    const arial = useBinary(asset('fonts/arial.ttf'));

    return (
        <>
            <Entity name="camera-root">
                <Entity name="camera" position={[-2, 1, 5]}>
                    <Camera clearColor="black" />
                    <Script script={CameraControls} focusPoint={FOCUS} zoomRange={ZOOM_RANGE} />
                </Entity>
                <XrScripts />
            </Entity>
            <Entity name="light" rotation={[45, -35, 0]}>
                <Light type="directional" castShadows shadowResolution={2048} />
            </Entity>
            <Entity name="3d-text">
                <Script script={Text3D} font={arial} text="3D Text" thickness={0.2} />
            </Entity>
            <Entity name="grid">
                <Script script={Grid} />
            </Entity>
        </>
    );
}
