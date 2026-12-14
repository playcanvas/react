import { Application, Camera, Element, Entity, Fog, Script, useApp, useFont } from '@playcanvas/react';
import type { StandardMaterial } from 'playcanvas';
import { useEffect } from 'react';

import { asset } from '../assets.ts';
import { TextCrawl } from '../scripts/text-crawl.mjs';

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
    const tradeGothic = useFont(asset('fonts/trade-gothic-bold.json'));

    // <pc-element> turns fog on for the material its text is drawn with; the engine leaves it off
    // and <Element> has no prop for it. Without this the crawl doesn't fade into the fog. This is
    // the engine's shared material for world-space text in an MSDF font, the one the original
    // reaches through its element.
    useEffect(() => {
        const material: StandardMaterial = app.systems.element!.getTextElementMaterial(false, true, false);
        material.useFog = true;
    }, [app]);

    return (
        <>
            <Fog type="linear" color="black" start={0} end={8} />
            <Entity name="camera">
                <Camera clearColor="black" fov={35} />
            </Entity>
            <Entity name="crawl-text" position={[0, -2, 0]} rotation={[-72, 0, 0]}>
                <Element
                    type="text"
                    fontAsset={tradeGothic}
                    pivot={[0.5, 0.5]}
                    color="#ffe81f"
                    autoWidth={false}
                    fontSize={0.2}
                    lineHeight={0.25}
                    width={2.65}
                    wrapLines
                    justify
                    alignment={[0, 1]}
                    text={TEXT}
                />
                <Script script={TextCrawl} />
            </Entity>
        </>
    );
}
