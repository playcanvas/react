import { render, waitFor } from '@testing-library/react';
import { StandardMaterial } from 'playcanvas';
import type { Application as PlayCanvasApplication } from 'playcanvas';
import React, { useEffect } from 'react';
import { describe, it, expect, vi } from 'vitest';

import { Application } from '../Application.tsx';

import { useApp } from './use-app.tsx';
import { useMaterial } from './use-material.tsx';

// Holds a material, and hands the PlayCanvas app to the test once the Application has created it
const MaterialUser = ({ onApp }: { onApp: (app: PlayCanvasApplication) => void }) => {
    const app = useApp();
    useMaterial({});
    useEffect(() => {
        onApp(app);
    }, [app, onApp]);
    return null;
};

describe('useMaterial', () => {
    it('does not destroy its material once the app and its graphics device are gone', async () => {
        const onApp = vi.fn<(app: PlayCanvasApplication) => void>();
        const { unmount } = render(
            <Application deviceTypes={['null']}>
                <MaterialUser onApp={onApp} />
            </Application>
        );
        await waitFor(() => expect(onApp).toHaveBeenCalled());
        const app = onApp.mock.calls[0][0];

        // Whether the device was still there, each time a material was destroyed
        const hadDevice: boolean[] = [];
        vi.spyOn(StandardMaterial.prototype, 'destroy').mockImplementation(() => {
            hadDevice.push(Boolean(app.graphicsDevice));
        });

        // <Application> destroys the app before the components inside it clean up
        unmount();

        expect(app.graphicsDevice).toBeFalsy();
        expect(hadDevice).not.toContain(false);
    });
});
