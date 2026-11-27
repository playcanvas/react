// Ported from https://github.com/playcanvas/web-components/blob/main/examples/spinning-cube-dom-api.html
//
// The original builds its scene with the DOM API (`document.createElement('pc-entity')`) instead
// of markup. The React counterpart is building it with the engine API instead of JSX: a component
// inside <Application> gets the app from `useApp()` and creates the entities itself.
import { Application } from '@playcanvas/react';
import { useApp } from '@playcanvas/react/hooks';
import { Color, Entity, Script } from 'playcanvas';
import { useEffect } from 'react';

class Rotate extends Script {
    // What `registerScript(Rotate, 'rotate')` does in the original: the engine takes the class
    // itself when a script is created, so there is no registry to add it to.
    static scriptName = 'rotate';

    update(dt: number) {
        this.entity.rotate(10 * dt, 20 * dt, 30 * dt);
    }
}

export default function SpinningCubeDomApi() {
    return (
        <Application>
            <Scene />
        </Application>
    );
}

function Scene() {
    // No waiting needed: <Application> renders its children once the application exists, which
    // is what the original awaits with `whenReady(app)`
    const app = useApp();

    useEffect(() => {
        // Create the camera entity
        const camera = new Entity('camera', app);
        camera.setLocalPosition(0, 0, 3);
        app.root.addChild(camera);

        camera.addComponent('camera', {
            clearColor: new Color().fromString('#8099e6')
        });

        // Create the light entity
        const light = new Entity('light', app);
        light.setLocalEulerAngles(45, 0, 0);
        app.root.addChild(light);

        light.addComponent('light');

        // Create the cube entity
        const cube = new Entity('cube', app);
        app.root.addChild(cube);

        cube.addComponent('render', {
            type: 'box'
        });

        cube.addComponent('script');
        cube.script!.create(Rotate);

        // What React does for JSX and the browser does for removed elements: take the scene down
        // with the component
        return () => {
            camera.destroy();
            light.destroy();
            cube.destroy();
        };
    }, [app]);

    return null;
}
