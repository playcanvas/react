import {
    Anim,
    Application,
    Camera,
    DomPortal,
    Entity,
    Environment,
    Fog,
    Light,
    Model,
    Render,
    Script,
    useAnimation,
    useAppEvent,
    useMaterial,
    useModel,
    useTexture
} from '@playcanvas/react';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { SHADOW_PCSS_32F, Vec2, Vec3 } from 'playcanvas';
import type { AnimComponent, AnimTrack, ContainerResource } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { Bloom, CameraFrame, Rendering, Ssao, Vignette } from 'playcanvas/scripts/esm/camera-frame.mjs';
import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, RefObject } from 'react';

import { asset } from '../assets.ts';

import './robot-arm.css';

const FOCUS_POINT = new Vec3(0, 0.85, 0);
const ZOOM_RANGE = new Vec2(1.2, 9);

const RENDERING = Object.assign(new Rendering(), {
    toneMapping: 'neutral',
    samples: 4,
    renderFormat: 'rgba16',
    renderFormatFallback0: 'rg11b10',
    renderFormatFallback1: 'rgba8'
});
const BLOOM = Object.assign(new Bloom(), { enabled: true, intensity: 0.01, blurLevel: 3 });
const SSAO = Object.assign(new Ssao(), {
    type: 'combine',
    blurEnabled: true,
    intensity: 0.55,
    radius: 0.4,
    samples: 16,
    power: 3,
    minAngle: 20,
    scale: 1
});
const VIGNETTE = Object.assign(new Vignette(), {
    enabled: true,
    inner: 0.55,
    outer: 1.4,
    curvature: 0.7,
    intensity: 0.45
});

const CLIPS = [
    { name: 'idle', loop: true },
    { name: 'pick', loop: true },
    { name: 'place', loop: true },
    { name: 'inspect', loop: true },
    { name: 'stow', loop: false },
    { name: 'calibrate', loop: true }
] as const;

const CLIPS_BY_NAME = new Map<string, { name: string; loop: boolean }>(CLIPS.map((c) => [c.name, c]));
const SPEEDS = [1, 0.5, 0.25] as const;
const BLEND = 0.35;
const SEEK_TO: Record<string, number> = { Home: 0, End: 0.999 };
const SEEK_BY: Record<string, number> = { ArrowLeft: -0.05, ArrowRight: 0.05 };

const DECODERS = { meshopt: { decoder: MeshoptDecoder } };

export default function RobotArm() {
    return (
        <Application decoders={DECODERS}>
            <RobotArmScene />
        </Application>
    );
}

function RobotArmScene() {
    const studio = useTexture(asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp'), { encoding: 'rgbe' });
    const arm = useModel(asset('models/robot-arm.glb'));
    const calibrateClip = useAnimation(asset('models/robot-arm-calibrate.glb'));

    const floorMat = useMaterial({
        diffuse: '#4d5157',
        useMetalness: true,
        metalness: 0,
        gloss: 0.78,
        glossInvert: true
    });

    const animRef = useRef<AnimComponent | null>(null);
    const [speedIndex, setSpeedIndex] = useState(0);

    const tracks = useMemo(() => {
        const container = arm.resource as ContainerResource | null;
        const map = new Map<string, AnimTrack>();
        if (container?.animations) {
            for (const animAsset of container.animations) {
                const track = animAsset.resource as AnimTrack | undefined;
                if (track?.name) {
                    map.set(track.name, track);
                }
            }
        }
        return map;
    }, [arm]);

    return (
        <>
            <Fog type="exp2" color="#050608" density={0.09} />
            <Environment src={studio} encoding="rgbe" skyboxIntensity={0.7} lighting showSkybox={false} />

            {/* Camera */}
            <Entity name="camera" position={[1.75, 1.4, 2.15]}>
                <Camera clearColor="#030304" />
                <Script script={CameraControls} focusPoint={FOCUS_POINT} zoomRange={ZOOM_RANGE} />
                <Script script={CameraFrame} rendering={RENDERING} bloom={BLOOM} ssao={SSAO} vignette={VIGNETTE} />
            </Entity>

            {/* Light */}
            <Entity name="light" rotation={[48, 38, 0]}>
                <Light
                    type="directional"
                    castShadows
                    shadowType={SHADOW_PCSS_32F}
                    intensity={0.9}
                    shadowDistance={12}
                    shadowResolution={2048}
                    normalOffsetBias={0.02}
                    penumbraSize={0.014}
                    penumbraFalloff={5}
                    shadowSamples={16}
                    shadowBlockerSamples={16}
                />
            </Entity>

            {/* Robot arm */}
            <Model name="robot-arm" asset={arm}>
                <Anim ref={animRef} activate speed={SPEEDS[speedIndex]}>
                    <Anim.Clip name="idle" track={tracks.get('idle') ?? null} />
                    <Anim.Clip name="pick" track={tracks.get('pick') ?? null} />
                    <Anim.Clip name="place" track={tracks.get('place') ?? null} />
                    <Anim.Clip name="inspect" track={tracks.get('inspect') ?? null} />
                    <Anim.Clip name="stow" track={tracks.get('stow') ?? null} loop={false} />
                    <Anim.Clip name="calibrate" track={calibrateClip} speed={1.4} />
                </Anim>
            </Model>

            {/* Floor */}
            <Entity name="floor" position={[0, -0.05, 0]} scale={[80, 0.1, 80]}>
                <Render type="box" material={floorMat} />
            </Entity>

            <TransportBar
                animRef={animRef}
                speedIndex={speedIndex}
                onCycleSpeed={() => setSpeedIndex((i) => (i + 1) % SPEEDS.length)}
            />
        </>
    );
}

interface TransportBarProps {
    animRef: RefObject<AnimComponent | null>;
    speedIndex: number;
    onCycleSpeed: () => void;
}

function seekAnimComponent(anim: AnimComponent | null, fraction: number): void {
    const layer = anim?.baseLayer;
    if (!layer) return;
    const clamped = Math.min(1, Math.max(0, fraction));
    layer.activeStateCurrentTime = clamped * layer.activeStateDuration;
}

function setAnimPlaying(anim: AnimComponent | null, playing: boolean): void {
    if (!anim) return;
    anim.playing = playing;
    if (anim.baseLayer) {
        anim.baseLayer.playing = playing;
    }
}

function TransportBar({ animRef, speedIndex, onCycleSpeed }: TransportBarProps) {
    const [paused, setPaused] = useState(false);
    const [clipName, setClipName] = useState('idle');
    const [blend, setBlend] = useState(true);

    const scrubRef = useRef<HTMLDivElement | null>(null);
    const railRef = useRef<HTMLDivElement | null>(null);
    const fillRef = useRef<HTMLDivElement | null>(null);
    const readoutRef = useRef<HTMLSpanElement | null>(null);

    const getTrackProgress = () => {
        const layer = animRef.current?.baseLayer ?? null;
        const duration = layer ? layer.activeStateDuration : 0;
        const raw = duration > 0 && layer ? layer.activeStateCurrentTime / duration : 0;
        const loops = CLIPS_BY_NAME.get(layer?.activeState ?? '')?.loop ?? true;
        return loops ? raw - Math.floor(raw) : Math.min(1, Math.max(0, raw));
    };

    const seekTo = (fraction: number) => {
        seekAnimComponent(animRef.current, fraction);
    };

    const seekToEvent = (event: PointerEvent<HTMLDivElement>) => {
        const rail = railRef.current;
        if (!rail) return;
        const bounds = rail.getBoundingClientRect();
        seekTo((event.clientX - bounds.left) / bounds.width);
    };

    const handleTogglePlay = () => {
        const nextPaused = !paused;
        setPaused(nextPaused);
        setAnimPlaying(animRef.current, !nextPaused);
    };

    const handleClipChange = (nextClip: string) => {
        setClipName(nextClip);
        animRef.current?.baseLayer?.transition(nextClip, blend ? BLEND : 0);
    };

    const handleScrubPointerDown = (event: PointerEvent<HTMLDivElement>) => {
        seekToEvent(event);
        event.currentTarget.setPointerCapture(event.pointerId);
    };

    const handleScrubPointerMove = (event: PointerEvent<HTMLDivElement>) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            seekToEvent(event);
        }
    };

    const handleScrubKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const to = SEEK_TO[event.key];
        const by = SEEK_BY[event.key];
        if (to === undefined && by === undefined) return;
        event.preventDefault();
        seekTo(to ?? getTrackProgress() + by);
    };

    useAppEvent('update', () => {
        const layer = animRef.current?.baseLayer ?? null;
        if (!layer) return;
        const duration = layer.activeStateDuration;
        const progress = getTrackProgress();

        if (fillRef.current) {
            fillRef.current.style.width = `${progress * 100}%`;
        }
        if (readoutRef.current) {
            readoutRef.current.textContent = `${(progress * duration).toFixed(2)} / ${duration.toFixed(2)}s`;
        }
        if (scrubRef.current) {
            scrubRef.current.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
        }
        if (layer.activeState !== clipName && CLIPS_BY_NAME.has(layer.activeState)) {
            setClipName(layer.activeState);
        }
    });

    return (
        <DomPortal target={document.body}>
            <div className="anim-bar">
                <button
                    id="transport"
                    className={`anim-ctl icon ${paused ? 'icon-play' : 'icon-pause'}`}
                    type="button"
                    aria-label={paused ? 'Play' : 'Pause'}
                    onClick={handleTogglePlay}
                />
                <select
                    id="clip"
                    className="anim-select"
                    aria-label="Clip"
                    value={clipName}
                    onChange={(e) => handleClipChange(e.currentTarget.value)}
                >
                    {CLIPS.map(({ name }) => (
                        <option key={name} value={name}>
                            {name[0].toUpperCase()}
                            {name.slice(1)}
                        </option>
                    ))}
                </select>
                <div
                    ref={scrubRef}
                    id="scrub"
                    className="anim-scrub"
                    tabIndex={0}
                    role="slider"
                    aria-label="Playhead"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={0}
                    onPointerDown={handleScrubPointerDown}
                    onPointerMove={handleScrubPointerMove}
                    onKeyDown={handleScrubKeyDown}
                >
                    <div ref={railRef} className="anim-rail">
                        <div ref={fillRef} id="fill" className="anim-fill" />
                    </div>
                </div>
                <span ref={readoutRef} id="readout" className="anim-readout">
                    0.00 / 0.00s
                </span>
                <button
                    id="speed"
                    className={speedIndex !== 0 ? 'anim-ctl active' : 'anim-ctl'}
                    type="button"
                    onClick={onCycleSpeed}
                >
                    {SPEEDS[speedIndex]}x
                </button>
                <label className="anim-check">
                    <input
                        id="blend"
                        type="checkbox"
                        checked={blend}
                        onChange={(e) => setBlend(e.currentTarget.checked)}
                    />{' '}
                    Blend
                </label>
            </div>
        </DomPortal>
    );
}
