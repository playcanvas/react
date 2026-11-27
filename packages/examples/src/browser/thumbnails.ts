/**
 * A picture of each example, made from the running page by `pnpm thumbnails`.
 * An example with no picture yet gets an empty tile.
 */
const files = import.meta.glob<string>('./thumbnails/*.webp', { eager: true, query: '?url', import: 'default' });

const bySlug = new Map(
    Object.entries(files).map(([path, url]) => [
        path
            .split('/')
            .pop()!
            .replace(/\.webp$/, ''),
        url
    ])
);

export const thumbnail = (slug: string) => bySlug.get(slug);

/** The pictures' size: 16:10, the shape `pnpm compare` renders an example at. */
export const THUMBNAIL = { width: 640, height: 400 };
