import { basisInitialize, dracoInitialize, meshoptInitialize } from 'playcanvas';

export interface DecoderConfig {
    draco?: Record<string, unknown>;
    basis?: Record<string, unknown>;
    meshopt?: Record<string, unknown>;
}

const initializers = { draco: dracoInitialize, basis: basisInitialize, meshopt: meshoptInitialize };
const initialized = new Set<keyof DecoderConfig>();
let storedConfig: DecoderConfig = {};

/**
 * Merges and stores decoder configuration without starting any downloads.
 */
export function configureDecoders(config: DecoderConfig): void {
    for (const name of ['draco', 'basis', 'meshopt'] as const) {
        if (config[name]) {
            storedConfig[name] = { ...storedConfig[name], ...config[name] };
        }
    }
}

function ensureDecoder(name: keyof DecoderConfig, override?: DecoderConfig): void {
    const initialize = initializers[name];
    if (initialized.has(name) || typeof initialize !== 'function') {
        return;
    }

    // PlayCanvas 2.24 fetches "draco.wasm.js" without config. Adding lazyInit
    // to an empty config would also shadow WasmModule.getConfig.
    const config = { ...storedConfig[name], ...override?.[name] };
    if (Object.keys(config).length === 0) {
        return;
    }
    if (name !== 'meshopt') {
        config.lazyInit ??= true;
    }

    initialized.add(name);
    try {
        initialize(config);
    } catch {
        // WASM or Workers may be unavailable outside the browser.
    }
}

/**
 * Lazily initializes only the decoders needed by this asset type.
 */
export function ensureDecodersForType(assetType: string, override?: DecoderConfig): void {
    if (assetType === 'container') {
        ensureDecoder('draco', override);
        ensureDecoder('meshopt', override);
    }
    if (assetType === 'texture' || assetType === 'container') {
        ensureDecoder('basis', override);
    }
}

/**
 * Resets stored decoder configuration and initialization flags for test isolation.
 */
export function resetDecodersForTests(): void {
    storedConfig = {};
    initialized.clear();
}
