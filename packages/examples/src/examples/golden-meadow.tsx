// A port of examples/golden-meadow.html and its page module, examples/js/golden-meadow.mjs.
//
// Every control in the original works by setting an attribute on one of the page's elements: a
// script instance's attributes are live, so the sky, the wind and the walk follow along. Here each
// control is state, and the same attributes are props on the same scripts.
import { Application, Entity } from '@playcanvas/react';
import { AudioListener, Camera, Light, Script, Sound, SoundSlot } from '@playcanvas/react/components';
import { useApp, useAudio } from '@playcanvas/react/hooks';
import { Color, DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU, FOG_EXP, FOG_NONE, SHADOW_PCF3_32F } from 'playcanvas';
import type { Entity as PcEntity, Script as PcScript } from 'playcanvas';
import { Bloom, CameraFrame, Dof, Rendering, Taa, Vignette } from 'playcanvas/scripts/esm/camera-frame.mjs';
import { ProceduralSky } from 'playcanvas/scripts/esm/sky/procedural-sky.mjs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { asset } from '../assets.ts';
import {
    MeadowGlide,
    MeadowGrass,
    MeadowPollen,
    MeadowSky,
    MeadowTerrain,
    MeadowTrees,
    MeadowWind
} from '../scripts/golden-meadow.mjs';

import './golden-meadow.css';

// <pc-app> with no `backend` asks for WebGPU and falls back to WebGL 2. <Application> asks for
// WebGL 2 alone unless told.
const DEVICE_TYPES = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2];

// The original gives cameraFrame a few values in each of its groups and the rest keep their
// defaults. <Script> assigns a prop whole, so each group here is the script's own with the
// original's values set on it.
const RENDERING = Object.assign(new Rendering(), {
    toneMapping: 'aces',
    renderFormat: 'rgba16',
    renderFormatFallback0: 'rg11b10',
    renderFormatFallback1: 'rgba8'
});

/**
 * Names the time of day by how high the sun stands.
 *
 * @param elevation - The sun's height above the horizon, in degrees.
 * @returns The name.
 */
const timeOfDay = (elevation: number) => {
    if (elevation < 5) return 'Sunset';
    if (elevation < 15) return 'Golden hour';
    if (elevation < 28) return 'Afternoon';
    return 'Midday';
};

/**
 * Names the wind by its strength, after the Beaufort scale.
 *
 * @param strength - How hard the wind blows, 0 to about 1.
 * @returns The name.
 */
const windName = (strength: number) => {
    if (strength < 0.05) return 'Calm';
    if (strength < 0.3) return 'Light air';
    if (strength < 0.7) return 'Breeze';
    if (strength < 1) return 'Fresh breeze';
    return 'Strong wind';
};

/**
 * The exposure the scene is shot at with the sun at a given height: a camera stops down as the
 * day brightens, or the high sun would wash the meadow out.
 *
 * @param elevation - The sun's height above the horizon, in degrees.
 * @returns The exposure.
 */
const exposureFor = (elevation: number) => (1 / (1 + Math.max(elevation - 9, 0) * 0.05)).toFixed(3);

export default function GoldenMeadow() {
    return (
        // A few hundred thousand blades of grass are a lot of vertices to shade, so the pixel
        // ratio is capped: the temporal antialiasing smooths the blades out more cheaply than
        // more pixels would
        <Application maxPixelRatio={1.5} deviceTypes={DEVICE_TYPES}>
            <Scene />
        </Application>
    );
}

function Scene() {
    const app = useApp();

    // The sound of the meadow: crickets, a skylark and a distant blackbird, and the wind in the
    // grass
    const { asset: meadowEvening, loading: loadingEvening } = useAudio(asset('sounds/meadow-evening.mp3'));
    const { asset: meadowWind, loading: loadingWind } = useAudio(asset('sounds/meadow-wind.mp3'));

    // What the original's script attributes name with `entity:camera`, `entity:sun` and
    // `entity:ambience`
    const [camera, setCamera] = useState<PcEntity | null>(null);
    const [sun, setSun] = useState<PcEntity | null>(null);
    const [ambience, setAmbience] = useState<PcEntity | null>(null);

    // The panel's controls. Where the original keeps a value in an attribute of an element, this
    // keeps it in state.
    const [elevation, setElevation] = useState(9);
    const [strength, setStrength] = useState(0.6);
    const [sound, setSound] = useState(true);
    const [walking, setWalking] = useState(true);
    const [effects, setEffects] = useState(true);
    const [expanded, setExpanded] = useState(false);
    const panel = useRef<HTMLDivElement>(null);
    const fold = useRef<HTMLButtonElement>(null);

    // The haze that turns the far hills blue.
    // Library gap: there is no component for the scene's own settings, so <pc-scene fog="exp"
    // fog-color="#8fa4c0" fog-density="0.0008"> is set on the engine scene.
    useEffect(() => {
        const { fog } = app.scene;
        fog.type = FOG_EXP;
        fog.color = new Color().fromString('#8fa4c0');
        fog.density = 0.0008;
        return () => {
            if (app.scene) app.scene.fog.type = FOG_NONE;
        };
    }, [app]);

    // The same gap: the sun slider sets <pc-scene exposure> along with the sky's elevation.
    useEffect(() => {
        app.scene.exposure = Number(exposureFor(elevation));
        return () => {
            if (app.scene) app.scene.exposure = 1;
        };
    }, [app, elevation]);

    // The camera frame's finishing touches, which the effects toggle turns on and off together. Its
    // tone mapping stays on either way, so the meadow keeps its colors without them
    const taa = useMemo(() => Object.assign(new Taa(), { enabled: effects }), [effects]);
    const bloom = useMemo(
        () => Object.assign(new Bloom(), { enabled: effects, intensity: 0.006, blurLevel: 8 }),
        [effects]
    );
    const dof = useMemo(
        () =>
            Object.assign(new Dof(), {
                enabled: effects,
                highQuality: false,
                nearBlur: true,
                focusDistance: 7,
                focusRange: 6,
                blurRadius: 3
            }),
        [effects]
    );
    const vignette = useMemo(
        () =>
            Object.assign(new Vignette(), {
                enabled: effects,
                intensity: 0.35,
                inner: 0.55,
                outer: 1.25,
                curvature: 0.5
            }),
        [effects]
    );

    // Folded, the rest of the pill opens the panel too, not just the fold button - a far easier
    // target on a phone. The pill's buttons keep their own jobs.
    useEffect(() => {
        const element = panel.current!;
        const onClick = (event: MouseEvent) => {
            const folded =
                fold.current!.getAttribute('aria-expanded') === 'false' &&
                getComputedStyle(fold.current!).display !== 'none';
            if (folded && !(event.target as Element).closest('button')) {
                fold.current!.click();
            }
        };
        element.addEventListener('click', onClick);
        return () => element.removeEventListener('click', onClick);
    }, []);

    // Show the panel once the meadow is growing. The original's meadowGrass exists once its app
    // has loaded every asset and built the scene; here the script is made at once, and the sounds
    // arrive after it.
    const [grass, setGrass] = useState<PcScript | null>(null);
    const ready = grass !== null && !loadingEvening && !loadingWind;

    return (
        <>
            {/* The camera walks the meadow at eye height, with meadowGlide, and the camera frame
                finishes the picture as a film camera would: temporal antialiasing to settle the
                shimmer of thin blades, a shallow depth of field focused a few paces ahead, and a
                little bloom where the low sun catches */}
            <Entity name="camera" ref={setCamera}>
                <Camera fov={50} nearClip={0.05} farClip={4000} />
                <AudioListener />
                <Script script={MeadowGlide} paused={!walking} />
                <Script
                    script={CameraFrame}
                    rendering={RENDERING}
                    taa={taa}
                    bloom={bloom}
                    dof={dof}
                    vignette={vignette}
                />
            </Entity>
            {/* The sun: proceduralSky below points and colors it */}
            <Entity name="sun" ref={setSun}>
                <Light
                    type="directional"
                    intensity={3.2}
                    castShadows
                    shadowResolution={2048}
                    numCascades={4}
                    shadowDistance={400}
                    shadowBias={0.2}
                    normalOffsetBias={0.05}
                    shadowType={SHADOW_PCF3_32F}
                />
            </Entity>
            {/* The engine's procedural sky, an hour before sunset */}
            <Entity name="sky">
                <Script script={ProceduralSky} sunLight={sun} azimuth={250} elevation={elevation} turbidity={4} />
            </Entity>
            {/* Clouds, and the haze below them that the land fades into with distance */}
            <Entity name="clouds">
                <Script script={MeadowSky} sun={sun} />
            </Entity>
            {/* The meadow's sound, all around you: the evening's crickets and birds, and the wind
                in the grass, which meadowWind turns up and down */}
            <Entity name="ambience" ref={setAmbience}>
                <Sound positional={false}>
                    <SoundSlot name="evening" asset={meadowEvening} volume={0.6} loop autoPlay />
                    <SoundSlot name="wind" asset={meadowWind} volume={0} loop autoPlay />
                </Sound>
            </Entity>
            {/* The wind, which the grass, the clouds and the pollen all drift on, heard from where
                the camera stands */}
            <Entity name="wind">
                <Script script={MeadowWind} heading={60} strength={strength} sound={ambience} listener={camera} />
            </Entity>
            {/* The land, and the grass on it */}
            <Entity name="terrain">
                <Script script={MeadowTerrain} />
            </Entity>
            <Entity name="trees">
                <Script script={MeadowTrees} />
            </Entity>
            <Entity name="grass">
                <Script script={MeadowGrass} camera={camera} ref={setGrass} />
            </Entity>
            <Entity name="pollen">
                <Script script={MeadowPollen} sun={sun} />
            </Entity>
            {createPortal(
                <div className={ready ? 'meadow-panel example-panel ready' : 'meadow-panel example-panel'} ref={panel}>
                    <div className="meadow-head">
                        <svg className="meadow-mark" viewBox="0 0 34 34" aria-hidden="true">
                            <defs>
                                <radialGradient id="mark-sun" cx="0.5" cy="0.5" r="0.5">
                                    <stop offset="0" stopColor="#fff3d0" />
                                    <stop offset="0.6" stopColor="#f7c465" />
                                    <stop offset="1" stopColor="#e08a2e" />
                                </radialGradient>
                            </defs>
                            <circle cx="17" cy="15" r="9" fill="url(#mark-sun)" />
                            <path
                                d="M5 33 C6 27 8 23 11 18 M10 33 C11 27 13 23 16 20 M16 33 C17 28 19 24 23 21 M21 33 C22 28 25 25 29 23 M26 33 C27 30 29 28 32 27"
                                stroke="#c9a14f"
                                strokeWidth="1.6"
                                strokeLinecap="round"
                                fill="none"
                            />
                        </svg>
                        <div>
                            <h1 className="meadow-title">Golden Meadow</h1>
                            <p className="meadow-hint">Drag to look around</p>
                        </div>
                        <div className="meadow-buttons">
                            <button
                                type="button"
                                className="meadow-button"
                                id="sound-toggle"
                                aria-pressed={sound}
                                aria-label="Sound"
                                title="Sound"
                                onClick={() => {
                                    const on = !sound;
                                    setSound(on);
                                    app.systems.sound!.volume = on ? 1 : 0;
                                }}
                            >
                                <svg className="sound-on" viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M11 5 6 9H3v6h3l5 4z" />
                                    <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                                    <path d="M18.5 5.5a9 9 0 0 1 0 13" />
                                </svg>
                                <svg className="sound-off" viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M11 5 6 9H3v6h3l5 4z" />
                                    <path d="m16 9.5 5 5" />
                                    <path d="m21 9.5-5 5" />
                                </svg>
                            </button>
                            <button
                                type="button"
                                className="meadow-button"
                                id="walk-toggle"
                                aria-pressed={walking}
                                aria-label="Walk"
                                title="Walk"
                                onClick={() => setWalking(!walking)}
                            >
                                <svg className="walk-pause" viewBox="0 0 14 14" aria-hidden="true">
                                    <rect x="2" y="1" width="3.5" height="12" rx="1" />
                                    <rect x="8.5" y="1" width="3.5" height="12" rx="1" />
                                </svg>
                                <svg className="walk-play" viewBox="0 0 14 14" aria-hidden="true">
                                    <path d="M3 1.5v11a.6.6 0 0 0 .9.5l9-5.5a.6.6 0 0 0 0-1l-9-5.5a.6.6 0 0 0-.9.5z" />
                                </svg>
                            </button>
                            {/* The camera frame's effects: antialiasing, bloom, depth of field and
                                vignette */}
                            <button
                                type="button"
                                className="meadow-button"
                                id="effects-toggle"
                                aria-pressed={effects}
                                aria-label="Post effects"
                                title="Post effects"
                                onClick={() => setEffects(!effects)}
                            >
                                <svg className="effects-on" viewBox="0 0 14 14" aria-hidden="true">
                                    <path d="M7 1c.4 3.3 2.7 5.6 6 6-3.3.4-5.6 2.7-6 6-.4-3.3-2.7-5.6-6-6 3.3-.4 5.6-2.7 6-6z" />
                                </svg>
                                <svg className="effects-off" viewBox="0 0 14 14" aria-hidden="true">
                                    <path d="M7 1.5c.4 3 2.5 5.1 5.5 5.5-3 .4-5.1 2.5-5.5 5.5-.4-3-2.5-5.1-5.5-5.5 3-.4 5.1-2.5 5.5-5.5z" />
                                </svg>
                            </button>
                            {/* Only on a short screen, where the panel starts folded away, and
                                folds the panel while it reads false */}
                            <button
                                type="button"
                                className="meadow-button meadow-fold"
                                id="meadow-fold"
                                ref={fold}
                                aria-expanded={expanded}
                                aria-controls="meadow-controls"
                                aria-label="Controls"
                                title="Controls"
                                onClick={() => setExpanded(!expanded)}
                            >
                                <svg viewBox="0 0 14 14" aria-hidden="true">
                                    <path d="M3 8.5 7 4.5l4 4" />
                                </svg>
                            </button>
                        </div>
                    </div>
                    <div className="meadow-controls" id="meadow-controls">
                        <label className="meadow-control">
                            <span>Sun</span>
                            <input
                                type="range"
                                id="sun-slider"
                                min="2"
                                max="40"
                                step="0.5"
                                value={elevation}
                                onChange={(event) => setElevation(Number(event.target.value))}
                            />
                            <output id="sun-value" htmlFor="sun-slider">
                                {timeOfDay(elevation)}
                            </output>
                        </label>
                        {/* The wind is heard as well as seen: meadowWind turns its sound up and down
                            with its strength */}
                        <label className="meadow-control">
                            <span>Wind</span>
                            <input
                                type="range"
                                id="wind-slider"
                                min="0"
                                max="1.2"
                                step="0.05"
                                value={strength}
                                onChange={(event) => setStrength(Number(event.target.value))}
                            />
                            <output id="wind-value" htmlFor="wind-slider">
                                {windName(strength)}
                            </output>
                        </label>
                    </div>
                </div>,
                document.body
            )}
        </>
    );
}
