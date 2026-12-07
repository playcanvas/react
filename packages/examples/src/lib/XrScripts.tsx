import { Script } from '@playcanvas/react/components';
import { useFont } from '@playcanvas/react/hooks';
import { XrControllers } from 'playcanvas/scripts/esm/xr/xr-controllers.mjs';
import { XrMenu } from 'playcanvas/scripts/esm/xr/xr-menu.mjs';
import { XrNavigation } from 'playcanvas/scripts/esm/xr/xr-navigation.mjs';
import { XrSession } from 'playcanvas/scripts/esm/xr/xr-session.mjs';

import { asset } from '../assets.ts';

const MENU = [{ label: 'Exit XR', eventName: 'xr:end' }];

/**
 * The four script instances most originals put on their camera root, so the
 * scene can be entered in AR or VR: controllers, an in-headset menu,
 * teleport navigation and the session itself. Place it inside the entity that
 * holds the camera.
 */
export function XrScripts() {
    const { asset: font } = useFont(asset('fonts/arial.json'));
    return (
        <>
            <Script script={XrControllers} />
            {font && <Script script={XrMenu} menuItems={MENU} fontAsset={font} />}
            <Script script={XrNavigation} />
            <Script script={XrSession} />
        </>
    );
}
