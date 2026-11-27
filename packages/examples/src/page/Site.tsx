import { AppBase, MiniStats, XRTYPE_AR, XRTYPE_VR } from 'playcanvas';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { FRAME_ID, XR_EVENT } from '../xr.ts';
import type { XrMode } from '../xr.ts';

const MODES: { name: XrMode; type: string; event: string }[] = [
    { name: 'AR', type: XRTYPE_AR, event: 'ar:start' },
    { name: 'VR', type: XRTYPE_VR, event: 'vr:start' }
];

/** The scene's XR scripts start a session when the app hears their event. */
const enter = (app: AppBase, mode: XrMode) => app.fire(MODES.find(({ name }) => name === mode)!.event);

/**
 * The examples browser's frame, when the page is showing in it. frameElement is null at the top
 * level and in a cross-origin frame, so an embed anywhere else is never mistaken for it.
 */
const browserFrame = window.frameElement?.id === FRAME_ID ? window.frameElement : null;

/**
 * The page's engine application. A port creates it somewhere inside its own tree, and may do so
 * more than once: React's strict mode and a hot reload both destroy one and make another. So from
 * out here it is read off the engine, and read again a few times a second.
 */
function useEngine() {
    const [app, setApp] = useState<AppBase | null>(null);
    useEffect(() => {
        const timer = setInterval(() => {
            // The current application is not always the page's: before that exists it is one the
            // library makes with no canvas, to read defaults from, and a destroyed one has let go
            // of its device
            const current = AppBase.getApplication();
            setApp(current?.graphicsDevice?.canvas.isConnected ? current : null);
        }, 250);
        return () => clearInterval(timer);
    }, []);
    return app;
}

/**
 * The ways into XR the page offers right now: a mode the device can enter, with a script in the
 * scene listening for it. Both change as the page runs, the scripts arriving with the scene and
 * the device's answer whenever it likes, so they are read again each frame.
 */
function useOffered(app: AppBase | null) {
    const [offered, setOffered] = useState<XrMode[]>([]);
    useEffect(() => {
        const xr = app?.xr;
        if (!app || !xr) return;
        let last = '';
        const read = () => {
            const now = MODES.filter(({ type, event }) => xr.isAvailable(type) && app.hasEvent(event)).map(
                ({ name }) => name
            );
            if (now.join() !== last) {
                last = now.join();
                setOffered(now);
            }
        };
        app.on('update', read);
        return () => {
            app.off('update', read);
            setOffered([]);
        };
    }, [app]);
    return offered;
}

/**
 * What the site adds to every example's page, the React counterpart of the Web Components
 * examples' js/example.mjs: MiniStats when the URL asks for it, and the page's way into AR or VR.
 *
 * The site's own controls live in the browser's title bar, so nothing of the site's sits over an
 * example. In the browser's frame the title bar offers XR too. Opened by itself, as the browser's
 * QR code opens it on a phone, the page offers XR bottom-right.
 */
export function Site() {
    const app = useEngine();
    const offered = useOffered(app);
    const container = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!app || !new URLSearchParams(window.location.search).has('ministats')) return;
        const stats = new MiniStats(app);
        return () => stats.destroy();
    }, [app]);

    useEffect(() => {
        if (!browserFrame || !app) return;
        window.exampleXr = { available: offered, enter: (mode) => enter(app, mode) };
        browserFrame.dispatchEvent(new Event(XR_EVENT));
    }, [app, offered]);

    // On a narrow screen example.css docks a page's own control panel along the bottom edge and
    // lifts the buttons on top of it, by the height published here.
    const shown = !browserFrame && offered.length > 0;
    useEffect(() => {
        const buttons = container.current;
        const panel = document.querySelector<HTMLElement>('body > .example-panel');
        if (!buttons || !panel) return;
        const publish = () => buttons.style.setProperty('--example-panel-height', `${panel.offsetHeight}px`);
        publish();
        const observer = new ResizeObserver(publish);
        observer.observe(panel);
        return () => observer.disconnect();
    }, [shown]);

    if (!app || !shown) return null;
    return createPortal(
        <div className="example-button-container bottom-right" ref={container}>
            {offered.map((mode) => (
                <button
                    key={mode}
                    type="button"
                    className={`example-button icon icon-${mode.toLowerCase()}`}
                    title={`Enter ${mode}`}
                    onClick={() => enter(app, mode)}
                />
            ))}
        </div>,
        document.body
    );
}
