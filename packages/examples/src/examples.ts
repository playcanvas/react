import type { ComponentType } from 'react';

/**
 * Every file in src/examples/ is an example. Its file name is its slug, which
 * is also the name of the Web Components example it was ported from. It
 * exports its page as the default and its title as `title`. Nothing is
 * registered by hand, so two people adding examples never edit the same file.
 */
interface Module {
    default: ComponentType;
}

export interface Example {
    slug: string;
    load: () => Promise<Module>;
}

const modules = import.meta.glob<Module>('./examples/*.tsx');

export const EXAMPLES: Example[] = Object.entries(modules)
    .map(([path, load]) => ({ slug: path.split('/').pop()!.replace(/\.tsx$/, ''), load }))
    .sort((a, b) => a.slug.localeCompare(b.slug));

/** "glb-loader" → "Glb Loader": the gallery's label until the page itself has loaded. */
export const label = (slug: string) =>
    slug
        .split('-')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
