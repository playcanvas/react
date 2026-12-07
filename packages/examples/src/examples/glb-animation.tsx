// Ported from https://github.com/playcanvas/web-components/blob/main/examples/glb-animation.html
import { Application, Entity } from '@playcanvas/react';
import { Anim, Camera, Light, Script } from '@playcanvas/react/components';
import { SHADOW_VSM_16F, Vec2, Vec3 } from 'playcanvas';
import type { Asset } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { ShadowCatcher } from 'playcanvas/scripts/esm/shadow-catcher.mjs';
import { useState } from 'react';

import { asset } from '../assets.ts';
import { Model } from '../lib/Model.tsx';
import { Sky } from '../lib/Sky.tsx';
import { XrScripts } from '../lib/XrScripts.tsx';

const FOCUS = new Vec3(0, 1.75, 2);
const PITCH_RANGE = new Vec2(-90, 0);
const ZOOM_RANGE = new Vec2(2, 15);
const CATCHER_SCALE = new Vec3(14, 14, 14);

export default function GlbAnimation() {
    const [tRex, setTRex] = useState<Asset | null>(null);

    return (
        <Application graphicsDeviceOptions={{ antialias: false }}>
            <Sky src={asset('skies/dry-lake-bed-2k.hdr')} type="dome" lighting />
            <Entity name="camera-root">
                <Entity name="camera" position={[4.5, 1.5, 6.5]}>
                    <Camera />
                    <Script
                        script={CameraControls}
                        focusPoint={FOCUS}
                        pitchRange={PITCH_RANGE}
                        zoomRange={ZOOM_RANGE}
                    />
                </Entity>
                <XrScripts />
            </Entity>
            <Entity name="light">
                <Light
                    type="directional"
                    castShadows
                    shadowDistance={30}
                    shadowIntensity={0.6}
                    shadowResolution={1024}
                    shadowType={SHADOW_VSM_16F}
                />
            </Entity>
            <Model
                name="t-rex"
                src={asset('models/t-rex.glb')}
                scale={[3, 3, 3]}
                onReady={(_entity, model) => setTRex(model)}
            >
                {/* <pc-anim> plays on its own. <Anim> re-applies `playing: false` on every render unless told otherwise (notes/glb-animation.md). */}
                {tRex && <Anim asset={tRex} playing />}
            </Model>
            <Entity name="shadow-catcher">
                <Script script={ShadowCatcher} scale={CATCHER_SCALE} />
            </Entity>
        </Application>
    );
}
