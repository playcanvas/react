/**
 * The examples load the same asset files as the Web Components examples they
 * were ported from, from that project's published site. Nothing is copied
 * here: the originals are about 215 MB.
 */
const ASSETS = 'https://playcanvas.github.io/web-components/examples/assets/';

export const asset = (path: string) => `${ASSETS}${path}`;

/** The Web Components example a page was ported from. */
export const original = (slug: string) => `https://playcanvas.github.io/web-components/examples/${slug}.html`;
