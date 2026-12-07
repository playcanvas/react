import { basisInitialize, WasmModule } from 'playcanvas';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

const MODULES = 'https://playcanvas.github.io/web-components/examples/modules/';

const FILES = {
    Basis: 'basis/basis',
    DracoDecoderModule: 'draco/draco'
} as const;

export type WasmName = keyof typeof FILES;

const loading = new Map<WasmName, Promise<void>>();

function load(name: WasmName): Promise<void> {
    let promise = loading.get(name);
    if (!promise) {
        const base = `${MODULES}${FILES[name]}`;
        const config = { glueUrl: `${base}.wasm.js`, wasmUrl: `${base}.wasm.wasm`, fallbackUrl: `${base}.js` };
        if (name === 'Basis') {
            // The engine fetches the transcoder itself when the first Basis texture arrives.
            basisInitialize(config);
            promise = Promise.resolve();
        } else {
            promise = new Promise<void>((resolve) => {
                WasmModule.setConfig(name, config);
                WasmModule.getInstance(name, () => resolve());
            });
        }
        loading.set(name, promise);
    }
    return promise;
}

/**
 * The equivalent of `<pc-wasm>`: makes the engine's WebAssembly decoders
 * available (Basis textures, Draco meshes), then renders its children. Wrap
 * anything that loads an asset needing them, as the originals declare
 * `<pc-wasm>` before their `<pc-asset>`s.
 *
 *   <Wasm modules={['Basis', 'DracoDecoderModule']}>
 *       <Model src={asset('models/car.glb')} />
 *   </Wasm>
 *
 * Physics (`<pc-wasm name="Ammo">`) is not handled here: the library loads it
 * through `<Application usePhysics>`.
 */
export function Wasm({ modules, children }: { modules: WasmName[]; children: ReactNode }) {
    const [ready, setReady] = useState(false);
    const key = modules.join(',');
    useEffect(() => {
        let alive = true;
        Promise.all(modules.map(load)).then(() => alive && setReady(true));
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the modules, by value
    }, [key]);
    return ready ? <>{children}</> : null;
}
