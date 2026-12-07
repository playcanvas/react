// Ported from https://github.com/playcanvas/web-components/blob/main/examples/2d-screen.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Element, Screen } from '@playcanvas/react/components';
import { useFont, useParent } from '@playcanvas/react/hooks';
import { SCALEMODE_NONE } from 'playcanvas';
import { useLayoutEffect } from 'react';

import { asset } from '../assets.ts';

export default function Screen2d() {
    return (
        <Application>
            <Scene />
        </Application>
    );
}

function Scene() {
    const { asset: arial } = useFont(asset('fonts/arial.json'));
    const { asset: courier } = useFont(asset('fonts/courier.json'));

    // The original's <pc-asset>s are loaded before its scene is built. Here the scene waits for
    // both fonts too, and not only for that: an <Element> mounted later than its <Entity> loses
    // the entity's position. See notes/2d-screen.md.
    if (!arial || !courier) return null;

    return (
        <>
            <Entity name="camera">
                <Camera clearColor="black" />
            </Entity>
            <Entity name="screen">
                <Screen screenSpace />
                <ScaleModeNone />
                <Entity name="text" position={[0, 40, 0]}>
                    <Element
                        type="text"
                        fontAsset={arial}
                        anchor={[0.5, 0.5, 0.5, 0.5]}
                        pivot={[0.5, 0.5]}
                        text="This is Arial"
                    />
                </Entity>
                <Entity name="text2">
                    <Element
                        type="text"
                        fontAsset={courier}
                        anchor={[0.5, 0.5, 0.5, 0.5]}
                        pivot={[0.5, 0.5]}
                        text="This is Courier"
                    />
                </Entity>
                <Entity name="text3" position={[0, -40, 0]}>
                    <Element
                        type="text"
                        fontAsset={arial}
                        anchor={[0.5, 0.5, 0.5, 0.5]}
                        pivot={[0.5, 0.5]}
                        enableMarkup
                        text='[color="#ff0000"]Red[/color] [color="#00ff00"]Green[/color] [color="#0088ff"]Blue[/color]'
                    />
                </Entity>
            </Entity>
        </>
    );
}

/**
 * Library gap: <Screen> doesn't accept scaleMode "none", the engine's SCALEMODE_NONE and what
 * <pc-screen> uses unless told otherwise. It falls back to "blend", which scales the UI by the
 * canvas size against a reference resolution. This sets the engine component instead. Place it
 * right after <Screen>: <Screen> applies its props on every render, and this has to follow each
 * time. See notes/2d-screen.md.
 */
function ScaleModeNone() {
    const entity = useParent();
    useLayoutEffect(() => {
        if (entity.screen) entity.screen.scaleMode = SCALEMODE_NONE;
    });
    return null;
}
