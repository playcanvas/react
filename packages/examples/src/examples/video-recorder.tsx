import { Application, Camera, Entity, GSplat, Script, useSplat } from '@playcanvas/react';
import { Vec4 } from 'playcanvas';

import { asset } from '../assets.ts';
import { TweenDescriptor, Tweener } from '../scripts/tweener.mjs';
import { VideoRecorderControls } from '../scripts/video-recorder-controls.mjs';
import { VideoRecorder } from '../scripts/video-recorder.mjs';

const PITCH_TWEENS = [
    Object.assign(new TweenDescriptor(), {
        path: 'localEulerAngles',
        start: new Vec4(-10, 0, 0, 0),
        end: new Vec4(10, 0, 0, 0),
        duration: 7500,
        easingFunction: 'Sinusoidal',
        easingType: 'InOut',
        repeat: 1000,
        yoyo: true
    })
];

const ROOT_TWEENS = [
    Object.assign(new TweenDescriptor(), {
        path: 'localEulerAngles',
        start: new Vec4(0, 0, 0, 0),
        end: new Vec4(0, -180, 0, 0),
        duration: 5000,
        easingFunction: 'Cubic',
        easingType: 'InOut',
        repeat: 1000,
        yoyo: true
    })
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
        <Application graphicsDeviceOptions={{ antialias: false, depth: false, stencil: false }} maxPixelRatio={1}>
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
    const biker = useSplat(asset('splats/biker.sog'));
    return (
        <Entity name="biker" rotation={[180, 0, 0]}>
            <GSplat asset={biker} unified />
        </Entity>
    );
}
