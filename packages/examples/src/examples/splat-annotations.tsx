// Ported from https://github.com/playcanvas/web-components/blob/main/examples/splat-annotations.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, GSplat, Script } from '@playcanvas/react/components';
import { useSplat } from '@playcanvas/react/hooks';
import { Color, Vec2, Vec3 } from 'playcanvas';
import { Annotation, AnnotationManager } from 'playcanvas/scripts/esm/annotations.mjs';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { CameraFrame } from 'playcanvas/scripts/esm/camera-frame.mjs';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';

// <pc-app antialias="false" depth-buffer="false" stencil-buffer="false">
const DEVICE = { antialias: false, depth: false, stencil: false };

const FOCUS = new Vec3(0, 0.575, 0);
const ZOOM_RANGE = new Vec2(1, 5);

const VIGNETTE = {
    enabled: true,
    color: new Color(0, 0, 0, 1),
    curvature: 0.5,
    intensity: 0.5,
    inner: 0.5,
    outer: 1
};

export default function SplatAnnotations() {
    return (
        <Application graphicsDeviceOptions={DEVICE} maxPixelRatio={1}>
            <Entity name="camera-root">
                <Entity name="camera" position={[-2, 1.2, -2.5]}>
                    <Camera fov={30} />
                    <Script
                        script={CameraControls}
                        enableFly={false}
                        enablePan={false}
                        focusPoint={FOCUS}
                        zoomRange={ZOOM_RANGE}
                    />
                    <Script script={CameraFrame} vignette={VIGNETTE} />
                </Entity>
                <XrScripts />
            </Entity>
            <Bicycle />
        </Application>
    );
}

function Bicycle() {
    const { asset: bicycle } = useSplat(asset('splats/bicycle.sog'));
    if (!bicycle) return null;
    return (
        <Entity name="bicycle" rotation={[0, 0, 180]}>
            {/* <GSplat> turns unified rendering off unless told otherwise; <pc-gsplat> leaves the engine's default, on. */}
            <GSplat asset={bicycle} unified />
            <Script script={AnnotationManager} />
            {/* Annotation 1: Smooth-Rolling Tires */}
            <Entity name="annotation1" position={[0, -0.6, -0.86]}>
                <Script
                    script={Annotation}
                    label="1"
                    title="Smooth-Rolling Tires"
                    text="Wide, durable tires absorb road vibrations while rolling smoothly, offering a perfect balance of comfort, grip, and efficiency."
                />
            </Entity>
            {/* Annotation 2: Front Lighting System */}
            <Entity name="annotation2" position={[0, -0.88, -0.49]}>
                <Script
                    script={Annotation}
                    label="2"
                    title="Front Lighting System"
                    text="The built-in front light improves visibility in low-light conditions, helping you see and be seen for safer rides day or night."
                />
            </Entity>
            {/* Annotation 3: Upright Handlebar Position */}
            <Entity name="annotation3" position={[0, -1.13, -0.31]}>
                <Script
                    script={Annotation}
                    label="3"
                    title="Upright Handlebar Position"
                    text="Raised handlebars promote an upright riding position, reducing strain on your back, shoulders, and wrists for longer, more enjoyable rides."
                />
            </Entity>
            {/* Annotation 4: Step-Through Frame */}
            <Entity name="annotation4" position={[0, -0.656, -0.048]}>
                <Script
                    script={Annotation}
                    label="4"
                    title="Step-Through Frame"
                    text="The low step-through frame makes getting on and off effortless—ideal for everyday riding, commuting, or riders who value comfort and accessibility."
                />
            </Entity>
            {/* Annotation 5: Chain Guard */}
            <Entity name="annotation5" position={[-0.07, -0.391, 0.181]}>
                <Script
                    script={Annotation}
                    label="5"
                    title="Chain Guard"
                    text="The enclosed chain guard protects your clothing and reduces maintenance, so you can ride without worrying about grease or snagging."
                />
            </Entity>
            {/* Annotation 6: Adjustable Seat Height */}
            <Entity name="annotation6" position={[-0.062, -0.748, 0.234]}>
                <Script
                    script={Annotation}
                    label="6"
                    title="Adjustable Seat Height"
                    text="Easily adjust the seat height to match your riding style and body position, ensuring optimal comfort and control."
                />
            </Entity>
            {/* Annotation 7: Ergonomic Saddle */}
            <Entity name="annotation7" position={[0, -1.0, 0.309]}>
                <Script
                    script={Annotation}
                    label="7"
                    title="Ergonomic Saddle"
                    text="A wide, cushioned saddle provides excellent support, making every ride comfortable—no matter how long the journey."
                />
            </Entity>
            {/* Annotation 8: Reliable Braking System */}
            <Entity name="annotation8" position={[0, -0.58, 0.416]}>
                <Script
                    script={Annotation}
                    label="8"
                    title="Reliable Braking System"
                    text="High-quality brakes deliver consistent stopping power, giving you peace of mind in traffic, on hills, or in changing weather."
                />
            </Entity>
            {/* Annotation 9: Rear Cargo Rack */}
            <Entity name="annotation9" position={[0, -0.78, 0.596]}>
                <Script
                    script={Annotation}
                    label="9"
                    title="Rear Cargo Rack"
                    text="A sturdy rear rack makes it easy to transport bags, groceries, or accessories—perfect for commuting or daily errands."
                />
            </Entity>
            {/* Annotation 10: Full Coverage Fenders */}
            <Entity name="annotation10" position={[0, -0.701, 0.816]}>
                <Script
                    script={Annotation}
                    label="10"
                    title="Full Coverage Fenders"
                    text="Full front and rear fenders protect you from splashes and debris, keeping your clothes clean in wet or unpredictable conditions."
                />
            </Entity>
        </Entity>
    );
}
