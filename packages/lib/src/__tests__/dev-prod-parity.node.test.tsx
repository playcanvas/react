import { Script as PcScript } from 'playcanvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Lib from '../index.ts';
import type * as Env from '../props/env.ts';
import type * as Testing from '../testing.ts';

const noop = (): void => undefined;

// Development may warn, but must never change what a scene does.
describe.each([
    { mode: 'development', DEV: true },
    { mode: 'production', DEV: false }
])('in $mode', ({ DEV }) => {
    let lib: typeof Lib;
    let testing: typeof Testing;
    let warn: ReturnType<typeof vi.spyOn>;

    beforeEach(async () => {
        vi.resetModules();
        vi.doMock('../props/env.ts', async (importOriginal) => {
            const env = await importOriginal<typeof Env>();
            return { ...env, IS_DEV: DEV, warnOnce: DEV ? env.warnOnce : noop };
        });
        lib = await import('../index.ts');
        testing = await import('../testing.ts');
        warn = vi.spyOn(console, 'warn').mockImplementation(noop);
    });

    afterEach(() => {
        vi.doUnmock('../props/env.ts');
        vi.restoreAllMocks();
    });

    it('skips a read-only prop and keeps the scene', async () => {
        const { Anim, Entity } = lib;
        const t = testing.createTestRoot();
        const props = { layers: [{ name: 'Base' }] } as object;
        await t.render(
            <Entity name="e">
                <Anim {...props} />
            </Entity>
        );
        expect(t.app.root.findByName('e')).toBeTruthy();
        const ours = warn.mock.calls.filter(([m]) => String(m).includes('@playcanvas/react'));
        expect(ours).toHaveLength(DEV ? 1 : 0);
        await t.unmount();
    });

    it('does not overwrite an engine method with a prop', async () => {
        const { Entity } = lib;
        const t = testing.createTestRoot();
        const props = { lookAt: [0, 0, 1] } as object;
        await t.render(<Entity name="e" {...props} />);
        expect(typeof (t.app.root.findByName('e') as unknown as { lookAt: unknown }).lookAt).toBe('function');
        await t.unmount();
    });

    it('updates a callback prop on a script', async () => {
        const { Entity, Script } = lib;
        class Target extends PcScript {
            static scriptName = 'target';
            onHit: (() => number) | null = null;
        }
        const t = testing.createTestRoot();
        const ref = { current: null as Target | null };
        const scene = (n: number) => (
            <Entity>
                <Script ref={ref} script={Target} {...({ onHit: () => n } as object)} />
            </Entity>
        );
        await t.render(scene(1));
        await t.render(scene(2));
        expect(ref.current?.onHit?.()).toBe(2);
        await t.unmount();
    });
});
