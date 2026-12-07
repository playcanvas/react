import type { Example } from '../examples.ts';

/** Examples under their categories, both in the order they first occur. */
export function byCategory(examples: Example[]): [category: string, examples: Example[]][] {
    const groups = new Map<string, Example[]>();
    for (const example of examples) {
        const group = groups.get(example.category);
        if (group) group.push(example);
        else groups.set(example.category, [example]);
    }
    return [...groups];
}
