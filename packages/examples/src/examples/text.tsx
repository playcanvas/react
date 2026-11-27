// Ported from https://github.com/playcanvas/web-components/blob/main/examples/text.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Element, Script } from '@playcanvas/react/components';
import { useApp, useFont, useParent } from '@playcanvas/react/hooks';
import { Color, FOG_LINEAR, FOG_NONE, type StandardMaterial } from 'playcanvas';
import { useEffect, useLayoutEffect } from 'react';

import { asset } from '../assets.ts';
import { TextCrawl } from '../scripts/text-crawl.mjs';

// Library gap: <Element color> is typed as a string, but for a text element the string reaches the
// engine as it is and the color becomes NaN. A Color goes through. See notes/text.md.
const COLOR = new Color().fromString('#ffe81f') as unknown as string;

const TEXT = `It is a period of civil war. Rebel spaceships, striking from a hidden base, have won their first victory against the evil Galactic Empire.

During the battle, Rebel spies managed to steal secret plans to the Empire's ultimate weapon, the DEATH STAR, an armored space station with enough power to destroy an entire planet.

Pursued by the Empire's sinister agents, Princess Leia races home aboard her starship, custodian of the stolen plans that can save her people and restore freedom to the galaxy....`;

export default function Text() {
    return (
        <Application>
            <Scene />
        </Application>
    );
}

function Scene() {
    const app = useApp();
    const { asset: tradeGothic } = useFont(asset('fonts/trade-gothic-bold.json'));

    // Library gap: there is no component for the scene's own settings, so <pc-scene fog="linear"
    // fog-start="0" fog-end="8" fog-color="black"> is set on the engine scene. See notes/text.md.
    useEffect(() => {
        const { fog } = app.scene;
        fog.type = FOG_LINEAR;
        fog.color = new Color(0, 0, 0);
        fog.start = 0;
        fog.end = 8;
        return () => {
            // <Application> may already have destroyed the scene on unmount.
            if (app.scene) app.scene.fog.type = FOG_NONE;
        };
    }, [app]);

    // The original's <pc-asset>s are loaded before its scene is built. Here the scene waits for
    // the font too, and not only for that: an <Element> mounted later than its <Entity> loses the
    // entity's position. See notes/2d-screen.md.
    if (!tradeGothic) return null;

    return (
        <>
            <Entity name="camera">
                <Camera clearColor="black" fov={35} />
            </Entity>
            <Entity name="crawl-text" position={[0, -2, 0]} rotation={[-72, 0, 0]}>
                <Element
                    type="text"
                    fontAsset={tradeGothic}
                    pivot={[0.5, 0.5]}
                    color={COLOR}
                    autoWidth={false}
                    fontSize={0.2}
                    lineHeight={0.25}
                    width={2.65}
                    wrapLines
                    justify
                    alignment={[0, 1]}
                    text={TEXT}
                />
                <ElementWidth width={2.65} />
                <TextFog />
                <Script script={TextCrawl} />
            </Entity>
        </>
    );
}

/**
 * Library gap: <Element> applies `width` before `autoWidth={false}`, so the automatic width of a
 * text that isn't set yet replaces it and stays. This sets the width again on the engine
 * component. Place it right after <Element>, which applies its props on every render. See
 * notes/text.md.
 */
function ElementWidth({ width }: { width: number }) {
    const entity = useParent();
    useLayoutEffect(() => {
        if (entity.element) entity.element.width = width;
    });
    return null;
}

/**
 * <pc-element> turns fog on for the material its text is drawn with; the engine leaves it off,
 * and <Element> has no prop for it. Without this the crawl doesn't fade into the scene's fog.
 * Like the original, it reaches the engine's private text material, which every text element
 * without a material of its own shares. See notes/text.md.
 */
function TextFog() {
    const entity = useParent();
    useLayoutEffect(() => {
        const element = entity.element as unknown as { _text?: { _material?: StandardMaterial } } | undefined;
        const material = element?._text?._material;
        if (material) material.useFog = true;
    });
    return null;
}
