import { Application, Camera, Entity, Environment, GSplat, Script, Sky, useAssets } from '@playcanvas/react';
import { Vec2, Vec3 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';

// <pc-app antialias="false" depth-buffer="false" stencil-buffer="false">
const DEVICE = { antialias: false, depth: false, stencil: false };

const ASSETS = [
    { src: asset('skies/sepulchral-chapel-rotunda-4k.webp'), type: 'texture' },
    { src: asset('splats/statues/angel.sog'), type: 'gsplat' }
] as const;

const FOCUS = new Vec3(0, 2, 0);
const PITCH_RANGE = new Vec2(-90, 0);
const ZOOM_RANGE = new Vec2(0.5, 3);

export default function BasicSplat() {
    return (
        <Application graphicsDeviceOptions={DEVICE} maxPixelRatio={1}>
            <Scene />
        </Application>
    );
}

function Scene() {
    const [sky, angel] = useAssets(ASSETS);

    return (
        <>
            <Environment src={sky} lighting />
            <Sky type="dome" center={[0, 0.1, 0]} scale={[20, 20, 20]} />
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
            <Entity name="statue" position={[0, 1, 0]} rotation={[0, -45, 180]}>
                <GSplat asset={angel} unified />
            </Entity>
        </>
    );
}
