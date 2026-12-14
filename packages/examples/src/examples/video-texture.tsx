import { Application, Camera, Entity, Environment, Light, Model, Script, useAssets } from '@playcanvas/react';
import { SHADOW_VSM_16F, Vec2, Vec3 } from 'playcanvas';
import type { Script as PcScript } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { ShadowCatcher } from 'playcanvas/scripts/esm/shadow-catcher.mjs';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';
import { VideoTexture as VideoTextureScript } from '../scripts/video-texture.mjs';

const DECODERS = {
    basis: {
        glueUrl: asset('modules/basis/basis.wasm.js'),
        wasmUrl: asset('modules/basis/basis.wasm.wasm'),
        fallbackUrl: asset('modules/basis/basis.js')
    },
    draco: {
        jsUrl: asset('modules/draco/draco.wasm.js'),
        wasmUrl: asset('modules/draco/draco.wasm.wasm')
    }
};

const SCENE_ASSETS = [
    {
        src: asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp'),
        type: 'texture',
        options: { encoding: 'rgbe' as const }
    },
    { src: asset('models/vintage-pc.glb'), type: 'container' }
] as const;

const FOCUS = new Vec3(0, 0.225, 0);
const PITCH_RANGE = new Vec2(-90, 0);
const ZOOM_RANGE = new Vec2(0.5, 3);
const CATCHER_SCALE = new Vec3(2, 3, 3);

// The script stops its video and takes it out of the page in destroy(), but the engine never calls
// that: it fires a 'destroy' event. The original page never destroys the script. React does, on
// leaving the example and once at mount under StrictMode, and each time a hidden video was left
// playing.
const cleanUpOnDestroy = (script: PcScript | null) => {
    script?.once('destroy', () => (script as InstanceType<typeof VideoTextureScript>).destroy());
};

export default function VideoTexture() {
    return (
        <Application decoders={DECODERS}>
            <Scene />
        </Application>
    );
}

function Scene() {
    const [sky, pc] = useAssets(SCENE_ASSETS);

    return (
        <>
            <Environment src={sky} encoding="rgbe" lighting showSkybox={false} skyboxIntensity={0.5} />
            <Entity name="camera-root">
                <Entity name="camera" position={[-0.6, 0.3, 0.85]}>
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
            <Entity name="light" rotation={[45, -35, 0]}>
                <Light
                    type="directional"
                    castShadows
                    shadowDistance={5}
                    shadowIntensity={0.4}
                    shadowResolution={1024}
                    shadowType={SHADOW_VSM_16F}
                    vsmBlurSize={16}
                />
            </Entity>
            <Model name="pc" asset={pc}>
                <Script
                    ref={cleanUpOnDestroy}
                    script={VideoTextureScript}
                    materialName="Screen"
                    url={asset('videos/doom.mp4')}
                />
            </Model>
            <Entity name="shadow-catcher">
                <Script script={ShadowCatcher} scale={CATCHER_SCALE} />
            </Entity>
        </>
    );
}
