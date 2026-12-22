import { act, render } from '@testing-library/react';
import { NullGraphicsDevice } from 'playcanvas';
import type { GraphicsDevice } from 'playcanvas';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Collision, RigidBody } from '../components/components.ts';
import { Entity } from '../components/Entity.ts';
import { Application } from '../dom/Application.tsx';
import { loadAmmo } from '../runtime/physics.ts';

function createNullDeviceFactory() {
    return vi.fn((canvas: HTMLCanvasElement): Promise<GraphicsDevice> => {
        Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 800 });
        Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 600 });
        return Promise.resolve(new NullGraphicsDevice(canvas));
    });
}

describe('Phase 3 Audit Gate Regressions (jsdom)', () => {
    it('P0 #3: <Application> enables PhysicsTransaction even when physics prop is omitted and Ammo is preloaded externally', async () => {
        await loadAmmo();
        const createDevice = createNullDeviceFactory();
        let rbEntity: unknown = null;

        const view = render(
            createElement(
                Application,
                {
                    frameloop: 'manual',
                    createDevice
                },
                createElement(
                    Entity,
                    {
                        ref: (el: unknown) => {
                            rbEntity = el;
                        }
                    },
                    // RigidBody declared BEFORE Collision — requires PhysicsTransaction ordering
                    createElement(RigidBody, { type: 'dynamic', mass: 1 }),
                    createElement(Collision, { type: 'box' })
                )
            )
        );

        await act(async () => {
            await Promise.resolve();
            await Promise.resolve();
        });

        const entity = rbEntity as { rigidbody?: { body?: unknown }; collision?: unknown } | null;
        expect(entity?.collision).toBeDefined();
        expect(entity?.rigidbody).toBeDefined();

        view.unmount();
    });
});
