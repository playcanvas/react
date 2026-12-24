import {
    Application,
    Camera,
    Entity,
    Environment,
    GSplat,
    Light,
    Render,
    Script,
    Sky,
    useApp,
    useTexture
} from '@playcanvas/react';
import { DEVICETYPE_WEBGL2, SHADOW_PCF5_16F, TONEMAP_ACES, Vec2, Vec3 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { GSplatFlipbook } from 'playcanvas/scripts/esm/gsplat/gsplat-flipbook.mjs';
import { ShadowCatcher } from 'playcanvas/scripts/esm/shadow-catcher.mjs';
import { useEffect } from 'react';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';

const FOCUS = new Vec3(0, 1.25, 0);
const ZOOM_RANGE = new Vec2(0.2, 2.5);
const CATCHER_SCALE = new Vec3(10, 10, 10);

const DEVICES = [DEVICETYPE_WEBGL2];
const GRAPHICS = { antialias: false, depth: false, stencil: false };

export default function SplatFlipbook() {
    return (
        <Application deviceTypes={DEVICES} graphicsDeviceOptions={GRAPHICS} maxPixelRatio={1}>
            <AlphaClip />
            <StudioSky />
            <Entity name="camera-root">
                <Entity name="camera" position={[-2, 1.25, 0]}>
                    <Camera farClip={1500} fov={50} toneMapping={TONEMAP_ACES} />
                    <Script
                        script={CameraControls}
                        enableFly={false}
                        enablePan={true}
                        focusPoint={FOCUS}
                        zoomRange={ZOOM_RANGE}
                    />
                </Entity>
                <XrScripts />
            </Entity>
            <Entity name="animated-splat" rotation={[0, -90, 180]}>
                {/* The engine's gsplat is unified by default, which the flipbook needs. <GSplat> defaults it to false. */}
                <GSplat castShadows unified />
                <Script
                    script={GSplatFlipbook}
                    fps={30}
                    folder="https://code.playcanvas.com/examples_data/example_basketball_02"
                    filenamePattern="{frame:03}.compressed.ply"
                    startFrame={1}
                    endFrame={149}
                    playMode="bounce"
                    playing={true}
                />
            </Entity>
            <Entity name="shadow-catcher">
                <Render type="plane" castShadows={false} />
                <Script script={ShadowCatcher} scale={CATCHER_SCALE} />
            </Entity>
            <Entity name="key-light" rotation={[55, 320, 0]}>
                <Light
                    type="directional"
                    castShadows
                    shadowBias={0.1}
                    normalOffsetBias={0.05}
                    shadowDistance={10}
                    shadowIntensity={0.15}
                    shadowResolution={1024}
                    shadowType={SHADOW_PCF5_16F}
                />
            </Entity>
            <Entity name="fill-light" rotation={[55, 220, 0]}>
                <Light
                    type="directional"
                    castShadows
                    shadowBias={0.1}
                    normalOffsetBias={0.05}
                    shadowDistance={10}
                    shadowIntensity={0.15}
                    shadowResolution={1024}
                    shadowType={SHADOW_PCF5_16F}
                />
            </Entity>
        </Application>
    );
}

/** The original's inline script: `app.scene.gsplat.alphaClip = 0.1`. */
function AlphaClip() {
    const app = useApp();
    useEffect(() => {
        app.scene.gsplat.alphaClip = 0.1;
    }, [app]);
    return null;
}

function StudioSky() {
    const sky = useTexture(asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp'), { encoding: 'rgbe' });
    return (
        <>
            <Environment src={sky} encoding="rgbe" lighting />
            <Sky type="dome" center={[0, 0.3, 0]} scale={[5, 5, 5]} />
        </>
    );
}
