import { Application, Camera, Element, Entity, Screen, useAssets } from '@playcanvas/react';

import { asset } from '../assets.ts';

const FONTS = [
    { src: asset('fonts/arial.json'), type: 'font' },
    { src: asset('fonts/courier.json'), type: 'font' }
] as const;

export default function Screen2d() {
    return (
        <Application>
            <Scene />
        </Application>
    );
}

function Scene() {
    const [arial, courier] = useAssets(FONTS);

    return (
        <>
            <Entity name="camera">
                <Camera clearColor="black" />
            </Entity>
            <Entity name="screen">
                <Screen screenSpace scaleMode="none" />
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
