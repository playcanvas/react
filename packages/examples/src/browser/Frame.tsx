import { useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

import type { Example } from '../examples.ts';
import { FRAME_ID, XR_EVENT } from '../xr.ts';
import type { XrMode } from '../xr.ts';

import { pageUrl } from './routing.ts';

/** How long a hung example may keep the browser in its loading state. */
const LOAD_TIMEOUT_MS = 10000;

/** The ways into XR a page offers, and which page said so. */
export interface XrOffer {
    page: string;
    modes: XrMode[];
}

interface FrameProps {
    ref: RefObject<HTMLIFrameElement | null>;
    example: Example;
    /** Counts the times the example was asked for again while showing: each loads it afresh. */
    visit: number;
    /** Whether the frame takes the keyboard when the pointer enters it. */
    takesFocus: () => boolean;
    onXr: (offer: XrOffer) => void;
    /** The view open over the frame, if any. */
    children?: ReactNode;
}

/**
 * The example, as a whole page in a frame. The ports portal their controls
 * into document.body, some style body and one scrolls the document, so each
 * needs a document of its own.
 */
export function Frame({ ref, example, visit, takesFocus, onXr, children }: FrameProps) {
    const url = pageUrl(example);
    /** What the frame was last asked for: a page, and which visit to it. */
    const request = `${visit} ${url}`;
    const requested = useRef('');
    /** The request the frame has met, which lags the one made by however long the page takes to load. */
    const [loaded, setLoaded] = useState('');

    useEffect(() => {
        const frame = ref.current?.contentWindow;
        if (!frame || requested.current === request) return;
        requested.current = request;
        // location.replace() rather than the iframe's src: it swaps the frame's history entry
        // instead of pushing a new one, so browser back and forward only step through the hash
        // entries
        frame.location.replace(url);
    }, [ref, url, request]);

    // A hung example must never leave the browser dimmed; a later load is harmless
    useEffect(() => {
        const timer = setTimeout(() => setLoaded(request), LOAD_TIMEOUT_MS);
        return () => clearTimeout(timer);
    }, [request]);

    // The ways into XR are read off the page itself, and tagged with the page that offered them:
    // until the page asked for has loaded, the frame can still hold the one it is replacing, and
    // word from that one must not bring its buttons back. The page says so whenever what it
    // offers changes (see src/page/Site.tsx).
    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        const report = () => {
            const frame = element.contentWindow;
            if (frame) onXr({ page: frame.location.href, modes: frame.exampleXr?.available ?? [] });
        };
        element.addEventListener(XR_EVENT, report);
        return () => element.removeEventListener(XR_EVENT, report);
    }, [ref, onXr]);

    return (
        <div className={loaded === request ? 'viewport' : 'viewport loading'}>
            <iframe
                id={FRAME_ID}
                title={`Example: ${example.name}`}
                allow="fullscreen; xr-spatial-tracking;"
                ref={ref}
                // Fires for every navigation in the frame, so also for the empty document it
                // starts with and for a page it has since been asked to replace
                onLoad={(e) => e.currentTarget.contentWindow?.location.href === url && setLoaded(request)}
                // An example hears the keyboard only while the frame holds focus, and the browser
                // hears its shortcuts only while it does: the two cannot both have the arrow keys.
                // So focus follows the pointer, and whatever you are pointing at is what you are
                // typing at. Without this, an example that reads keys does nothing until it is
                // clicked, which reads as a broken demo rather than an unfocused frame.
                onPointerEnter={(e) => takesFocus() && e.currentTarget.contentWindow?.focus()}
                onPointerLeave={(e) => e.currentTarget.blur()}
            />
            {children}
        </div>
    );
}
