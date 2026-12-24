import { AppBase, AppOptions, CameraComponentSystem, NullGraphicsDevice } from 'playcanvas';
import { Grid } from 'playcanvas/scripts/esm/grid.mjs';
import { expect, it, vi } from 'vitest';

import { Camera, Entity, GSplat, Light, RigidBody, Script, Sound, createRoot } from '../index.ts';
import { act, createTestRoot } from '../testing.ts';

const noop = (): void => undefined;

it('every component works without declaring its system anywhere', async () => {
    const t = createTestRoot({ strictMode: true });
    await t.render(
        <Entity name="e">
            <Camera />
            <Light />
            <Sound />
            <GSplat />
            <RigidBody />
        </Entity>
    );
    const e = t.app.root.findByName('e') as never as Record<string, unknown>;
    for (const k of ['camera', 'light', 'sound', 'gsplat', 'rigidbody']) expect(e[k], k).toBeDefined();
    await t.unmount();
});

it('an engine script that adds components itself works', async () => {
    const t = createTestRoot();
    await t.render(
        <Entity name="e">
            <Script script={Grid as never} />
        </Entity>
    );
    expect((t.app.root.findByName('e') as never as { render?: unknown }).render).toBeDefined();
    await t.unmount();
});

it('a hand-built lean app fails loudly, not silently', async () => {
    vi.spyOn(console, 'error').mockImplementation(noop);
    const canvas = {
        width: 8,
        height: 8,
        clientWidth: 8,
        clientHeight: 8,
        style: {},
        addEventListener: noop,
        removeEventListener: noop,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 8, height: 8 })
    } as never;
    const app = new AppBase(canvas);
    const o = new AppOptions();
    o.graphicsDevice = new NullGraphicsDevice(canvas);
    o.componentSystems = [CameraComponentSystem];
    app.init(o);
    const errors: string[] = [];
    const root = createRoot(app, {
        frameloop: 'manual',
        attachInputListeners: false,
        onUncaughtError: (e) => errors.push(String(e))
    });
    try {
        await act(async () => {
            root.render(
                <Entity>
                    <Light />
                </Entity>
            );
        });
    } catch (e) {
        errors.push(String(e));
    }
    expect(errors.join()).toContain('"light" component system is not registered');
});
