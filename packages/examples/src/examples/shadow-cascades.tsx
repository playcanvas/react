// Ported from https://github.com/playcanvas/web-components/blob/main/examples/shadow-cascades.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Light, Script } from '@playcanvas/react/components';
import { useApp } from '@playcanvas/react/hooks';
import { Color, FOG_EXP2, TONEMAP_ACES, Vec2, Vec3 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';

import { asset } from '../assets.ts';
import { Model } from '../lib/Model.tsx';
import { Sky } from '../lib/Sky.tsx';
import { XrScripts } from '../lib/XrScripts.tsx';

import './shadow-cascades.css';

// near-clip and far-clip are read by the panel below to plot the splits
const NEAR_CLIP = 0.5;
const FAR_CLIP = 600;

const FOCUS = new Vec3(0, 6, -85);
const PITCH_RANGE = new Vec2(-40, 18);
const ZOOM_RANGE = new Vec2(1, 400);

export default function ShadowCascades() {
    return (
        <Application>
            <Fog />
            {/* The sky is loaded for its lighting only - drawn as a skybox it would have to be
                bright enough to wash the sun's shadows out, so the backdrop is the camera's
                clear color instead and the haze blends the horizon into it. */}
            <Sky src={asset('skies/dry-lake-bed-2k.hdr')} lighting enabled={false} intensity={0.3} />
            {/* Camera (with XR support) at the near end of the causeway. The rig itself stays at
                the origin, which puts you on the paving at ground level in XR rather than at the
                desk-view height above it. */}
            <Entity name="camera-root">
                <Entity name="camera" position={[8, 13, 46]}>
                    <Camera
                        nearClip={NEAR_CLIP}
                        farClip={FAR_CLIP}
                        fov={48}
                        toneMapping={TONEMAP_ACES}
                        clearColor="#e8c79b"
                    />
                    <Script
                        script={CameraControls}
                        focusPoint={FOCUS}
                        moveSpeed={16}
                        moveFastSpeed={48}
                        pitchRange={PITCH_RANGE}
                        zoomRange={ZOOM_RANGE}
                    />
                </Entity>
                <XrScripts />
            </Entity>
            <Sun />
            <Model name="ruins" src={asset('models/desert-ruins.glb')} />
        </Application>
    );
}

/**
 * `<pc-scene fog="exp2" fog-color="#e8c79b" fog-density="0.0018">`. @playcanvas/react has no
 * component for the scene's settings, so this goes through the app (notes/shadow-cascades.md).
 */
function Fog() {
    const app = useApp();
    useEffect(() => {
        const fog = app.scene.fog;
        fog.type = FOG_EXP2;
        fog.color = new Color().fromString('#e8c79b');
        fog.density = 0.0018;
    }, [app]);
    return null;
}

/**
 * The sun and the panel that drives it. Each control owns one attribute of the light; where the
 * original keeps the value in the `<pc-light>` attribute, this keeps it in state.
 */
function Sun() {
    const [numCascades, setNumCascades] = useState(4);
    const [cascadeDistribution, setCascadeDistribution] = useState(0.5);
    const [cascadeBlend, setCascadeBlend] = useState(0.06);
    const [shadowDistance, setShadowDistance] = useState(250);
    const [shadowResolution, setShadowResolution] = useState(2048);

    /**
     * The renderer's own split maths: each cascade boundary is a lerp between a linear and
     * a logarithmic division of the shadowed range, biased by cascade-distribution.
     */
    const splitDistances = () => {
        const count = numCascades;
        const near = NEAR_CLIP;
        const far = Math.min(FAR_CLIP, shadowDistance);
        const distribution = cascadeDistribution;
        const out = [];
        for (let i = 1; i < count; i++) {
            const fraction = i / count;
            const linear = near + (far - near) * fraction;
            const logarithmic = near * (far / near) ** fraction;
            out.push(linear + (logarithmic - linear) * distribution);
        }
        out.push(far);
        return { near, far, splits: out };
    };

    const { near, far, splits } = splitDistances();
    // Distribution and blend do nothing until there is more than one cascade
    const single = splits.length === 1;

    return (
        <>
            {/* A late-afternoon sun raking across the ruins, so shadows run for tens of
                meters - exactly the case a single shadow map cannot resolve. A positive
                pitch would tip the light up into the sky, hence the negative angle. */}
            <Entity name="sun" rotation={[-32, 228, 0]}>
                <Light
                    type="directional"
                    color="#ffd9a8"
                    intensity={4.5}
                    castShadows
                    numCascades={numCascades}
                    cascadeDistribution={cascadeDistribution}
                    cascadeBlend={cascadeBlend}
                    shadowDistance={shadowDistance}
                    shadowResolution={shadowResolution}
                    shadowBias={0.05}
                    normalOffsetBias={0.15}
                />
            </Entity>
            {createPortal(
                <div className="shadow-panel example-panel">
                    <span className="panel-caption">Cascade split distances (m)</span>
                    <div className="split-bar" id="split-bar">
                        {splits.map((end, i) => (
                            <span
                                key={i}
                                className="split-seg"
                                style={
                                    {
                                        flexBasis: `${((end - (i ? splits[i - 1] : near)) / (far - near)) * 100}%`,
                                        '--tint': `${0.85 - i * 0.17}`
                                    } as CSSProperties
                                }
                            >
                                {Math.round(end)}
                            </span>
                        ))}
                    </div>
                    <label>
                        Cascades
                        <input
                            id="cascades"
                            type="range"
                            min="1"
                            max="4"
                            step="1"
                            value={numCascades}
                            onChange={(event) => setNumCascades(event.target.valueAsNumber)}
                        />
                        <span className="shadow-value" id="cascades-value">{`${numCascades}`}</span>
                    </label>
                    <label id="distribution-row" className={single ? 'inert' : undefined}>
                        Distribution
                        <input
                            id="distribution"
                            type="range"
                            min="0"
                            max="1"
                            step="0.01"
                            disabled={single}
                            value={cascadeDistribution}
                            onChange={(event) => setCascadeDistribution(event.target.valueAsNumber)}
                        />
                        <span className="shadow-value" id="distribution-value">
                            {cascadeDistribution.toFixed(2)}
                        </span>
                    </label>
                    <label id="blend-row" className={single ? 'inert' : undefined}>
                        Blend
                        <input
                            id="blend"
                            type="range"
                            min="0"
                            max="0.2"
                            step="0.01"
                            disabled={single}
                            value={cascadeBlend}
                            onChange={(event) => setCascadeBlend(event.target.valueAsNumber)}
                        />
                        <span className="shadow-value" id="blend-value">
                            {cascadeBlend.toFixed(2)}
                        </span>
                    </label>
                    <label>
                        Distance
                        <input
                            id="distance"
                            type="range"
                            min="50"
                            max="400"
                            step="10"
                            value={shadowDistance}
                            onChange={(event) => setShadowDistance(event.target.valueAsNumber)}
                        />
                        <span className="shadow-value" id="distance-value">{`${shadowDistance} m`}</span>
                    </label>
                    <label>
                        Resolution
                        <select
                            id="resolution"
                            value={shadowResolution}
                            onChange={(event) => setShadowResolution(Number(event.target.value))}
                        >
                            <option value="512">512</option>
                            <option value="1024">1024</option>
                            <option value="2048">2048</option>
                        </select>
                    </label>
                    <p className="hint">
                        Resolution is the whole cascade atlas, so four cascades each get a quarter of it. Fly with
                        W/A/S/D to watch the splits follow the camera.
                    </p>
                </div>,
                document.body
            )}
        </>
    );
}
