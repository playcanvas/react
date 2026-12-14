import {
    Application,
    Camera,
    Collision,
    DomPortal,
    Entity,
    Fog,
    Light,
    Model,
    Node,
    RigidBody,
    Scene,
    Script,
    useApp,
    useAssets,
    usePhysics
} from '@playcanvas/react';
import { SHADOW_PCF5_32F, TONEMAP_NEUTRAL, Vec3 } from 'playcanvas';
import type { AppBase, Entity as PcEntity, StandardMaterial } from 'playcanvas';
import { ProceduralSky } from 'playcanvas/scripts/esm/sky/procedural-sky.mjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { flushSync } from 'react-dom';

import { asset } from '../assets.ts';
import { ChaseCamera } from '../scripts/chase-camera.mjs';
import { Vehicle, VehicleInput, VehicleWheel } from '../scripts/vehicle.mjs';

import './vehicle-physics.css';

const DECODERS = {
    draco: {
        jsUrl: asset('modules/draco/draco.wasm.js'),
        wasmUrl: asset('modules/draco/draco.wasm.wasm')
    },
    basis: {
        glueUrl: asset('modules/basis/basis.wasm.js'),
        wasmUrl: asset('modules/basis/basis.wasm.wasm'),
        fallbackUrl: asset('modules/basis/basis.js')
    }
};

const MODELS = [
    { src: asset('models/offroad-truck.glb'), type: 'container' },
    { src: asset('models/rocky-desert.glb'), type: 'container' }
] as const;

const GEARS = [3.6, 2.2, 1.5, 1.1];
const LINKAGE_AXIS = new Vec3(1, 0, 0);

type InputField = 'steer' | 'throttle' | 'handbrake';

export default function VehiclePhysics() {
    return (
        <Application physics decoders={DECODERS}>
            <World />
        </Application>
    );
}

function World() {
    const app = useApp();
    const isPhysicsLoaded = usePhysics();
    const [truckAsset, terrainAsset] = useAssets(MODELS);

    // `sun-light="entity:sun"` and `target="entity:vehicle"`: a script that is handed an entity
    // waits for it.
    const [sun, setSun] = useState<PcEntity | null>(null);
    const [vehicle, setVehicle] = useState<PcEntity | null>(null);

    const onTerrain = useCallback(
        (model: PcEntity) => {
            const terrainNode = model.findByName('terrain') as PcEntity | null;
            if (!terrainNode?.render) return;
            // A landscape is seen at a grazing angle, the one case mipmapping handles worst, and
            // nothing in the glTF says how its textures should be filtered.
            const anisotropy = Math.min(8, app.graphicsDevice.maxAnisotropy);
            for (const instance of terrainNode.render.meshInstances) {
                const material = instance.material as StandardMaterial;
                for (const slot of ['diffuseMap', 'normalMap', 'glossMap', 'aoMap'] as const) {
                    const texture = material[slot];
                    if (texture) {
                        texture.anisotropy = anisotropy;
                    }
                }
                material.update();
            }
        },
        [app]
    );

    return (
        <>
            {/* The procedural sky below draws the sky, lights the scene from it and aims the sun, so one
                elevation sets the time of day. Its radiance is real HDR, which clips without pulling
                exposure back. */}
            <Scene exposure={0.38} />
            <Fog type="exp2" color="#d1dbe3" density={0.0035} />
            {/* The chase script places the camera, so this position only frames the first shot. */}
            <Entity name="camera" position={[0, 5, 12]}>
                {/* renderSceneColorMap is not in the original. The truck's glass refracts, which
                    needs the scene color map, and neither page asks for one. The original's
                    engine build says nothing; the debug build this runs on logs an error for it
                    on every load. */}
                <Camera clearColor="#d1dbe3" toneMapping={TONEMAP_NEUTRAL} farClip={600} fov={60} renderSceneColorMap />
                {/* Slow to come round on purpose: the lag swings the truck side-on in a turn. */}
                {vehicle && (
                    <Script
                        script={ChaseCamera}
                        target={vehicle}
                        distance={8.5}
                        height={2.9}
                        aim={1.5}
                        turnRate={2.2}
                        rate={9}
                        pullback={3.5}
                        pullbackAt={70}
                        clearance={1.4}
                    />
                )}
            </Entity>
            {/* The sky aims and tints this light, so what is authored here is the daytime peak and
                the shadow quality. cascadeDistribution biases texels towards the nearest cascade,
                where the truck is, and cascadeBlend hides the seam where each cascade's softness
                changes. The bias pair is tied to shadowDistance. */}
            <Entity name="sun" ref={setSun}>
                <Light
                    type="directional"
                    intensity={6}
                    castShadows
                    shadowType={SHADOW_PCF5_32F}
                    numCascades={4}
                    cascadeDistribution={0.7}
                    cascadeBlend={0.12}
                    shadowDistance={320}
                    shadowResolution={2048}
                    shadowBias={0.05}
                    normalOffsetBias={0.12}
                />
            </Entity>
            {/* Mid morning, sun in the south east. Turbidity and rayleigh are the haze and the
                blueness: a dry sky is clearer and bluer than a humid one. */}
            <Entity name="sky">
                {sun && (
                    <Script
                        script={ProceduralSky}
                        sunLight={sun}
                        elevation={34}
                        azimuth={135}
                        turbidity={3}
                        rayleigh={2.2}
                        mieCoefficient={0.005}
                        mieDirectionalG={0.8}
                        luminance={1}
                    />
                )}
            </Entity>
            {/* The chassis is an ordinary dynamic body; the wheels carry no collision of their own
                because the script casts a ray for each one. It measures the wheel mounts in this
                entity's frame, so the entity must be unscaled.

                The spawn is a measured shelf - 1.4% grade, nothing over 5% within 12 m - with
                500 m of gentle ground ahead of it. */}
            <Entity name="vehicle" ref={setVehicle} position={[240, 1.6, -240]} rotation={[0, 180, 0]}>
                {/* Center of mass is the origin of a body's shape, so a single box would put the
                    mass 1.45 m up on a 2.1 m track and the truck would go over at the sight of a
                    slope. The compound keeps the mass at the origin with the box up at the
                    bodywork. */}
                {isPhysicsLoaded && (
                    <>
                        <Entity name="hull-collider" position={[0, 0.55, 0]}>
                            <Collision type="box" halfExtents={[0.95, 0.7, 2.45]} />
                        </Entity>
                        <Collision type="compound" />
                        <RigidBody type="dynamic" mass={2200} friction={0.4} />
                    </>
                )}
                {/* Top speed is not set anywhere: it is maxRpm in the tallest gear. */}
                <Script
                    script={Vehicle}
                    maxTorque={520}
                    idleRpm={800}
                    peakTorqueRpm={1700}
                    maxRpm={4200}
                    finalDrive={7}
                    reverseGear={3.2}
                    shiftUpRpm={3900}
                    shiftDownRpm={1900}
                    shiftTime={0.22}
                    maxSteerAngle={30}
                    highSpeedLock={0.4}
                    highSpeedLockAt={80}
                    maxBrakeForce={6500}
                    handbrakeForce={14000}
                    gears={GEARS}
                />
                <Script script={VehicleInput} />
                {/* Each wheel is a node of the model, so the script reads the hub off the node the
                    artist placed and no geometry is authored here. linkage swings the suspension
                    arm and coilover with the wheel's travel. */}
                <Model asset={truckAsset} position={[0, 0.55, 0]}>
                    <Node name="wheel_front_left">
                        <Script
                            script={VehicleWheel}
                            radius={0.572}
                            grip={2.7}
                            rollInfluence={0.08}
                            trackOffset={0.18}
                            suspensionRestLength={0.45}
                            maxSuspensionTravel={0.35}
                            steerFactor={1}
                            driveFactor={1}
                            brakeFactor={1}
                            linkageAxis={LINKAGE_AXIS}
                            linkage="arm_front_left spring_front_left"
                        />
                    </Node>
                    <Node name="wheel_front_right">
                        <Script
                            script={VehicleWheel}
                            radius={0.572}
                            grip={2.7}
                            rollInfluence={0.08}
                            trackOffset={0.18}
                            suspensionRestLength={0.45}
                            maxSuspensionTravel={0.35}
                            steerFactor={1}
                            driveFactor={1}
                            brakeFactor={1}
                            linkageAxis={LINKAGE_AXIS}
                            linkage="arm_front_right spring_front_right"
                        />
                    </Node>
                    <Node name="wheel_rear_left">
                        <Script
                            script={VehicleWheel}
                            radius={0.63}
                            grip={2.7}
                            rollInfluence={0.08}
                            trackOffset={0.18}
                            suspensionRestLength={0.45}
                            maxSuspensionTravel={0.35}
                            driveFactor={1}
                            brakeFactor={0.7}
                            handbrakeFactor={1}
                            linkageAxis={LINKAGE_AXIS}
                            linkage="arm_rear_left spring_rear_left"
                        />
                    </Node>
                    <Node name="wheel_rear_right">
                        <Script
                            script={VehicleWheel}
                            radius={0.63}
                            grip={2.7}
                            rollInfluence={0.08}
                            trackOffset={0.18}
                            suspensionRestLength={0.45}
                            maxSuspensionTravel={0.35}
                            driveFactor={1}
                            brakeFactor={0.7}
                            handbrakeFactor={1}
                            linkageAxis={LINKAGE_AXIS}
                            linkage="arm_rear_right spring_rear_right"
                        />
                    </Node>
                </Model>
            </Entity>
            {/* A triangle mesh is tested one triangle at a time, so it can be this large without
                costing accuracy - Bullet's convex ray cast loses precision with the size of the
                shape tested, and over a kilometer-wide box the wheels shiver. The collider goes on
                the bound node because a mesh needs a render component, which the <Model>'s own
                entity does not carry. */}
            <Model asset={terrainAsset} onReady={onTerrain}>
                <Node name="terrain">
                    {isPhysicsLoaded && (
                        <>
                            <Collision type="mesh" />
                            <RigidBody friction={1} />
                        </>
                    )}
                </Node>
            </Model>
            {/* Collision-only walls around the terrain: no render component, so there is nothing
                to draw. The terrain is 600 m square about the origin, and each wall is over-long
                by its own thickness so the corners close.

                They reach far higher than anything could drive, which is deliberate: the chase
                camera keeps itself above the ground by casting down from overhead, and a wall
                whose top it can start above is a wall it will stand on. Kept above that start
                height, the cast begins inside the wall, passes through, and finds the ground. */}
            <Entity name="walls">
                {isPhysicsLoaded && (
                    <>
                        <Entity name="wall-west" position={[-300, 190, 0]}>
                            <Collision type="box" halfExtents={[2, 210, 302]} />
                            <RigidBody />
                        </Entity>
                        <Entity name="wall-east" position={[300, 190, 0]}>
                            <Collision type="box" halfExtents={[2, 210, 302]} />
                            <RigidBody />
                        </Entity>
                        <Entity name="wall-north" position={[0, 190, -300]}>
                            <Collision type="box" halfExtents={[302, 210, 2]} />
                            <RigidBody />
                        </Entity>
                        <Entity name="wall-south" position={[0, 190, 300]}>
                            <Collision type="box" halfExtents={[302, 210, 2]} />
                            <RigidBody />
                        </Entity>
                    </>
                )}
            </Entity>
            <DomPortal target={document.body}>
                <>
                    <Cluster app={app} vehicle={vehicle} />
                    <Touch vehicle={vehicle} />
                    <div className="example-button-container top-right">
                        <button className="example-button" onClick={() => app.fire('vehicle:reset')}>
                            Reset
                        </button>
                    </div>
                </>
            </DomPortal>
        </>
    );
}

/** What the instrument cluster shows. */
interface Dials {
    speed: number;
    rpm: number;
    /** The box that is lit: reverse takes the first, which leaves each forward gear on its own number. */
    engaged: number;
    shifting: boolean;
    /** How far along the bar the revs are, from 0 at idle to 1 at the limiter. */
    revved: number;
    redline: boolean;
}

function Cluster({ app, vehicle }: { app: AppBase; vehicle: PcEntity | null }) {
    // One box per ratio the script holds, reverse first, so a fifth ratio in the scene becomes a
    // fifth box on its own
    const [boxes, setBoxes] = useState<(string | number)[]>([]);
    const [dials, setDials] = useState<Dials | null>(null);
    const latest = useRef<{ boxes: (string | number)[]; dials: Dials | null }>({ boxes: [], dials: null });

    useEffect(() => {
        const onUpdate = () => {
            const script = vehicle?.script?.get(Vehicle);
            if (!script) {
                return;
            }
            const prevBoxes = latest.current.boxes;
            const prevDials = latest.current.dials;
            const labels =
                prevBoxes.length === 0 ? ['R', ...script.gears.map((_ratio, index) => index + 1)] : prevBoxes;
            const next: Dials = {
                speed: Math.abs(Math.round(script.speed)),
                rpm: Math.round(script.rpm),
                engaged: script.gear < 0 ? 0 : script.gear,
                shifting: script.shifting,
                // The bar spans idle to the limiter, and where those sit is the script's to say
                revved: (script.rpm - script.idleRpm) / (script.maxRpm - script.idleRpm),
                redline: script.rpm >= script.shiftUpRpm
            };
            // The original writes the readout in the frame; a state update by itself would show it
            // a frame late. The same readings as the last frame render nothing.
            if (
                labels === prevBoxes &&
                prevDials &&
                (Object.keys(next) as (keyof Dials)[]).every((key) => prevDials[key] === next[key])
            ) {
                return;
            }
            latest.current = { boxes: labels, dials: next };
            flushSync(() => {
                setBoxes(labels);
                setDials(next);
            });
        };
        app.on('update', onUpdate);
        return () => {
            app.off('update', onUpdate);
        };
    }, [app, vehicle]);

    return (
        <div className="cluster">
            <div className="revs">
                <span
                    id="revs"
                    className={dials?.redline ? 'redline' : undefined}
                    style={dials ? { width: `${Math.min(Math.max(dials.revved, 0), 1) * 100}%` } : undefined}
                />
            </div>
            <div className="dials">
                <span className="speed">
                    <span id="speed">{dials ? dials.speed : 0}</span>
                    <span className="minor">km/h</span>
                </span>
                <span className="minor">
                    <span id="rpm">{dials ? dials.rpm : 800}</span> rpm
                </span>
                <div className={dials?.shifting ? 'gearbox shifting' : 'gearbox'} id="gearbox">
                    {boxes.map((label, index) => (
                        <span key={label} className={index === dials?.engaged ? 'engaged' : undefined}>
                            {label}
                        </span>
                    ))}
                </div>
            </div>
            <span className="keys">WASD or arrows to drive &middot; space to handbrake &middot; R to reset</span>
        </div>
    );
}

/**
 * Touch controls. Each button holds one input down for as long as a finger is on it, by setting
 * the field the vehicle's input script reads - the keys and the pads are merged there, so neither
 * has to know about the other.
 */
function Touch({ vehicle }: { vehicle: PcEntity | null }) {
    return (
        // Holding a button down is how you drive, and a long press is also how a browser is asked
        // for a context menu - so it opens one over the controls mid-corner. Suppressed on the
        // pads alone, which do not exist outside a touch device, so a right click anywhere else
        // on the page still behaves.
        <div className="touch" onContextMenu={(event) => event.preventDefault()}>
            <div className="pad">
                <Pad vehicle={vehicle} field="steer" value={-1} label="Steer left">
                    <path d="M17 5 7 12l10 7z" />
                </Pad>
                <Pad vehicle={vehicle} field="steer" value={1} label="Steer right">
                    <path d="M7 5l10 7-10 7z" />
                </Pad>
            </div>
            <div className="pad">
                <Pad vehicle={vehicle} field="handbrake" value={1} label="Handbrake">
                    <path d="M7 6h3v4.5h4V6h3v12h-3v-4.5h-4V18H7z" />
                </Pad>
                <Pad vehicle={vehicle} field="throttle" value={-1} label="Brake and reverse">
                    <path d="M12 17 5 7h14z" />
                </Pad>
                <Pad vehicle={vehicle} field="throttle" value={1} label="Accelerate">
                    <path d="M12 7l7 10H5z" />
                </Pad>
            </div>
        </div>
    );
}

function Pad({
    vehicle,
    field,
    value,
    label,
    children
}: {
    vehicle: PcEntity | null;
    field: InputField;
    value: number;
    label: string;
    children: ReactNode;
}) {
    // Pointer events rather than touch ones, so a pen or a mouse on a touchscreen works the same.
    // Sliding off a button releases it: without that, the release lands on whatever is under the
    // finger instead and the input would stay on. A press and a slide can both report the
    // release, so the lit state doubles as the state and a repeat is ignored.
    const [on, setOn] = useState(false);
    const set = (next: boolean) => (event: ReactPointerEvent) => {
        event.preventDefault();
        if (on === next) {
            return;
        }
        setOn(next);
        const input = vehicle?.script?.get(VehicleInput);
        if (input) {
            input[field] = next ? value : 0;
        }
    };
    return (
        <button
            {...{ [`data-${field}`]: value }}
            aria-label={label}
            className={on ? 'on' : undefined}
            onPointerDown={set(true)}
            onPointerUp={set(false)}
            onPointerCancel={set(false)}
            onPointerLeave={set(false)}
        >
            <svg viewBox="0 0 24 24" aria-hidden="true">
                {children}
            </svg>
        </button>
    );
}
