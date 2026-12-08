import { Application, Entity } from '@playcanvas/react';
import { Camera, Light, Script } from '@playcanvas/react/components';
import { SHADOW_VSM_16F, Vec2, Vec3 } from 'playcanvas';
import type { Asset, Entity as PcEntity } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { ShadowCatcher } from 'playcanvas/scripts/esm/shadow-catcher.mjs';
import { useState } from 'react';
import { createPortal } from 'react-dom';

import { asset } from '../assets.ts';
import { Model } from '../lib/Model.tsx';
import { Sky } from '../lib/Sky.tsx';
import { XrScripts } from '../lib/XrScripts.tsx';

const FOCUS = new Vec3(0, 0.05, 0);
const ZOOM_RANGE = new Vec2(0.25, 1);
const CATCHER_SCALE = new Vec3(0.5, 0.5, 0.5);

interface Shoe {
    entity: PcEntity;
    asset: Asset;
}

const label = (variant: string) =>
    variant
        .split('-')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');

export default function ShoeConfigurator() {
    const [shoe, setShoe] = useState<Shoe | null>(null);

    return (
        <Application>
            <Sky
                src={asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp')}
                encoding="rgbe"
                enabled={false}
                lighting
            />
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
            <Model
                name="shoe"
                src={asset('models/shoe.glb')}
                onReady={(entity, model) => setShoe({ entity, asset: model })}
            />
            <Entity name="shadow-catcher">
                <Script script={ShadowCatcher} scale={CATCHER_SCALE} />
            </Entity>
            {shoe && <Variants shoe={shoe} />}
        </Application>
    );
}

/** One button per material variant in the GLB, drawn over the scene. */
function Variants({ shoe }: { shoe: Shoe }) {
    const resource = shoe.asset.resource as {
        getMaterialVariants(): string[];
        applyMaterialVariant(entity: PcEntity, name: string): void;
    };
    return createPortal(
        <div className="example-button-container top-right">
            {resource.getMaterialVariants().map((variant) => (
                <button
                    key={variant}
                    className="example-button"
                    onClick={() => resource.applyMaterialVariant(shoe.entity, variant)}
                >
                    {label(variant)}
                </button>
            ))}
        </div>,
        document.body
    );
}
