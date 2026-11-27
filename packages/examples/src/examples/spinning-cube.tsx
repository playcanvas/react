// Ported from https://github.com/playcanvas/web-components/blob/main/examples/spinning-cube.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Light, Render, Script } from '@playcanvas/react/components';

import { Rotate } from '../scripts/rotate.mjs';

export default function SpinningCube() {
    return (
        <Application>
            <Entity name="camera" position={[0, 0, 3]}>
                <Camera clearColor="#8099e6" />
            </Entity>
            <Entity name="light" rotation={[45, 0, 0]}>
                <Light type="directional" />
            </Entity>
            <Entity name="cube">
                <Render type="box" />
                <Script script={Rotate} />
            </Entity>
        </Application>
    );
}
