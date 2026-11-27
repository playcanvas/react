// Ported from https://github.com/playcanvas/web-components/blob/main/examples/glb-loader.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Light, Render, Script } from '@playcanvas/react/components';
import { useModel } from '@playcanvas/react/hooks';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { asset } from '../assets.ts';
import { Sky } from '../lib/Sky.tsx';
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
            </Entity>
            <Entity name="light" rotation={[45, 0, 0]}>
                <Light type="directional" />
            </Entity>
            <Cube />
        </Application>
    );
}

function Cube() {
    const { asset: cube } = useModel(asset('models/playcanvas-cube.glb'));
    if (!cube) return null;
    return (
        <Entity name="cube">
            <Render type="asset" asset={cube} />
            <Script script={Rotate} />
        </Entity>
    );
}
