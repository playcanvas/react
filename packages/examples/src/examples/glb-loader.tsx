// Ported from https://github.com/playcanvas/web-components/blob/main/examples/glb-loader.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Light, Script } from '@playcanvas/react/components';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { asset } from '../assets.ts';
import { Model } from '../lib/Model.tsx';
import { Sky } from '../lib/Sky.tsx';
import { XrScripts } from '../lib/XrScripts.tsx';
import { Rotate } from '../scripts/rotate.mjs';

export default function GlbLoader() {
    return (
        <Application>
            <Sky src={asset('skies/octagon-lamps-photo-studio-2k.hdr')} lighting />
            <Entity name="camera-root">
                <Entity name="camera" position={[0, 0, 3]}>
                    <Camera />
                    <Script script={CameraControls} enableFly={false} enablePan={false} zoomRange={[1, 10]} />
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
