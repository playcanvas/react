import { MiniStats, XRTYPE_AR, XRTYPE_VR } from 'playcanvas';
import type { AppBase } from 'playcanvas';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { FRAME_ID, XR_EVENT } from '../xr.ts';
import type { XrMode } from '../xr.ts';

import { useEngine } from './engine.ts';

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
        return () => {
            // The application this offer enters is going away
            delete window.exampleXr;
            browserFrame.dispatchEvent(new Event(XR_EVENT));
        };
    }, [app, offered]);

    // On a narrow screen example.css docks a page's own control panel along the bottom edge and
    // lifts the buttons on top of it, by the height published here.
    const shown = !browserFrame && offered.length > 0;
    useEffect(() => {
        const buttons = container.current;
        if (!buttons) return;
        // A port may put its panel on the page after these buttons are shown, so the page is
        // watched for it.
        let panel: HTMLElement | null = null;
        const sized = new ResizeObserver(() =>
            buttons.style.setProperty('--example-panel-height', `${panel?.offsetHeight ?? 0}px`)
        );
        const find = () => {
            const found = document.querySelector<HTMLElement>('body > .example-panel');
            if (found === panel) return;
            if (panel) sized.unobserve(panel);
            panel = found;
            if (panel) sized.observe(panel);
            else buttons.style.removeProperty('--example-panel-height');
        };
        find();
        const added = new MutationObserver(find);
        added.observe(document.body, { childList: true });
        return () => {
            added.disconnect();
            sized.disconnect();
        };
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
                    aria-label={`Enter ${mode}`}
                    onClick={() => enter(app, mode)}
                />
            ))}
        </div>,
        document.body
    );
}
