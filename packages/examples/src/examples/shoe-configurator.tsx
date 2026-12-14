import {
    Application,
    Camera,
    DomPortal,
    Entity,
    Environment,
    Light,
    Model,
    Script,
    useAssets
} from '@playcanvas/react';
import { DEVICETYPE_WEBGL2, SHADOW_VSM_16F, Vec2, Vec3 } from 'playcanvas';
import type { ContainerResource } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { ShadowCatcher } from 'playcanvas/scripts/esm/shadow-catcher.mjs';
import { useState } from 'react';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';

const FOCUS = new Vec3(0, 0.05, 0);
const ZOOM_RANGE = new Vec2(0.25, 1);
const CATCHER_SCALE = new Vec3(0.5, 0.5, 0.5);

const SCENE_ASSETS = [
    {
        src: asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp'),
        type: 'texture',
        options: { encoding: 'rgbe' as const }
    },
    { src: asset('models/shoe.glb'), type: 'container' }
] as const;

const label = (variant: string) =>
    variant
        .split('-')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');

const DEVICES = [DEVICETYPE_WEBGL2];

export default function ShoeConfigurator() {
    return (
        <Application deviceTypes={DEVICES}>
            <Scene />
        </Application>
    );
}

function Scene() {
    const [sky, shoe] = useAssets(SCENE_ASSETS);
    const [variant, setVariant] = useState<string | null>(null);
    const variants = (shoe.resource as ContainerResource).getMaterialVariants();

    return (
        <>
            <Environment src={sky} encoding="rgbe" lighting showSkybox={false} />
            <Entity name="camera-root">
                <Entity name="camera" position={[0.2, 0.15, 0.3]}>
                    <Camera />
                    <Script
                        script={CameraControls}
                        enableFly={false}
                        enablePan={false}
                        focusPoint={FOCUS}
                        zoomRange={ZOOM_RANGE}
                    />
                </Entity>
                <XrScripts />
            </Entity>
            <Entity name="light">
                <Light
                    type="directional"
                    castShadows
                    shadowDistance={1}
                    shadowIntensity={0.6}
                    shadowResolution={1024}
                    shadowType={SHADOW_VSM_16F}
                />
            </Entity>
            <Model name="shoe" asset={shoe} variant={variant} />
            <Entity name="shadow-catcher">
                <Script script={ShadowCatcher} scale={CATCHER_SCALE} />
            </Entity>
            <DomPortal target={document.body}>
                <div className="example-button-container top-right">
                    {variants.map((name) => (
                        <button key={name} className="example-button" onClick={() => setVariant(name)}>
                            {label(name)}
                        </button>
                    ))}
                </div>
            </DomPortal>
        </>
    );
}
