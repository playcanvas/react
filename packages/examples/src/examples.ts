import type { ComponentType } from 'react';

export interface Example {
    /** The file name in src/examples/, and the name of the Web Components example it was ported from. */
    slug: string;
    title: string;
    load: () => Promise<{ default: ComponentType }>;
}

export const EXAMPLES: Example[] = [
    { slug: 'glb-loader', title: 'GLB Loader', load: () => import('./examples/glb-loader.tsx') }
];
