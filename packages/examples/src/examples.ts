import type { ComponentType } from 'react';

/**
 * Every file in src/examples/ is an example. Its file name is its slug, which
 * is also the name of the Web Components example it was ported from, and it
 * exports its page as the default. Nothing is registered by hand: a new file
 * is found by itself and takes its name and category from the catalog below.
 */
interface Module {
    default: ComponentType;
}

export interface Example {
    slug: string;
    name: string;
    category: string;
    load: () => Promise<Module>;
}

/**
 * The Web Components examples' catalog (examples/js/example-list.mjs), with
 * its names, categories and order: categories in the order they first occur,
 * examples in the order listed within one, simplest first. It lists every
 * original, ported or not, so a new port takes its place by being added to
 * src/examples/. Keep in sync.
 */
const CATALOG: [name: string, category: string][] = [
    ['Car Configurator', 'Showcases'],
    ['Product Viewer', 'Showcases'],
    ['Annotations', 'Showcases'],
    ['Shoe Configurator', 'Showcases'],
    ['Solar System', 'Showcases'],
    ['Falling Blocks', 'Showcases'],
    ['Clock Tower', 'Showcases'],
    ['Golden Meadow', 'Showcases'],
    ['Tropical Noon', 'Showcases'],
    ['Scroll Story', 'Showcases'],
    ['Ocean Assault', 'Showcases'],
    ['Spinning Cube', 'Getting Started'],
    ['Spinning Cube (DOM API)', 'Getting Started'],
    ['Spinning Cube (UMD)', 'Getting Started'],
    ['Basic Splat', 'Gaussian Splatting'],
    ['Splat Annotations', 'Gaussian Splatting'],
    ['Splat Flipbook', 'Gaussian Splatting'],
    ['Splat Streaming', 'Gaussian Splatting'],
    ['Jelly Splat', 'Gaussian Splatting'],
    ['AR Avatar', 'Webcam AR'],
    ['AR Hand Gestures', 'Webcam AR'],
    ['AR Optic Blast', 'Webcam AR'],
    ['AR Sunglasses', 'Webcam AR'],
    ['AR Wiener Storm', 'Webcam AR'],
    ['Head Tracked Window', 'Webcam AR'],
    ['First Person Teleport', 'Controls'],
    ['First Person Controller', 'Controls'],
    ['Third Person Controller', 'Controls'],
    ['Basic Shapes', 'Graphics'],
    ['Basic Particles', 'Graphics'],
    ['Sprites', 'Graphics'],
    ['GLB Loader', 'Graphics'],
    ['Shadow Cascades', 'Graphics'],
    ['Clipping Planes', 'Graphics'],
    ['Area Lights', 'Graphics'],
    ['Gizmos', 'Graphics'],
    ['Video Texture', 'Graphics'],
    ['Video Recorder', 'Graphics'],
    ['GLB Animation', 'Animation'],
    ['Robot Arm', 'Animation'],
    ['Tweening', 'Animation'],
    ['Basic Physics', 'Physics'],
    ['Physics Cluster', 'Physics'],
    ['Physics Joints', 'Physics'],
    ['Ragdoll', 'Physics'],
    ['Vehicle Physics', 'Physics'],
    ['Basic Sound', 'Sound'],
    ['Positional Sound', 'Sound'],
    ['2D Screen', 'UI & Text'],
    ['Text', 'UI & Text'],
    ['3D Text', 'UI & Text'],
    ['Scroll View', 'UI & Text'],
    ['UI Layout', 'UI & Text']
];

/** The originals' file name rule: 'Spinning Cube (DOM API)' → 'spinning-cube-dom-api'. */
const slugOf = (name: string) =>
    name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

/** 'my-new-thing' → 'My New Thing': the name of a file the catalog doesn't know. */
const label = (slug: string) =>
    slug
        .split('-')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');

const modules = new Map(
    Object.entries(import.meta.glob<Module>('./examples/*.tsx')).map(([path, load]) => [
        path
            .split('/')
            .pop()!
            .replace(/\.tsx$/, ''),
        load
    ])
);

const listed: Example[] = CATALOG.flatMap(([name, category]) => {
    const slug = slugOf(name);
    const load = modules.get(slug);
    return load ? [{ slug, name, category, load }] : [];
});

// A file the catalog doesn't list is still reachable, at the end.
const unlisted: Example[] = [...modules]
    .filter(([slug]) => !listed.some((e) => e.slug === slug))
    .map(([slug, load]) => ({ slug, name: label(slug), category: 'More', load }))
    .sort((a, b) => a.slug.localeCompare(b.slug));

/** The examples that exist here, in the catalog's order. */
export const EXAMPLES: Example[] = [...listed, ...unlisted];

export const findExample = (slug: string) => EXAMPLES.find((e) => e.slug === slug);

/** An example's own page, relative to the site: what the browser frames, and what opens by itself. */
export const pagePath = (example: Example) => `${example.slug}.html`;
