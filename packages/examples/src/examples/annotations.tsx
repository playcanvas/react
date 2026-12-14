import { Application, Camera, Entity, Environment, Light, Model, Script, Sky, useAssets } from '@playcanvas/react';
import { SHADOW_VSM_16F, Vec2, Vec3 } from 'playcanvas';
import { Annotation, AnnotationManager } from 'playcanvas/scripts/esm/annotations.mjs';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { Bloom, CameraFrame, Grading, Rendering, Ssao, Vignette } from 'playcanvas/scripts/esm/camera-frame.mjs';
import { ShadowCatcher } from 'playcanvas/scripts/esm/shadow-catcher.mjs';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';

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

const ASSETS = [
    { src: asset('skies/shanghai-riverside-4k.rgbe.webp'), type: 'texture', options: { encoding: 'rgbe' as const } },
    { src: asset('models/jet-fighter.glb'), type: 'container' }
] as const;

const FOCUS = new Vec3(1.2, 1.6, 0);
const PITCH_RANGE = new Vec2(-90, 0);
const ZOOM_RANGE = new Vec2(5, 25);
const CATCHER_SCALE = new Vec3(15, 15, 15);

// The original gives cameraFrame a few values in each of its groups and the rest keep their
// defaults. <Script> assigns a prop whole, so each group here is the script's own with the
// original's values set on it.
const RENDERING = Object.assign(new Rendering(), {
    toneMapping: 'aces2',
    samples: 4,
    renderFormat: 'rgba16',
    renderFormatFallback0: 'rg11b10',
    renderFormatFallback1: 'rgba8'
});
const SSAO = Object.assign(new Ssao(), {
    type: 'combine',
    blurEnabled: true,
    intensity: 0.8,
    radius: 1.2,
    samples: 16,
    power: 3,
    minAngle: 20,
    scale: 1
});
const BLOOM = Object.assign(new Bloom(), { enabled: true, intensity: 0.03, blurLevel: 5 });
const GRADING = Object.assign(new Grading(), { enabled: true, brightness: 1, contrast: 1.05, saturation: 1.05 });
const VIGNETTE = Object.assign(new Vignette(), {
    enabled: true,
    inner: 0.55,
    outer: 1.4,
    curvature: 0.6,
    intensity: 0.35
});

export default function Annotations() {
    return (
        <Application decoders={DECODERS}>
            <Scene />
        </Application>
    );
}

function Scene() {
    const [sky, jetFighter] = useAssets(ASSETS);

    return (
        <>
            <Environment src={sky} encoding="rgbe" lighting />
            <Sky type="dome" center={[0, 0.1, 0]} scale={[50, 50, 50]} />
            <Entity name="camera-root">
                <Entity name="camera" position={[8, 3.3, 9.5]}>
                    <Camera />
                    <Script
                        script={CameraControls}
                        focusPoint={FOCUS}
                        pitchRange={PITCH_RANGE}
                        zoomRange={ZOOM_RANGE}
                    />
                    <Script
                        script={CameraFrame}
                        rendering={RENDERING}
                        ssao={SSAO}
                        bloom={BLOOM}
                        grading={GRADING}
                        vignette={VIGNETTE}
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
            <Entity name="jet-fighter" position={[-2, 1.6, 0]} rotation={[0, 0, 3]}>
                <Script script={AnnotationManager} />
                <Model asset={jetFighter} />
                <Entity name="annotation1" position={[5.5, 1.2, 0]}>
                    <Script
                        script={Annotation}
                        label="1"
                        title="Cockpit Canopy"
                        text="Transparent canopy offering visibility and housing the pilot's controls."
                    />
                </Entity>
                <Entity name="annotation2" position={[8, 0.25, 0]}>
                    <Script
                        script={Annotation}
                        label="2"
                        title="Nose Cone & Radar"
                        text="Houses the advanced radar system for targeting and navigation."
                    />
                </Entity>
                <Entity name="annotation3" position={[5, -0.5, 0]}>
                    <Script
                        script={Annotation}
                        label="3"
                        title="Inlet Ducts"
                        text="Provides airflow to the engines, crucial for maintaining thrust."
                    />
                </Entity>
                <Entity name="annotation4" position={[0.5, 0, 5.1]}>
                    <Script
                        script={Annotation}
                        label="4"
                        title="Wingtip Missile Rails"
                        text="Can be equipped with AIM-9 Sidewinder missiles for air-to-air combat."
                    />
                </Entity>
                <Entity name="annotation5" position={[-4, 0, 0]}>
                    <Script
                        script={Annotation}
                        label="5"
                        title="Jet Engine Nozzles"
                        text="Dual afterburning turbofan engines for high-speed performance."
                    />
                </Entity>
                <Entity name="annotation6" position={[1, -1, -1]}>
                    <Script
                        script={Annotation}
                        label="6"
                        title="Main Landing Gear"
                        text="Retractable gear for safe takeoff and landing on runways."
                    />
                </Entity>
                <Entity name="annotation7" position={[2, 0, -3.1]}>
                    <Script
                        script={Annotation}
                        label="7"
                        title="Forward Leading-Edge Flaps"
                        text="Enhance maneuverability during high-speed or low-speed flight."
                    />
                </Entity>
            </Entity>
            <Entity name="shadow-catcher">
                <Script script={ShadowCatcher} scale={CATCHER_SCALE} />
            </Entity>
        </>
    );
}
