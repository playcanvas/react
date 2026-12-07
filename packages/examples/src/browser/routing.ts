import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { MouseEvent } from 'react';

import { EXAMPLES, findExample, pagePath } from '../examples.ts';
import type { Example } from '../examples.ts';

/**
 * The URL is the state: the hash names the active example by its page, as in
 * `#glb-loader.html`, the same form the Web Components examples browser uses.
 * A link to an example is an ordinary anchor, and back and forward step
 * through the examples visited.
 */
export const hrefOf = (example: Example) => `#${pagePath(example)}`;

/** An example's own page as a full URL: what the frame loads, and what a QR code carries. */
export const pageUrl = (example: Example) => new URL(pagePath(example), window.location.href).href;

/** Reads `#glb-loader.html`, and the `#/glb-loader` this site used before it had a browser. */
const fromHash = (hash: string) => findExample(hash.replace(/^#\/?/, '').replace(/(\.html)?(\?.*)?$/, ''));

/** A click that follows a link here, rather than opening it in another tab or window. */
export const followsHere = (e: MouseEvent) => e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);

/** Whoever follows the hash. A change made here is told at once; the browser's own event comes a moment later. */
const listeners = new Set<() => void>();

export const navigate = (example: Example) => {
    window.location.hash = hrefOf(example);
    listeners.forEach((changed) => changed());
};

const subscribe = (changed: () => void) => {
    listeners.add(changed);
    window.addEventListener('hashchange', changed);
    return () => {
        listeners.delete(changed);
        window.removeEventListener('hashchange', changed);
    };
};
const hash = () => window.location.hash;

/** The active example. A hash that names none shows the first one, and is corrected in place. */
export function useActiveExample(): Example {
    const current = useSyncExternalStore(subscribe, hash);
    const active = fromHash(current) ?? EXAMPLES[0];
    // On every change of the hash, not only of the example: a hash that names none leaves the
    // first example showing, as it may have been already.
    useEffect(() => {
        if (current !== hrefOf(active)) history.replaceState(null, '', hrefOf(active));
    }, [current, active]);
    return active;
}

export function useMediaQuery(query: string) {
    const subscribe = useCallback(
        (onChange: () => void) => {
            const media = window.matchMedia(query);
            media.addEventListener('change', onChange);
            return () => media.removeEventListener('change', onChange);
        },
        [query]
    );
    return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}
