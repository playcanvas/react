// Ported from https://github.com/playcanvas/web-components/blob/main/examples/splat-streaming.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, GSplat, Script } from '@playcanvas/react/components';
import { useApp, useSplat } from '@playcanvas/react/hooks';
import { Vec3 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { XrScripts } from '../lib/XrScripts.tsx';
import './splat-streaming.css';

// <pc-app antialias="false" depth-buffer="false" stencil-buffer="false">
const DEVICE = { antialias: false, depth: false, stencil: false };

// A level-of-detail SOG scene streamed from SuperSplat: 'URBEX: Sanatorium Inside' by
// Christoph Schindelar (https://superspl.at/scene/8429e5e2). Only lod-meta.json is downloaded up
// front - the splat data itself streams in on demand, at a level of detail driven by the camera.
const SANATORIUM = 'https://d28zzqy0iyovbz.cloudfront.net/8429e5e2/v1/lod-meta.json';

const FOCUS = new Vec3(1.662, -0.056, -5.818);

export default function SplatStreaming() {
    return (
        <Application graphicsDeviceOptions={DEVICE} maxPixelRatio={1}>
            <Entity name="camera-root">
                <Entity name="camera" position={[2.011, -0.127, -6.347]}>
                    <Camera clearColor="black" fov={80} />
                    <Script script={CameraControls} focusPoint={FOCUS} moveSpeed={2} moveFastSpeed={4} />
                </Entity>
                <XrScripts />
            </Entity>
            <Sanatorium />
        </Application>
    );
}

function Sanatorium() {
    const app = useApp();
    const { asset: sanatorium } = useSplat(SANATORIUM);
    const [revealed, setRevealed] = useState(false);

    // Reveal the way the SuperSplat Viewer does: hold a cover until the pinned (coarsest)
    // LOD of the whole scene has streamed in, then lift the pin so higher LODs refine the
    // view by camera distance. The gsplat system fires 'frame:ready' every frame with the
    // streaming state: ready with nothing loading means the reveal can happen.
    useEffect(() => {
        if (!sanatorium) return;
        const gsplat = app.systems.gsplat!;
        const onFrameReady = (_camera: unknown, _layer: unknown, ready: boolean, loading: number) => {
            if (ready && loading === 0) {
                gsplat.off('frame:ready', onFrameReady);
                setRevealed(true);
            }
        };
        gsplat.on('frame:ready', onFrameReady);
        return () => {
            gsplat.off('frame:ready', onFrameReady);
        };
    }, [app, sanatorium]);

    return (
        <>
            {/* Sanatorium: lodRangeMin pins streaming to the coarsest of the scene's 6 LOD levels,
                so the whole scene arrives quickly for the initial reveal. The effect above lifts
                the pin once loading settles. */}
            {sanatorium && (
                <Entity name="sanatorium" rotation={[0, 0, 180]}>
                    {/* <GSplat> turns unified rendering off unless told otherwise; <pc-gsplat> leaves the engine's default, on. */}
                    <GSplat asset={sanatorium} lodRangeMin={revealed ? undefined : 5} unified />
                </Entity>
            )}
            {createPortal(
                <div id="loading" className={revealed ? 'hidden' : undefined}>
                    <span>Streaming scene&hellip;</span>
                </div>,
                document.body
            )}
        </>
    );
}
