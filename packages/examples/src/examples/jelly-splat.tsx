// Ported from https://github.com/playcanvas/web-components/blob/main/examples/jelly-splat.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, GSplat, Script } from '@playcanvas/react/components';
import { useSplat } from '@playcanvas/react/hooks';
import { DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU, Vec2, Vec3 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { asset } from '../assets.ts';
import { JellySplat } from '../scripts/jelly-splat.mjs';
import './jelly-splat.css';

// <pc-app antialias="false" depth-buffer="false" stencil-buffer="false">
const DEVICE = { antialias: false, depth: false, stencil: false };

// The original sets no backend, and <pc-app> then asks for WebGPU first and WebGL 2 second.
// <Application> asks for WebGL 2 only unless told otherwise, and the two draw this splat differently.
const BACKENDS: (typeof DEVICETYPE_WEBGPU | typeof DEVICETYPE_WEBGL2)[] = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2];

const FOCUS = new Vec3(-0.2, 1, -0.13);
const PITCH_RANGE = new Vec2(-80, 10);
const ZOOM_RANGE = new Vec2(1, 10);

// The jelly script moves its entity, and <Entity> sets its transform again whenever it is given a
// new array. These are constants so a render (the slider moving) leaves the entity where the
// script put it.
const POSITION: [number, number, number] = [0, 0.77, 0];
const ROTATION: [number, number, number] = [0, 0, 180];
const SCALE: [number, number, number] = [0.075, 0.075, 0.075];

export default function JellySplatExample() {
    return (
        <Application deviceTypes={BACKENDS} graphicsDeviceOptions={DEVICE} maxPixelRatio={1}>
            <Entity name="camera" position={[1.8, 1.5, 3.77]}>
                <Camera clearColor="black" />
                <Script
                    script={CameraControls}
                    enableFly={false}
                    enablePan={false}
                    focusPoint={FOCUS}
                    pitchRange={PITCH_RANGE}
                    zoomRange={ZOOM_RANGE}
                />
            </Entity>
            <Dinosaur />
        </Application>
    );
}

function Dinosaur() {
    // 'Tyrannosaurus Rex' by Alfred Duemlein (https://superspl.at/scene/d281a49d), CC BY 4.0 -
    // a toy on a round base
    const { asset: dinosaur } = useSplat(asset('splats/tyrannosaurus-rex.sog'));
    const [floppiness, setFloppiness] = useState(0.37);
    const jelly = useRef<JellySplat>(null);

    return (
        <>
            {/* Dinosaur. The capture is in arbitrary units, so it is scaled to stand 2 m tall,
                a size the jelly's stiffness and gravity suit. The script glues its base to
                the floor at y = 0, placing it there, and holds the bottom 4% of it still:
                the disc, up to its top, with the feet free above it. */}
            {dinosaur && (
                <Entity name="dinosaur" position={POSITION} rotation={ROTATION} scale={SCALE}>
                    {/* <GSplat> turns unified rendering off unless told otherwise; <pc-gsplat> leaves the engine's default, on. */}
                    <GSplat asset={dinosaur} unified />
                    <Script ref={jelly} script={JellySplat} anchorBand={0.04} floppiness={floppiness} />
                </Entity>
            )}
            {createPortal(
                <>
                    <div className="jelly-panel example-panel">
                        <span className="panel-caption">Drag the dinosaur to pull it</span>
                        <label htmlFor="floppiness">Floppiness</label>
                        {/* The slider drives the script's floppiness attribute, from firm (0) to very floppy (1) */}
                        <input
                            id="floppiness"
                            type="range"
                            min="0"
                            max="1"
                            step="0.01"
                            value={floppiness}
                            onChange={(event) => setFloppiness(Number(event.target.value))}
                        />
                    </div>
                    <div className="example-button-container top-right">
                        <button className="example-button" id="reset" onClick={() => jelly.current?.reset()}>
                            Reset
                        </button>
                    </div>
                </>,
                document.body
            )}
        </>
    );
}
