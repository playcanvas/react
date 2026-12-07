import { Application, Entity } from '@playcanvas/react';
import { Camera, Light, Script } from '@playcanvas/react/components';
import { Vec2 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { asset } from '../assets.ts';
import { Model } from '../lib/Model.tsx';
import { Sky } from '../lib/Sky.tsx';
import { XrScripts } from '../lib/XrScripts.tsx';
import { Rotate } from '../scripts/rotate.mjs';

const ZOOM_RANGE = new Vec2(1, 10);

export default function GlbLoader() {
    return (
        <Application>
            <Sky src={asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp')} encoding="rgbe" lighting />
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
            <Model name="cube" src={asset('models/playcanvas-cube.glb')}>
                <Script script={Rotate} />
            </Model>
        </Application>
    );
}
