import {
    Application,
    Camera,
    Collision,
    Entity,
    Environment,
    Joint,
    Light,
    Render,
    RigidBody,
    Script,
    useMaterial,
    useTexture
} from '@playcanvas/react';
import { Vec2, Vec3 } from 'playcanvas';
import type { Entity as PcEntity } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { useState } from 'react';

import { asset } from '../assets.ts';

const FOCUS_POINT = new Vec3(0, 3, 0);
const ZOOM_RANGE = new Vec2(2, 60);

// Keep dynamic body transforms at module scope so React re-renders when entity refs
// settle never re-apply initial positions over the physics simulation.
const FIXED_BOX_POS: [number, number, number] = [-8.9, 4.5, 0];
const FIXED_BALL_POS: [number, number, number] = [-8.9, 9, 0];
const FIXED_BALL_SCALE: [number, number, number] = [0.8, 0.8, 0.8];

const BALL_LINK_1_POS: [number, number, number] = [-4, 5, 0.75];
const BALL_LINK_2_POS: [number, number, number] = [-4, 5, 1.85];
const BALL_LINK_3_POS: [number, number, number] = [-4, 5, 2.95];
const BALL_LINK_SCALE: [number, number, number] = [0.24, 0.24, 1];

const HINGE_ARM_POS: [number, number, number] = [1.35, 5, 0];
const HINGE_ARM_SCALE: [number, number, number] = [2, 0.2, 0.2];

const SLIDER_BLOCK_POS: [number, number, number] = [2.34, 3.35, 0];
const SLIDER_BLOCK_ROT: [number, number, number] = [0, 0, -12];
const SLIDER_BLOCK_SCALE: [number, number, number] = [0.6, 0.6, 0.6];

const SIXDOF_BOX_POS: [number, number, number] = [8, 4.6, 0];
const SIXDOF_BOX_SCALE: [number, number, number] = [0.8, 0.8, 0.8];

export default function PhysicsJoints() {
    return (
        <Application physics>
            <PhysicsJointsScene />
        </Application>
    );
}

function PhysicsJointsScene() {
    const studio = useTexture(asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp'), { encoding: 'rgbe' });

    const groundMat = useMaterial({ diffuse: 'lightgray', useMetalness: true, metalness: 0 });
    const anchorMat = useMaterial({ diffuse: 'slategray', useMetalness: true, metalness: 0 });
    const fixedMat = useMaterial({ diffuse: 'tomato', useMetalness: true, metalness: 0 });
    const ballMat = useMaterial({ diffuse: 'gold', useMetalness: true, metalness: 0 });
    const hingeMat = useMaterial({ diffuse: 'mediumseagreen', useMetalness: true, metalness: 0 });
    const sliderMat = useMaterial({ diffuse: 'cornflowerblue', useMetalness: true, metalness: 0 });
    const sixdofMat = useMaterial({ diffuse: 'orchid', useMetalness: true, metalness: 0 });

    const [fixedAnchor, setFixedAnchor] = useState<PcEntity | null>(null);
    const [fixedBox, setFixedBox] = useState<PcEntity | null>(null);

    const [ballAnchor, setBallAnchor] = useState<PcEntity | null>(null);
    const [ballLink1, setBallLink1] = useState<PcEntity | null>(null);
    const [ballLink2, setBallLink2] = useState<PcEntity | null>(null);
    const [ballLink3, setBallLink3] = useState<PcEntity | null>(null);

    const [hingeAnchor, setHingeAnchor] = useState<PcEntity | null>(null);
    const [hingeArm, setHingeArm] = useState<PcEntity | null>(null);

    const [sliderRail, setSliderRail] = useState<PcEntity | null>(null);
    const [sliderBlock, setSliderBlock] = useState<PcEntity | null>(null);

    const [sixdofAnchor, setSixdofAnchor] = useState<PcEntity | null>(null);
    const [sixdofBox, setSixdofBox] = useState<PcEntity | null>(null);

    return (
        <>
            <Environment src={studio} encoding="rgbe" lighting showSkybox={false} />

            {/* Camera */}
            <Entity name="camera" position={[0, 6, 18]}>
                <Camera clearColor="#222222" />
                <Script script={CameraControls} focusPoint={FOCUS_POINT} zoomRange={ZOOM_RANGE} />
            </Entity>

            {/* Light */}
            <Entity name="light" rotation={[45, 30, 0]}>
                <Light
                    type="directional"
                    castShadows
                    shadowDistance={60}
                    shadowResolution={2048}
                    normalOffsetBias={0.07}
                />
            </Entity>

            {/* Fixed joint */}
            <Entity ref={setFixedAnchor} name="fixed-anchor" position={[-8, 4.5, 0]} scale={[0.5, 0.5, 0.5]}>
                <Render type="box" material={anchorMat} />
                <Collision type="box" halfExtents={[0.25, 0.25, 0.25]} />
                <RigidBody type="static" />
            </Entity>
            <Entity ref={setFixedBox} name="fixed-box" position={FIXED_BOX_POS}>
                <Render type="box" material={fixedMat} />
                <Collision type="box" />
                <RigidBody type="dynamic" />
            </Entity>
            <Entity name="fixed-ball" position={FIXED_BALL_POS} scale={FIXED_BALL_SCALE}>
                <Render type="sphere" material={fixedMat} />
                <Collision type="sphere" radius={0.4} />
                <RigidBody type="dynamic" mass={6} />
            </Entity>
            <Entity name="fixed-joint" position={[-8.33, 4.5, 0]}>
                {fixedBox && fixedAnchor && (
                    <Joint type="fixed" entityA={fixedBox} entityB={fixedAnchor} breakImpulse={8} />
                )}
            </Entity>

            {/* Ball joints */}
            <Entity ref={setBallAnchor} name="ball-anchor" position={[-4, 5, 0]} scale={[0.4, 0.4, 0.4]}>
                <Render type="box" material={anchorMat} />
                <Collision type="box" halfExtents={[0.2, 0.2, 0.2]} />
                <RigidBody type="static" />
            </Entity>
            <Entity ref={setBallLink1} name="ball-link-1" position={BALL_LINK_1_POS} scale={BALL_LINK_SCALE}>
                <Render type="box" material={ballMat} />
                <Collision type="box" halfExtents={[0.12, 0.12, 0.5]} />
                <RigidBody type="dynamic" />
            </Entity>
            <Entity ref={setBallLink2} name="ball-link-2" position={BALL_LINK_2_POS} scale={BALL_LINK_SCALE}>
                <Render type="box" material={ballMat} />
                <Collision type="box" halfExtents={[0.12, 0.12, 0.5]} />
                <RigidBody type="dynamic" />
            </Entity>
            <Entity ref={setBallLink3} name="ball-link-3" position={BALL_LINK_3_POS} scale={BALL_LINK_SCALE}>
                <Render type="box" material={ballMat} />
                <Collision type="box" halfExtents={[0.12, 0.12, 0.5]} />
                <RigidBody type="dynamic" />
            </Entity>
            <Entity name="ball-joint-1" position={[-4, 5, 0.2]} rotation={[0, -90, 0]}>
                {ballLink1 && ballAnchor && (
                    <Joint
                        type="ball"
                        entityA={ballLink1}
                        entityB={ballAnchor}
                        enableLimits
                        swingLimitY={35}
                        swingLimitZ={35}
                        twistLimit={10}
                    />
                )}
            </Entity>
            <Entity name="ball-joint-2" position={[-4, 5, 1.3]} rotation={[0, -90, 0]}>
                {ballLink2 && ballLink1 && (
                    <Joint
                        type="ball"
                        entityA={ballLink2}
                        entityB={ballLink1}
                        enableLimits
                        swingLimitY={35}
                        swingLimitZ={35}
                        twistLimit={10}
                    />
                )}
            </Entity>
            <Entity name="ball-joint-3" position={[-4, 5, 2.4]} rotation={[0, -90, 0]}>
                {ballLink3 && ballLink2 && (
                    <Joint
                        type="ball"
                        entityA={ballLink3}
                        entityB={ballLink2}
                        enableLimits
                        swingLimitY={35}
                        swingLimitZ={35}
                        twistLimit={10}
                    />
                )}
            </Entity>

            {/* Hinge joint */}
            <Entity ref={setHingeAnchor} name="hinge-anchor" position={[0, 5, 0]} scale={[0.5, 0.5, 0.5]}>
                <Render type="box" material={anchorMat} />
                <Collision type="box" halfExtents={[0.25, 0.25, 0.25]} />
                <RigidBody type="static" />
            </Entity>
            <Entity ref={setHingeArm} name="hinge-arm" position={HINGE_ARM_POS} scale={HINGE_ARM_SCALE}>
                <Render type="box" material={hingeMat} />
                <Collision type="box" halfExtents={[1, 0.1, 0.1]} />
                <RigidBody type="dynamic" />
            </Entity>
            <Entity name="hinge-joint" position={[0.3, 5, 0]} rotation={[0, -90, 0]}>
                {hingeArm && hingeAnchor && (
                    <Joint type="hinge" entityA={hingeArm} entityB={hingeAnchor} enableLimits limits={[-100, 100]} />
                )}
            </Entity>

            {/* Slider joint */}
            <Entity
                ref={setSliderRail}
                name="slider-rail"
                position={[4, 3, 0]}
                rotation={[0, 0, -12]}
                scale={[4.5, 0.15, 0.15]}
            >
                <Render type="box" material={anchorMat} />
                <Collision type="box" halfExtents={[2.25, 0.075, 0.075]} />
                <RigidBody type="static" />
            </Entity>
            <Entity
                ref={setSliderBlock}
                name="slider-block"
                position={SLIDER_BLOCK_POS}
                rotation={SLIDER_BLOCK_ROT}
                scale={SLIDER_BLOCK_SCALE}
            >
                <Render type="box" material={sliderMat} />
                <Collision type="box" halfExtents={[0.3, 0.3, 0.3]} />
                <RigidBody type="dynamic" />
            </Entity>
            <Entity name="slider-joint" position={[4, 3, 0]} rotation={[0, 0, -12]}>
                {sliderBlock && sliderRail && (
                    <Joint type="slider" entityA={sliderBlock} entityB={sliderRail} enableLimits limits={[-1.8, 1.8]} />
                )}
            </Entity>

            {/* 6dof joint */}
            <Entity ref={setSixdofAnchor} name="sixdof-anchor" position={[8, 5.5, 0]} scale={[0.5, 0.5, 0.5]}>
                <Render type="box" material={anchorMat} />
                <Collision type="box" halfExtents={[0.25, 0.25, 0.25]} />
                <RigidBody type="static" />
            </Entity>
            <Entity ref={setSixdofBox} name="sixdof-box" position={SIXDOF_BOX_POS} scale={SIXDOF_BOX_SCALE}>
                <Render type="box" material={sixdofMat} />
                <Collision type="box" halfExtents={[0.4, 0.4, 0.4]} />
                <RigidBody type="dynamic" />
            </Entity>
            <Entity name="sixdof-joint" position={[8, 5.2, 0]}>
                {sixdofBox && sixdofAnchor && (
                    <Joint
                        type="6dof"
                        entityA={sixdofBox}
                        entityB={sixdofAnchor}
                        linearMotionY="limited"
                        linearLimitsY={[-2.2, 2.2]}
                        linearStiffness={[0, 12, 0]}
                        linearDamping={[1, 0.3, 1]}
                    />
                )}
            </Entity>

            {/* Ground */}
            <Entity name="ground" position={[0, -0.25, 0]} scale={[30, 0.5, 10]}>
                <Render type="box" material={groundMat} />
                <Collision type="box" halfExtents={[15, 0.25, 5]} />
                <RigidBody type="static" />
            </Entity>
        </>
    );
}
