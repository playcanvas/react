'use client';

import { Camera, Entity, Script, useApp, useInvalidate } from '@playcanvas/react/core';
import type { Entity as PcEntity } from 'playcanvas';
import { Vec3 } from 'playcanvas';
// @ts-expect-error there is no type definition for the camera-controls script
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { useEffect, useRef, useState } from 'react';

import { useRenderOnCameraChange } from './hooks/use-render-on-camera-change.tsx';
import { useTimeline, useAssetViewer } from './splat-viewer-context.tsx';
import type { AnimationTrack } from './utils/animation.ts';
import { AnimCamera, createRotationTrack } from './utils/animation.ts'; // assumed
import type { PostEffectsSettings } from './utils/effects.tsx';
import { StaticPostEffects } from './utils/effects.tsx';
import type { PoseType } from './utils/pose.ts';
import { computeStartingPose, Pose } from './utils/pose.ts';
import { paris, neutral, noir } from './utils/style.ts';

const variants = new Map<string, PostEffectsSettings>([
    ['paris', paris],
    ['neutral', neutral],
    ['noir', noir]
]);

const length = (a: [number, number, number], b: [number, number, number]) =>
    Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2) + Math.pow(a[2] - b[2], 2));

type CameraControlsProps = {
    /* The focus point of the camera */
    focus?: [number, number, number];
    enablePan: boolean;
    enableFly: boolean;
    enableOrbit: boolean;
    enabled?: boolean;
    distance?: number;
    animate?: boolean;
};

type CameraControlsScript = {
    focus: (point: Vec3, smooth?: boolean) => void;
};

function CameraController({ focus = [0, 0, 0], distance = 0, animate = false, ...props }: CameraControlsProps) {
    const controlsRef = useRef<CameraControlsScript | null>(null);
    const invalidate = useInvalidate();

    useEffect(() => {
        if (controlsRef.current) {
            controlsRef.current.focus(new Vec3().fromArray(focus), false);
            invalidate();
        }
    }, [focus, distance, animate, invalidate]);

    return <Script ref={controlsRef} script={CameraControls} rotateSpeed={0.5} rotateDamping={0.985} {...props} />;
}

export function SmartCamera({
    fov = 30,
    animationTrack,
    variant = 'neutral'
}: {
    fov?: number;
    animationTrack?: AnimationTrack;
    variant?: 'paris' | 'neutral' | 'noir' | 'none' | PostEffectsSettings;
}) {
    const entityRef = useRef<PcEntity>(null);
    const { subscribe, isPlaying } = useTimeline();
    const { mode, subscribeCameraReset } = useAssetViewer();
    const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [shouldUseRenderOnCameraChange, setShouldUseRenderOnCameraChange] = useState(false);
    const app = useApp();
    const invalidate = useInvalidate();
    const initialPoseRef = useRef<PoseType | null>(null);

    useEffect(() => {
        timeoutRef.current = setTimeout(() => {
            setShouldUseRenderOnCameraChange(true);
            invalidate();
        }, 200);
        return () => clearTimeout(timeoutRef.current!);
    }, [invalidate]);

    // eslint-disable-next-line react-hooks/refs -- the camera hook consumes the existing imperative entity ref
    useRenderOnCameraChange(shouldUseRenderOnCameraChange ? entityRef.current : null);

    const [pose, setPose] = useState<PoseType>({
        position: [2, 1, 2],
        target: [0, 0, 0]
    });

    const [animation, setAnimation] = useState<AnimCamera | null>(
        animationTrack ? AnimCamera.fromTrack(animationTrack) : null
    );

    useEffect(() => {
        const initialPose = computeStartingPose(app, fov);
        initialPoseRef.current = initialPose;

        // eslint-disable-next-line react-hooks/set-state-in-effect -- the engine-derived pose initializes camera state
        setPose(initialPose);
        setAnimation((prev) => {
            if (prev) return prev;
            const actualPose = new Pose().fromLookAt(
                new Vec3().fromArray(initialPose.position),
                new Vec3().fromArray(initialPose.target)
            );
            return createRotationTrack(actualPose);
        });
    }, [app, fov]);

    // Expose reset functionality through callback
    useEffect(() => {
        if (!subscribeCameraReset) return;

        const unsubscribe = subscribeCameraReset(() => {
            if (!initialPoseRef.current || !entityRef.current) return;

            setPose(computeStartingPose(app, fov));

            // Force a render
            invalidate();
        });

        return unsubscribe;
    }, [subscribeCameraReset, app, fov, invalidate]);

    // Listen to timeline changes
    useEffect(() => {
        if (!animation || !isPlaying) return;

        const pose = new Pose();
        // const rot = new Quat();
        const unsub = subscribe((t) => {
            // eslint-disable-next-line react-compiler/react-compiler -- AnimCamera is an imperative engine animation controller
            animation.cursor.value = t * animation.frameRate;
            animation.update();
            animation.getPose(pose);

            //   if (mode === "animation") {
            entityRef.current?.setPosition(animation.position);
            entityRef.current?.setRotation(pose.rotation);
            invalidate();

            //   } else if (mode === "transition") {
            // // blend from previous to this
            // const { pos: fromPos, rot: fromRot } = transitionStartRef.current!;
            // const currentPos = new Vec3().lerp(fromPos, pose, 0.1);
            // const currentRot = new Quat().slerp(fromRot, rot, 0.1);

            // entityRef.current?.setPosition(currentPos);
            // entityRef.current?.setRotation(currentRot);

            // if (
            //   currentPos.distance(pose) < 0.01 &&
            //   Quat.dot(currentRot, rot) > 0.999
            // ) {
            //   setMode("animation");
            // }
            //   }
        });

        return unsub;
    }, [mode, animation, isPlaying, subscribe, invalidate]);

    // When timeline starts playing, begin transition
    //   useEffect(() => {
    //     if (isPlaying && mode === "interactive" && animation) {
    //       transitionStartRef.current = {
    //         pos: entityRef.current?.getPosition().clone(),
    //         rot: entityRef.current?.getRotation().clone(),
    //       };
    //       setMode("transition");
    //     }
    //   }, [isPlaying]);

    //   if (!animationTrack || mode === "interactive") {
    //     return (
    //       <Entity name="camera" ref={entityRef} position={pose.position}>
    //         <Camera fov={fov} clearColor="#f3e8ff" />
    //         <CameraController
    //           focus={pose.target}
    //           enablePan={type === "fly"}
    //           enableFly={type === "fly"}
    //           enableOrbit={type === "orbit"}
    //         />
    //         <StaticPostEffects />
    //       </Entity>
    //     );
    //   }

    // If the variant is a string, use the default variant, otherwise use the variant object passed in
    const style = typeof variant === 'string' ? (variants.get(variant) ?? neutral) : variant;

    const distance = length(pose.position, pose.target) * 0.5;

    return (
        <Entity name="camera" ref={entityRef} position={pose.position}>
            <Camera fov={fov} clearColor="#f3e8ff" />
            <CameraController
                focus={pose.target}
                distance={distance}
                enablePan={mode === 'fly'}
                enableFly={true}
                enableOrbit={mode === 'orbit'}
                enabled={!isPlaying}
            />
            {variant !== 'none' && <StaticPostEffects {...style} />}
        </Entity>
    );
}
