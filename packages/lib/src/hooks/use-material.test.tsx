import { render, waitFor } from '@testing-library/react';
import type { Application as PlayCanvasApplication, StandardMaterial } from 'playcanvas';
import React, { useEffect } from 'react';
import { describe, it, expect, vi } from 'vitest';

import { Application } from '../Application.tsx';

import { useApp } from './use-app.tsx';
import { useMaterial } from './use-material.tsx';

type OnReady = (app: PlayCanvasApplication, material: StandardMaterial) => void;

// Holds a material, and hands it and the PlayCanvas app to the test once the Application has created the app
const MaterialUser = ({ onReady }: { onReady: OnReady }) => {
    const app = useApp();
    const material = useMaterial({});
    useEffect(() => {
        onReady(app, material);
    }, [app, material, onReady]);
    return null;
};

// Renders an Application with a MaterialUser inside it, and waits for its material
const renderMaterialUser = async () => {
    const onReady = vi.fn<OnReady>();
    const view = render(
        <Application deviceTypes={['null']}>
            <MaterialUser onReady={onReady} />
        </Application>
    );
    await waitFor(() => expect(onReady).toHaveBeenCalled());
    const [app, material] = onReady.mock.calls[0];
    return { ...view, app, material };
};

describe('useMaterial', () => {
    it('destroys its material when the component that holds it unmounts', async () => {
        const { rerender, app, material } = await renderMaterialUser();
        const destroy = vi.spyOn(material, 'destroy');

        rerender(<Application deviceTypes={['null']} />);

        expect(app.graphicsDevice).toBeTruthy();
        expect(destroy).toHaveBeenCalledTimes(1);
    });

    it('destroys its material before the graphics device when the app is destroyed first', async () => {
        const { unmount, app, material } = await renderMaterialUser();
        // Whether the device was still there, each time the material was destroyed
        const hadDevice: boolean[] = [];
        vi.spyOn(material, 'destroy').mockImplementation(() => {
            hadDevice.push(Boolean(app.graphicsDevice));
        });

        // <Application> destroys the app before the components inside it clean up
        unmount();

        expect(app.graphicsDevice).toBeFalsy();
        expect(hadDevice).toEqual([true]);
    });
});
