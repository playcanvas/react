// Ported from https://github.com/playcanvas/web-components/blob/main/examples/basic-splat.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, GSplat, Script } from '@playcanvas/react/components';
import { useSplat } from '@playcanvas/react/hooks';
import { Vec2, Vec3 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { asset } from '../assets.ts';
import { Sky } from '../lib/Sky.tsx';
import { XrScripts } from '../lib/XrScripts.tsx';

// <pc-app antialias="false" depth-buffer="false" stencil-buffer="false">
const DEVICE = { antialias: false, depth: false, stencil: false };

const FOCUS = new Vec3(0, 2, 0);
const PITCH_RANGE = new Vec2(-90, 0);
const ZOOM_RANGE = new Vec2(0.5, 3);

export default function BasicSplat() {
    return (
        <Application graphicsDeviceOptions={DEVICE} maxPixelRatio={1}>
            <Sky
                src={asset('skies/sepulchral-chapel-rotunda-4k.webp')}
                type="dome"
                center={[0, 0.1, 0]}
                scale={[20, 20, 20]}
                lighting
            />
            <Entity name="camera-root">
                <Entity name="camera" position={[0, 2, 3.5]}>
                    <Camera />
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
            <Statue />
        </Application>
    );
}

function Statue() {
    const { asset: angel } = useSplat(asset('splats/statues/angel.sog'));
    if (!angel) return null;
    return (
        <Entity name="statue" position={[0, 1, 0]} rotation={[0, -45, 180]}>
            {/* <GSplat> turns unified rendering off unless told otherwise; <pc-gsplat> leaves the engine's default, on. */}
            <GSplat asset={angel} unified />
        </Entity>
    );
}
