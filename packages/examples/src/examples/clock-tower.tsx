import {
    Application,
    AudioListener,
    Camera,
    DomPortal,
    Entity,
    Environment,
    Light,
    Model,
    Node,
    ParticleSystem,
    Render,
    Script,
    Sound,
    useApp,
    useAppEvent,
    useAudio,
    useJson,
    useMaterial,
    useModel,
    useTexture
} from '@playcanvas/react';
import type { ComponentProps } from '@playcanvas/react';
import { BLEND_NORMAL, CULLFACE_NONE, Color, SHADOW_PCF5_32F, Vec2, Vec3 } from 'playcanvas';
import type { Entity as PcEntity } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { Bloom, CameraFrame, Rendering, Vignette, VolumetricFog } from 'playcanvas/scripts/esm/camera-frame.mjs';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';

import { asset } from '../assets.ts';
import { BeamDust, LampSway, TowerChimes, TowerClock, TowerDaylight } from '../scripts/clock-tower.mjs';

import './clock-tower.css';

const DECODERS = {
    draco: {
        jsUrl: asset('modules/draco/draco.wasm.js'),
        wasmUrl: asset('modules/draco/draco.wasm.wasm')
    }
};

const SRGB_TEXTURE = { data: { srgb: true } };

const FOCUS_POINT = new Vec3(-0.05, 1.55, -0.5);
const PITCH_RANGE = new Vec2(-50, 22);
const YAW_RANGE = new Vec2(-120, 120);
const ZOOM_RANGE = new Vec2(0.6, 2.7);
const DUST_ORIGIN = new Vec3(0, 3.4, -3.3);

const RENDERING = Object.assign(new Rendering(), {
    toneMapping: 'aces',
    samples: 4,
    renderFormat: 'rgba16',
    renderFormatFallback0: 'rg11b10',
    renderFormatFallback1: 'rgba8'
});
const BLOOM = Object.assign(new Bloom(), { enabled: true, intensity: 0.05, blurLevel: 5 });
const VIGNETTE = Object.assign(new Vignette(), {
    enabled: true,
    intensity: 0.35,
    inner: 0.55,
    outer: 1.3,
    curvature: 0.5
});

const DIAL_LAMPS: readonly { name: string; bulb: string; filament: string; position: [number, number, number] }[] = [
    { name: 'dial-lamp-1', bulb: 'dial-bulb-1', filament: 'dial-filament-1', position: [1.117, 4.517, -3.28] },
    { name: 'dial-lamp-2', bulb: 'dial-bulb-2', filament: 'dial-filament-2', position: [-1.117, 4.517, -3.28] },
    { name: 'dial-lamp-3', bulb: 'dial-bulb-3', filament: 'dial-filament-3', position: [-1.117, 2.283, -3.28] },
    { name: 'dial-lamp-4', bulb: 'dial-bulb-4', filament: 'dial-filament-4', position: [1.117, 2.283, -3.28] }
];

const TIME_FORMAT = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
const HOUR_FORMAT = new Intl.DateTimeFormat(undefined, { hour: 'numeric', timeZone: 'UTC' });
const SCALE_MARKS = [
    { hour: 0, at: 0 },
    { hour: 6, at: 0.25 },
    { hour: 12, at: 0.5 },
    { hour: 18, at: 0.75 },
    { hour: 24, at: 1 }
].map((mark) => ({
    ...mark,
    label: HOUR_FORMAT.format(mark.hour * 3600000)
}));

export default function ClockTower() {
    return (
        <Application maxPixelRatio={2} decoders={DECODERS}>
            <ClockTowerScene />
        </Application>
    );
}

function ClockTowerScene() {
    const room = useModel(asset('models/clock-tower-room.glb'));
    const mechanism = useModel(asset('models/clock-tower-mechanism.glb'));
    const roomLight = useTexture(asset('skies/clock-tower-512.rgbe.webp'), { encoding: 'rgbe' });
    const mote = useTexture(asset('particles/mote.webp'), SRGB_TEXTURE);
    const dust = useJson(asset('particles/dust.json'));
    const tick = useAudio(asset('sounds/clock-tick.mp3'));
    const tock = useAudio(asset('sounds/clock-tock.mp3'));
    const bell = useAudio(asset('sounds/clock-bell.mp3'));

    const opalGlass = useMaterial({
        diffuse: '#efe8d8',
        cull: CULLFACE_NONE,
        gloss: 0,
        useMetalness: true,
        metalness: 0
    });
    const bulbGlass = useMaterial({
        diffuse: '#f7f3ea',
        opacity: 0.3,
        blendType: BLEND_NORMAL,
        opacityFadesSpecular: false,
        depthWrite: false,
        useMetalness: true,
        metalness: 0,
        gloss: 0.9,
        emissive: '#ffd9a8',
        emissiveIntensity: 60
    });
    const filament = useMaterial({
        diffuse: '#141414',
        emissive: '#ffc27a',
        emissiveIntensity: 300,
        useMetalness: true,
        metalness: 0
    });
    const bulbCap = useMaterial({
        diffuse: '#b59052',
        useMetalness: true,
        metalness: 1,
        gloss: 0.65
    });

    const [cameraEntity, setCameraEntity] = useState<PcEntity | null>(null);
    const [sunEntity, setSunEntity] = useState<PcEntity | null>(null);
    const [clockEntity, setClockEntity] = useState<PcEntity | null>(null);
    const [belfryEntity, setBelfryEntity] = useState<PcEntity | null>(null);
    const [dialGlassEntity, setDialGlassEntity] = useState<PcEntity | null>(null);
    const clockScriptRef = useRef<TowerClock | null>(null);

    const volumetricFog = useMemo(
        () =>
            Object.assign(new VolumetricFog(), {
                enabled: true,
                light: sunEntity,
                localOmniLights: true,
                localSpotLights: true,
                tint: new Color(1, 0.95, 0.88),
                density: 0.08,
                heightFalloff: 0,
                anisotropy: 0.6,
                maxDistance: 9,
                steps: 16,
                localSteps: 12,
                scale: 0.5
            }),
        [sunEntity]
    );

    const dustProps = dust.resource as ComponentProps<'particlesystem'>;

    return (
        <>
            <Environment src={roomLight} encoding="rgbe" lighting showSkybox={false} />

            {/* Camera */}
            <Entity ref={setCameraEntity} name="camera" position={[1.3, 1, 1.6]}>
                <Camera fov={64} nearClip={0.05} farClip={30} clearColor="#000000" />
                <AudioListener />
                <Script
                    script={CameraControls}
                    focusPoint={FOCUS_POINT}
                    enableFly={false}
                    enablePan={false}
                    pitchRange={PITCH_RANGE}
                    yawRange={YAW_RANGE}
                    zoomRange={ZOOM_RANGE}
                />
                {sunEntity && (
                    <Script
                        script={CameraFrame}
                        rendering={RENDERING}
                        bloom={BLOOM}
                        vignette={VIGNETTE}
                        volumetricFog={volumetricFog}
                    />
                )}
            </Entity>

            {/* Sun by day and moon by night */}
            <Entity ref={setSunEntity} name="sun">
                <Light
                    type="directional"
                    intensity={4}
                    castShadows
                    shadowType={SHADOW_PCF5_32F}
                    shadowDistance={12}
                    shadowResolution={4096}
                    shadowBias={0.1}
                    normalOffsetBias={0.02}
                />
            </Entity>

            {/* Room */}
            <Model name="room" asset={room}>
                <Node name="work-lamp">
                    <Script script={LampSway} chimes={belfryEntity ?? undefined} />
                    <Entity name="work-light" position={[0, -3.63, 0]} tags="lamp">
                        <Light
                            type="spot"
                            color="#ffd9a0"
                            intensity={7}
                            range={5}
                            innerConeAngle={25}
                            outerConeAngle={58}
                            castShadows
                            shadowResolution={1024}
                            normalOffsetBias={0.02}
                            volumetricScattering={2.5}
                        />
                        <Entity name="work-glow" position={[0, 0.02, 0]}>
                            <Light type="omni" color="#ffd9a0" intensity={1.5} range={0.4} volumetricScattering={0.5} />
                        </Entity>
                        <Entity name="work-bulb" scale={[0.07, 0.07, 0.07]}>
                            <Render type="sphere" material={bulbGlass} castShadows={false} />
                        </Entity>
                        <Entity name="work-filament" rotation={[0, 0, 90]} scale={[0.003, 0.022, 0.003]}>
                            <Render type="cylinder" material={filament} castShadows={false} />
                        </Entity>
                        <Entity name="work-cap" position={[0, 0.042, 0]} scale={[0.024, 0.026, 0.024]}>
                            <Render type="cylinder" material={bulbCap} castShadows={false} />
                        </Entity>
                    </Entity>
                </Node>
            </Model>

            {/* Clock */}
            <Entity ref={setClockEntity} name="clock">
                <Script script={TowerClock} ref={clockScriptRef} />
                <Model asset={mechanism} />
                <Entity name="escapement" position={[0.125, 1.3, -0.35]}>
                    <Sound positional refDistance={1.5} maxDistance={30} volume={0.5}>
                        <Sound.Slot name="tick" asset={tick} overlap />
                        <Sound.Slot name="tock" asset={tock} overlap />
                    </Sound>
                </Entity>
            </Entity>

            {/* Belfry */}
            <Entity ref={setBelfryEntity} name="belfry" position={[2.45, 8.5, 1.8]}>
                <Sound positional refDistance={4} maxDistance={60} volume={0.8}>
                    <Sound.Slot name="bell-1" asset={bell} pitch={1.26} overlap />
                    <Sound.Slot name="bell-2" asset={bell} pitch={1.1225} overlap />
                    <Sound.Slot name="bell-3" asset={bell} overlap />
                    <Sound.Slot name="bell-4" asset={bell} pitch={0.7492} overlap />
                    <Sound.Slot name="hour" asset={bell} pitch={0.5} overlap />
                </Sound>
                <Script script={TowerChimes} clock={clockEntity ?? undefined} />
            </Entity>

            {/* Glass */}
            <Entity
                ref={setDialGlassEntity}
                name="dial-glass"
                position={[0, 3.4, -3.5]}
                rotation={[-90, 0, 0]}
                scale={[3.6, 1, 3.6]}
            >
                <Render type="plane" material={opalGlass} castShadows={false} />
            </Entity>
            <Entity name="east-glass" position={[-3.5, 2.95, -1.3]} rotation={[0, 0, 90]} scale={[1.6, 1, 0.5]}>
                <Render type="plane" material={opalGlass} castShadows={false} />
            </Entity>
            <Entity name="west-glass" position={[3.5, 2.95, -1.3]} rotation={[0, 0, -90]} scale={[1.6, 1, 0.5]}>
                <Render type="plane" material={opalGlass} castShadows={false} />
            </Entity>

            {/* Dial lamps */}
            <Entity name="dial-lamps">
                {DIAL_LAMPS.map((lamp) => (
                    <Entity key={lamp.name} name={lamp.name} position={lamp.position} tags="lamp">
                        <Light type="omni" color="#ffcf94" intensity={1.2} range={1.6} volumetricScattering={0.4} />
                        <Entity name={lamp.bulb} scale={[0.05, 0.05, 0.05]}>
                            <Render type="sphere" material={bulbGlass} castShadows={false} />
                        </Entity>
                        <Entity name={lamp.filament} rotation={[0, 0, 90]} scale={[0.0025, 0.016, 0.0025]}>
                            <Render type="cylinder" material={filament} castShadows={false} />
                        </Entity>
                    </Entity>
                ))}
            </Entity>

            {/* Dust in the sunbeam */}
            <Entity name="dust">
                <ParticleSystem {...dustProps} colorMapAsset={mote} />
                <Script script={BeamDust} light={sunEntity ?? undefined} origin={DUST_ORIGIN} />
            </Entity>

            {/* Daylight */}
            <Entity name="daylight">
                <Script
                    script={TowerDaylight}
                    clock={clockEntity ?? undefined}
                    sun={sunEntity ?? undefined}
                    camera={cameraEntity ?? undefined}
                    glass={dialGlassEntity ?? undefined}
                />
            </Entity>

            <ClockPanel clockRef={clockScriptRef} />
        </>
    );
}

function setSoundVolume(app: ReturnType<typeof useApp>, volume: number): void {
    if (app.systems.sound) {
        app.systems.sound.volume = volume;
    }
}

function ClockPanel({ clockRef }: { clockRef: RefObject<TowerClock | null> }) {
    const app = useApp();
    const [shownMinute, setShownMinute] = useState(-1);
    const [sliderMinute, setSliderMinute] = useState(0);
    const [keepingLocalTime, setKeepingLocalTime] = useState(true);
    const [soundOn, setSoundOn] = useState(true);

    const draggingRef = useRef(false);
    const shownRef = useRef(-1);
    const targetRef = useRef(-1);
    const localRef = useRef<boolean | null>(null);

    useAppEvent('update', () => {
        const clock = clockRef.current;
        if (!clock) return;

        const minute = Math.floor(clock.time / 60);
        if (minute !== shownRef.current) {
            shownRef.current = minute;
            setShownMinute(minute);
        }

        const target = Math.floor(clock.targetTime / 60);
        if (target !== targetRef.current && !draggingRef.current) {
            targetRef.current = target;
            setSliderMinute(target);
        }

        if (clock.keepingLocalTime !== localRef.current) {
            localRef.current = clock.keepingLocalTime;
            setKeepingLocalTime(clock.keepingLocalTime);
        }
    });

    const formattedParts = useMemo(() => {
        if (shownMinute < 0) return null;
        return TIME_FORMAT.formatToParts(shownMinute * 60000).filter(
            (part) => part.type !== 'literal' || part.value.trim() !== ''
        );
    }, [shownMinute]);

    const ariaValueText = useMemo(() => TIME_FORMAT.format(sliderMinute * 60000), [sliderMinute]);

    const handleSliderInput = (value: number) => {
        draggingRef.current = true;
        targetRef.current = value;
        setSliderMinute(value);
        clockRef.current?.setTime(value * 60, false);
    };

    const handleSliderChange = () => {
        draggingRef.current = false;
    };

    useEffect(() => {
        setSoundVolume(app, soundOn ? 1 : 0);
    }, [app, soundOn]);

    const handleSoundToggle = () => {
        setSoundOn((on) => !on);
    };

    return (
        <DomPortal target={document.body}>
            <div className="clock-panel example-panel">
                <div className="clock-head">
                    <div className="clock-time">
                        <output className="time-readout" id="time-readout" htmlFor="time-slider" aria-live="off">
                            {formattedParts
                                ? formattedParts.map((part, idx) =>
                                      part.type === 'dayPeriod' ? (
                                          <span key={idx} className="time-period">
                                              {part.value}
                                          </span>
                                      ) : (
                                          <Fragment key={idx}>{part.value}</Fragment>
                                      )
                                  )
                                : '--:--'}
                        </output>
                        <span className={keepingLocalTime ? 'time-status' : 'time-status set'} id="time-status">
                            {keepingLocalTime ? 'Local time' : 'Set by hand'}
                        </span>
                    </div>
                    <button
                        type="button"
                        className="icon-button"
                        id="local-time"
                        disabled={keepingLocalTime}
                        aria-label="Back to local time"
                        title="Back to local time"
                        onClick={() => clockRef.current?.keepLocalTime()}
                    >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M3 12a9 9 0 1 0 2.6-6.4L3 8.3" />
                            <path d="M3 3.5v4.8h4.8" />
                            <path d="M12 7.5V12l3 1.8" />
                        </svg>
                    </button>
                    <button
                        type="button"
                        className="icon-button"
                        id="sound-toggle"
                        aria-pressed={soundOn}
                        aria-label="Sound"
                        title="Sound"
                        onClick={handleSoundToggle}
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
                </div>
                <input
                    className="time-slider"
                    id="time-slider"
                    type="range"
                    min={0}
                    max={1439}
                    step={1}
                    value={sliderMinute}
                    aria-label="Time on the dial"
                    aria-valuetext={ariaValueText}
                    onInput={(e) => handleSliderInput(e.currentTarget.valueAsNumber)}
                    onChange={handleSliderChange}
                />
                <div className="time-scale" aria-hidden="true">
                    {SCALE_MARKS.map((mark) => (
                        <span key={mark.hour} style={{ '--at': mark.at } as CSSProperties} data-hour={mark.hour}>
                            {mark.label}
                        </span>
                    ))}
                </div>
            </div>
        </DomPortal>
    );
}
