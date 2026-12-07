// Ported from https://github.com/playcanvas/web-components/blob/main/examples/video-recorder.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, GSplat, Script } from '@playcanvas/react/components';
import { useSplat } from '@playcanvas/react/hooks';
import { DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU, Vec4 } from 'playcanvas';

import { asset } from '../assets.ts';
import { Tweener } from '../scripts/tweener.mjs';
import { VideoRecorderControls } from '../scripts/video-recorder-controls.mjs';
import { VideoRecorder } from '../scripts/video-recorder.mjs';

// <pc-app> with no `backend` asks for WebGPU and falls back to WebGL 2. <Application> defaults to WebGL 2 alone.
const DEVICE_TYPES = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2];

const PITCH_TWEENS = [
    {
        path: 'localEulerAngles',
        start: new Vec4(-10, 0, 0, 0),
        end: new Vec4(10, 0, 0, 0),
        duration: 7500,
        easingFunction: 'Sinusoidal',
        easingType: 'InOut',
        repeat: 1000,
        yoyo: true
    }
];

const ROOT_TWEENS = [
    {
        path: 'localEulerAngles',
        start: new Vec4(0, 0, 0, 0),
        end: new Vec4(0, -180, 0, 0),
        duration: 5000,
        easingFunction: 'Cubic',
        easingType: 'InOut',
        repeat: 1000,
        yoyo: true
    }
];

/**
 * video-recorder-controls.mjs builds its panel on document.body and listens on the app, and undoes neither: a Web
 * Components page is never torn down. A React page is, so both are undone here when the script goes.
 */
const tidy = (controls: VideoRecorderControls | null) => {
    controls?.once('destroy', () => {
        controls.recordButton?.parentElement?.remove();
        controls.app.off('encode:begin', controls.onEncodeBegin, controls);
        controls.app.off('encode:progress', controls.onEncodeProgress, controls);
        controls.app.off('encode:end', controls.onEncodeEnd, controls);
    });
};

export default function VideoRecorderExample() {
    return (
        <Application
            deviceTypes={DEVICE_TYPES}
            graphicsDeviceOptions={{ antialias: false, depth: false, stencil: false }}
            maxPixelRatio={1}
        >
            <Entity name="camera-root">
                <Entity name="camera-pitch">
                    <Entity name="camera" position={[0, 1.5, 1]}>
                        <Camera />
                    </Entity>
                    <Script script={Tweener} activate={true} tweens={PITCH_TWEENS} />
                </Entity>
                <Script script={Tweener} activate={true} tweens={ROOT_TWEENS} />
            </Entity>
            <Biker />
            <Entity name="recorder">
                <Script script={VideoRecorder} />
                <Script script={VideoRecorderControls} ref={tidy} />
            </Entity>
        </Application>
    );
}

function Biker() {
    const { asset: biker } = useSplat(asset('splats/biker.sog'));
    if (!biker) return null;
    return (
        <Entity name="biker" rotation={[180, 0, 0]}>
            {/* The engine's gsplat is unified by default. <GSplat> defaults it to false (notes/video-recorder.md). */}
            <GSplat asset={biker} unified />
        </Entity>
    );
}
