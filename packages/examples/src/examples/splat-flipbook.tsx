// Ported from https://github.com/playcanvas/web-components/blob/main/examples/splat-flipbook.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, GSplat, Light, Render, Script } from '@playcanvas/react/components';
import { useApp } from '@playcanvas/react/hooks';
import { SHADOW_PCF5_16F, TONEMAP_ACES, Vec2, Vec3 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { GSplatFlipbook } from 'playcanvas/scripts/esm/gsplat/gsplat-flipbook.mjs';
import { ShadowCatcher } from 'playcanvas/scripts/esm/shadow-catcher.mjs';
import { useEffect } from 'react';

import { asset } from '../assets.ts';
import { Sky } from '../lib/Sky.tsx';
import { XrScripts } from '../lib/XrScripts.tsx';

const FOCUS = new Vec3(0, 1.25, 0);
const ZOOM_RANGE = new Vec2(0.2, 2.5);
const CATCHER_SCALE = new Vec3(10, 10, 10);

export default function SplatFlipbook() {
    return (
        <Application graphicsDeviceOptions={{ antialias: false, depth: false, stencil: false }} maxPixelRatio={1}>
            <AlphaClip />
            <Sky
                src={asset('skies/octagon-lamps-photo-studio-2k.hdr')}
                type="dome"
                center={[0, 0.3, 0]}
                scale={[5, 5, 5]}
                lighting
            />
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
                {/* The engine's gsplat is unified by default, which the flipbook needs. <GSplat> defaults it to false (notes/splat-flipbook.md). */}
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
