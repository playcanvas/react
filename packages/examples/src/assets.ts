/**
 * Where the examples' files are served from: `public/example-assets/`, which holds the asset
 * files the ports use, copied from the Web Components examples they were ported from.
 *
 * A full address, because the engine's decoders fetch from a worker, which has no page to
 * resolve a relative one against.
 */
export const ASSETS = new URL(`${import.meta.env.BASE_URL}example-assets/`, window.location.href).href;

export const asset = (path: string) => `${ASSETS}${path}`;

/** The Web Components example a page was ported from. */
export const original = (slug: string) => `https://playcanvas.github.io/web-components/examples/${slug}.html`;
