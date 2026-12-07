import { Application, Entity } from '@playcanvas/react';
import { Camera, Light, Render, Script } from '@playcanvas/react/components';
import { useApp } from '@playcanvas/react/hooks';
import { Color, DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU, FOG_LINEAR, FOG_NONE, Vec2, Vec3 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { Bloom, CameraFrame, Rendering, Ssao, Taa, Vignette } from 'playcanvas/scripts/esm/camera-frame.mjs';
import { SmaaEffectScript } from 'playcanvas/scripts/esm/smaa.mjs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';

import { asset } from '../assets.ts';
import { useMaterial } from '../lib/Material.ts';
import { Model } from '../lib/Model.tsx';
import { Node } from '../lib/Node.tsx';
import { Sky } from '../lib/Sky.tsx';
import { Wasm } from '../lib/Wasm.tsx';
import { Cutaway } from '../scripts/cutaway.mjs';
import { Rotate } from '../scripts/rotate.mjs';

import './clipping-planes.css';

// <pc-app> with no `backend` asks for WebGPU and falls back to WebGL 2. <Application> asks for
// WebGL 2 alone unless told.
const DEVICE_TYPES = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2];

const FOCUS = new Vec3(0.2, 1.35, 0);
const PITCH_RANGE = new Vec2(-85, 5);
const ZOOM_RANGE = new Vec2(3, 16);
// Where the camera starts. A constant, because <Entity> applies its position again whenever it is
// given a new array, and the camera's script has moved it by then.
const CAMERA_POSITION: [number, number, number] = [-4, 3.9, 4.9];
const LOW_SPOOL = new Vec3(-40, 0, 0);
const HIGH_SPOOL = new Vec3(-70, 0, 0);

type Aa = 'msaa' | 'smaa' | 'taa' | 'none';

const isPortrait = () => window.innerWidth < window.innerHeight;

export default function ClippingPlanes() {
    return (
        <Application deviceTypes={DEVICE_TYPES}>
            <Scene />
        </Application>
    );
}

function Scene() {
    const app = useApp();

    const floor = useMaterial({ diffuse: [0.06, 0.065, 0.075], gloss: 0.45 });

    // Scene: a studio. The floor fades into the backdrop through the fog, which takes the
    // backdrop's color.
    // Library gap: there is no component for the scene's own settings, so <pc-scene fog="linear"
    // fog-color="0.2 0.21 0.24" fog-start="9" fog-end="24"> is set on the engine scene.
    useEffect(() => {
        const { fog } = app.scene;
        fog.type = FOG_LINEAR;
        fog.color = new Color(0.2, 0.21, 0.24);
        fog.start = 9;
        fog.end = 24;
        return () => {
            if (app.scene) app.scene.fog.type = FOG_NONE;
        };
    }, [app]);

    // The cut. Each control owns one attribute of the cutaway script.
    const [cut, setCut] = useState(true);
    const [opening, setOpening] = useState(90);
    const [rotation, setRotation] = useState(0);
    const [length, setLength] = useState(0);
    const [caps, setCaps] = useState(true);
    const [spin, setSpin] = useState(true);

    // The post effects. The original's camera frame reads its settings from one attribute, which
    // the controls rewrite; here each control is state and the settings are made from it.
    const [aa, setAa] = useState<Aa>('msaa');
    const [bloom, setBloom] = useState(true);
    const [ssao, setSsao] = useState(true);
    const [vignette, setVignette] = useState(true);

    // The original gives cameraFrame a few values in each of its groups and the rest keep their
    // defaults. <Script> assigns a prop whole, so each group here is the script's own with the
    // original's values set on it.
    const rendering = useMemo(
        () =>
            Object.assign(new Rendering(), {
                toneMapping: 'neutral',
                samples: aa === 'msaa' ? 4 : 1,
                // TAA softens the image, which sharpening restores
                sharpness: aa === 'taa' ? 0.5 : 0,
                sceneColorMap: true
            }),
        [aa]
    );
    const ssaoSettings = useMemo(
        () =>
            Object.assign(new Ssao(), {
                type: ssao ? 'combine' : 'none',
                intensity: 0.5,
                radius: 0.4,
                samples: 12,
                scale: 0.5
            }),
        [ssao]
    );
    const bloomSettings = useMemo(
        () => Object.assign(new Bloom(), { enabled: bloom, intensity: 0.02, blurLevel: 7 }),
        [bloom]
    );
    const vignetteSettings = useMemo(
        () => Object.assign(new Vignette(), { enabled: vignette, intensity: 0.45, inner: 0.4, outer: 1.2 }),
        [vignette]
    );
    const taa = useMemo(() => Object.assign(new Taa(), { enabled: aa === 'taa' }), [aa]);

    // Keep the engine in view across the narrow side of the screen, such as on a phone held
    // upright
    const [portrait, setPortrait] = useState(isPortrait);
    useEffect(() => {
        const fitView = () => setPortrait(isPortrait());
        window.addEventListener('resize', fitView);
        fitView();
        return () => window.removeEventListener('resize', fitView);
    }, []);

    // On start, the cut runs from the inlet back to the exhaust. Taking hold of the slider ends
    // it.
    const lengthInput = useRef<HTMLInputElement>(null);
    const revealing = useRef(true);
    useEffect(() => {
        const started = performance.now();
        let frame = 0;
        const reveal = (now: number) => {
            if (!revealing.current) return;
            const t = Math.min(1, (now - started) / 3000);
            // smootherstep. The slider snaps the value to its step, and the cut takes what the
            // slider then holds, as in the original.
            const input = lengthInput.current!;
            input.value = String(t * t * t * (t * (t * 6 - 15) + 10));
            // The original writes the script's attribute in the frame; a state update by itself
            // would reach the script some time after it.
            flushSync(() => setLength(input.valueAsNumber));
            if (t < 1) {
                frame = requestAnimationFrame(reveal);
            }
        };
        frame = requestAnimationFrame(reveal);
        return () => cancelAnimationFrame(frame);
    }, []);

    // The controls that move the planes do nothing while the cut is off
    const row = cut ? 'cut-row' : 'cut-row inert';

    return (
        <>
            {/* The studio lights the scene and is never drawn */}
            <Sky
                src={asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp')}
                encoding="rgbe"
                enabled={false}
                lighting
            />
            {/* Camera. The camera frame clears its linear target with the color as given, so this
                is the fog color converted to linear. */}
            <Entity name="camera" position={CAMERA_POSITION}>
                <Camera
                    clearColor={[0.0331, 0.0363, 0.047] as unknown as string}
                    farClip={100}
                    fov={portrait ? 58 : 40}
                    horizontalFov={portrait}
                />
                <Script
                    script={CameraControls}
                    focusPoint={FOCUS}
                    pitchRange={PITCH_RANGE}
                    zoomRange={ZOOM_RANGE}
                    enableFly={false}
                />
                {/* The scene color map is for the acrylic stand, which refracts the scene behind
                    it */}
                <Script
                    script={CameraFrame}
                    rendering={rendering}
                    ssao={ssaoSettings}
                    bloom={bloomSettings}
                    vignette={vignetteSettings}
                    taa={taa}
                />
                {/* An effect the camera frame does not have built in, enabled when it is the
                    anti-aliasing selected */}
                <Script script={SmaaEffectScript} enabled={aa === 'smaa'} />
            </Entity>
            {/* Key light, shining down into the cut from the front left */}
            <Entity name="light" rotation={[45, -50, 0]}>
                <Light
                    type="directional"
                    intensity={1.6}
                    castShadows
                    shadowDistance={16}
                    shadowResolution={2048}
                    shadowBias={0.2}
                    normalOffsetBias={0.04}
                />
            </Entity>
            <Entity name="floor" scale={[60, 1, 60]}>
                <Render type="plane" material={floor} castShadows={false} />
            </Entity>
            {/* A turbofan on a display stand. The planes clip the render components under its
                Engine node only, so the stand and the floor stay whole. */}
            <Wasm modules={['DracoDecoderModule', 'Basis']}>
                <Model name="turbofan" src={asset('models/turbofan.glb')}>
                    {/* The cut runs along the engine's axis, from its inlet to its exhaust */}
                    <Node name="Engine">
                        <Script
                            script={Cutaway}
                            cut={cut}
                            opening={opening}
                            rotation={rotation}
                            length={length}
                            start={-2.2}
                            end={2.6}
                            caps={caps}
                        />
                    </Node>
                    {/* The spools turn slowly, the fan and its turbine slower than the core.
                        `enabled` is written before `speed` on purpose: <Script> stops comparing
                        its props at the first one with an equals() method, a Vec3 here, so a
                        change in a prop after it never reaches the script. */}
                    <Node name="LowSpool">
                        <Script script={Rotate} enabled={spin} speed={LOW_SPOOL} />
                    </Node>
                    <Node name="HighSpool">
                        <Script script={Rotate} enabled={spin} speed={HIGH_SPOOL} />
                    </Node>
                </Model>
            </Wasm>
            {createPortal(
                <div className="cut-panel example-panel">
                    <span className="panel-caption">Cutaway</span>
                    <label>
                        Enabled
                        <input
                            id="cut"
                            type="checkbox"
                            checked={cut}
                            onChange={(event) => setCut(event.target.checked)}
                        />
                    </label>
                    <label className={row}>
                        Opening
                        <input
                            id="opening"
                            type="range"
                            min="0"
                            max="180"
                            step="1"
                            value={opening}
                            disabled={!cut}
                            onChange={(event) => setOpening(event.target.valueAsNumber)}
                        />
                        <span className="cut-value" id="opening-value">{`${opening}°`}</span>
                    </label>
                    <label className={row}>
                        Rotation
                        <input
                            id="rotation"
                            type="range"
                            min="-180"
                            max="180"
                            step="1"
                            value={rotation}
                            disabled={!cut}
                            onChange={(event) => setRotation(event.target.valueAsNumber)}
                        />
                        <span className="cut-value" id="rotation-value">{`${rotation}°`}</span>
                    </label>
                    <label className={row}>
                        Length
                        <input
                            ref={lengthInput}
                            id="length"
                            type="range"
                            min="0"
                            max="1"
                            step="0.01"
                            value={length}
                            disabled={!cut}
                            onChange={(event) => {
                                revealing.current = false;
                                setLength(event.target.valueAsNumber);
                            }}
                        />
                        <span className="cut-value" id="length-value">
                            {length.toFixed(2)}
                        </span>
                    </label>
                    <label className={row}>
                        Section caps
                        <input
                            id="caps"
                            type="checkbox"
                            checked={caps}
                            disabled={!cut}
                            onChange={(event) => setCaps(event.target.checked)}
                        />
                    </label>
                    <label>
                        Spin
                        <input
                            id="spin"
                            type="checkbox"
                            checked={spin}
                            onChange={(event) => setSpin(event.target.checked)}
                        />
                    </label>
                    <span className="panel-caption">Post effects</span>
                    <label>
                        Anti-aliasing
                        <select id="aa" value={aa} onChange={(event) => setAa(event.target.value as Aa)}>
                            <option value="msaa">MSAA</option>
                            <option value="smaa">SMAA</option>
                            <option value="taa">TAA</option>
                            <option value="none">None</option>
                        </select>
                    </label>
                    <label>
                        Bloom
                        <input
                            id="bloom"
                            type="checkbox"
                            checked={bloom}
                            onChange={(event) => setBloom(event.target.checked)}
                        />
                    </label>
                    <label>
                        Ambient occlusion
                        <input
                            id="ssao"
                            type="checkbox"
                            checked={ssao}
                            onChange={(event) => setSsao(event.target.checked)}
                        />
                    </label>
                    <label>
                        Vignette
                        <input
                            id="vignette"
                            type="checkbox"
                            checked={vignette}
                            onChange={(event) => setVignette(event.target.checked)}
                        />
                    </label>
                </div>,
                document.body
            )}
        </>
    );
}
