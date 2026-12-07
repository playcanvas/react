import { AppBase } from 'playcanvas';
import { useEffect, useState } from 'react';

/**
 * The page's engine application, when it has one. A port creates it somewhere inside its own
 * tree, so from out here it is read off the engine.
 *
 * The current application is not always the page's: before that exists it is one the library
 * makes with no canvas, to read defaults from, and a destroyed one has let go of its device.
 */
export function currentApp(): AppBase | null {
    const current = AppBase.getApplication();
    return current?.graphicsDevice?.canvas.isConnected ? current : null;
}

/**
 * The page's engine application, as state. A port may create it more than once: React's strict
 * mode and a hot reload both destroy one and make another. So it is read again a few times a
 * second.
 */
export function useEngine() {
    const [app, setApp] = useState<AppBase | null>(null);
    useEffect(() => {
        const timer = setInterval(() => setApp(currentApp()), 250);
        return () => clearInterval(timer);
    }, []);
    return app;
}
