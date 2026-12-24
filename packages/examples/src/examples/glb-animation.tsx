import {
    Anim,
    Application,
    Camera,
    Entity,
    Environment,
    Light,
    Model,
    Script,
    Sky,
    useAssets
} from '@playcanvas/react';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { SHADOW_VSM_16F, Vec2, Vec3 } from 'playcanvas';
import type { ContainerResource } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { ShadowCatcher } from 'playcanvas/scripts/esm/shadow-catcher.mjs';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';

const DEVICE = { antialias: false };
const DECODERS = { meshopt: { decoder: MeshoptDecoder } };

const ASSETS = [
    { src: asset('skies/dry-lake-bed-2k.rgbe.webp'), type: 'texture', options: { encoding: 'rgbe' as const } },
    { src: asset('models/t-rex.glb'), type: 'container' }
] as const;

const FOCUS = new Vec3(0, 1.75, 2);
const PITCH_RANGE = new Vec2(-90, 0);
const ZOOM_RANGE = new Vec2(2, 15);
const CATCHER_SCALE = new Vec3(14, 14, 14);

export default function GlbAnimation() {
    return (
        <Application graphicsDeviceOptions={DEVICE} decoders={DECODERS}>
            <Scene />
        </Application>
    );
}

function Scene() {
    const [sky, tRex] = useAssets(ASSETS);
    const animations = (tRex.resource as ContainerResource).animations;

    return (
        <>
            <Environment src={sky} encoding="rgbe" lighting />
            <Sky type="dome" center={[0, 0.01, 0]} scale={[100, 100, 100]} />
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
            <Model name="t-rex" asset={tRex} scale={[3, 3, 3]}>
                <Anim playing>
                    {animations.map((clip, i) => (
                        <Anim.Clip key={clip.name || i} name={clip.name || `clip_${i}`} track={clip} />
                    ))}
                </Anim>
            </Model>
            <Entity name="shadow-catcher">
                <Script script={ShadowCatcher} scale={CATCHER_SCALE} />
            </Entity>
        </>
    );
}
