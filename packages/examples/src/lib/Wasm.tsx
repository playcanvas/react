import { basisInitialize, dracoInitialize } from 'playcanvas';
import type { ReactNode } from 'react';

const MODULES = 'https://playcanvas.github.io/web-components/examples/modules/';

const FILES = {
    Basis: 'basis/basis',
    DracoDecoderModule: 'draco/draco'
} as const;

export type WasmName = keyof typeof FILES;

const configured = new Set<WasmName>();

/**
 * Both decoders run on the engine's own workers, which fetch the module themselves when the first
 * asset needs it. So this only says where the files are, as `<pc-wasm>` does, and there is nothing
 * to wait for.
 */
function configure(name: WasmName) {
    if (configured.has(name)) return;
    configured.add(name);
    const base = `${MODULES}${FILES[name]}`;
    if (name === 'Basis') {
        basisInitialize({ glueUrl: `${base}.wasm.js`, wasmUrl: `${base}.wasm.wasm`, fallbackUrl: `${base}.js` });
    } else {
        dracoInitialize({ jsUrl: `${base}.wasm.js`, wasmUrl: `${base}.wasm.wasm` });
    }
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
    // Done while rendering, so that it is in place before a child starts loading an asset: a
    // child's effects run before this component's. It is safe to repeat.
    modules.forEach(configure);
    return <>{children}</>;
}
