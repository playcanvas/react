import { Asset, TEXTURETYPE_RGBE, TEXTURETYPE_RGBP } from 'playcanvas';
import type { AppBase } from 'playcanvas';

import { getContainerForApp } from '../reconciler/create-root.ts';

import { ensureDecodersForType } from './decoders.ts';
import type { DecoderConfig } from './decoders.ts';

export interface SogsDescriptor {
    url: string;
    contents?: unknown;
    mapUrl?: (url: string) => string;
    [key: string]: unknown;
}

export type AssetSource = string | SogsDescriptor;

export interface AssetStatus {
    readonly status: 'idle' | 'loading' | 'loaded' | 'error';
    readonly progress: number;
    readonly asset: Asset | null;
    readonly error: unknown;
}

export interface AssetOptions {
    file?: Record<string, unknown>;
    data?: Record<string, unknown>;
    options?: Record<string, unknown>;
    gcTime?: number;
    lazy?: boolean;
    encoding?: 'rgbe' | 'rgbp';
    decoders?: DecoderConfig;
}

export interface AssetEntry {
    readonly key: string;
    readonly asset: Asset;
    readonly promise: Promise<Asset>;
    readonly getStatus: () => AssetStatus;
    readonly subscribe: (listener: () => void) => () => void;
}

type AssetTypeArg = ConstructorParameters<typeof Asset>[1];
type AssetFileArg = ConstructorParameters<typeof Asset>[2];
type AssetOptionsArg = ConstructorParameters<typeof Asset>[4];

const DEFAULT_GC_TIME = 5000;

const refIds = new WeakMap<object, number>();
let nextRefId = 1;

function getRefId(value: object): number {
    let id = refIds.get(value);
    if (id === undefined) {
        id = nextRefId++;
        refIds.set(value, id);
    }
    return id;
}

function isPlainObject(value: object): value is Record<string, unknown> {
    const proto = Object.getPrototypeOf(value) as unknown;
    return proto === Object.prototype || proto === null;
}

function normalizeForKey(value: unknown, ancestors: Set<object>): unknown {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') {
        return value;
    }
    if (typeof value === 'number') {
        if (Object.is(value, -0)) {
            return 0;
        }
        return Number.isFinite(value) ? value : { __num: String(value) };
    }
    if (typeof value === 'bigint') {
        return { __bigint: value.toString() };
    }
    if (typeof value === 'symbol') {
        return { __symbol: String(value) };
    }
    if (typeof value === 'function') {
        return { __fn: getRefId(value) };
    }
    if (typeof value !== 'object') {
        return undefined;
    }

    if (value instanceof Date) {
        return { __date: Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString() };
    }
    if (value instanceof RegExp) {
        return { __regexp: value.toString() };
    }
    if (value instanceof URL) {
        return { __url: value.href };
    }

    if (Array.isArray(value)) {
        if (ancestors.has(value)) {
            return { __cycle: getRefId(value) };
        }
        ancestors.add(value);
        const normalized: unknown[] = [];
        for (let i = 0; i < value.length; i++) {
            normalized.push(normalizeForKey(value[i], ancestors));
        }
        ancestors.delete(value);
        return normalized;
    }

    if (!isPlainObject(value)) {
        return { __ref: getRefId(value) };
    }

    if (ancestors.has(value)) {
        return { __cycle: getRefId(value) };
    }

    ancestors.add(value);
    const keys = Object.keys(value).sort();
    const sorted: Record<string, unknown> = {};
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const propValue = value[key];
        if (propValue !== undefined) {
            sorted[key] = normalizeForKey(propValue, ancestors);
        }
    }
    ancestors.delete(value);
    return sorted;
}

function normalizeOptionalRecord(
    record: Record<string, unknown> | undefined,
    ancestors: Set<object>
): Record<string, unknown> | undefined {
    if (!record) {
        return undefined;
    }
    const normalized = normalizeForKey(record, ancestors) as Record<string, unknown>;
    return Object.keys(normalized).length > 0 ? normalized : undefined;
}

/**
 * Expands high-level asset options (such as HDR texture `encoding`) into
 * canonical PlayCanvas `Asset` constructor data before cache-keying.
 */
export function expandAssetOptions(type: string, options?: AssetOptions): AssetOptions {
    if (!options) {
        return {};
    }
    if (type === 'texture' && (options.encoding === 'rgbe' || options.encoding === 'rgbp')) {
        const textureType = options.encoding === 'rgbe' ? TEXTURETYPE_RGBE : TEXTURETYPE_RGBP;
        const { encoding: _encoding, ...rest } = options;
        return {
            ...rest,
            data: {
                type: textureType,
                mipmaps: false,
                minfilter: 'nearest',
                magfilter: 'nearest',
                srgb: false,
                addressv: 'clamp',
                ...options.data
            }
        };
    }
    return options;
}

/**
 * Computes a deterministic cache key for an asset request.
 * Recursively sorts nested object keys and assigns stable WeakMap IDs to
 * non-serializable callbacks and binary/class-instance payloads.
 */
export function canonicalCacheKey(src: AssetSource, type: string, options?: AssetOptions): string {
    const expanded = expandAssetOptions(type, options);
    const ancestors = new Set<object>();

    return JSON.stringify({
        src: normalizeForKey(src, ancestors),
        type,
        file: normalizeOptionalRecord(expanded.file, ancestors),
        data: normalizeOptionalRecord(expanded.data, ancestors),
        options: normalizeOptionalRecord(expanded.options, ancestors)
    });
}

function createAsset(src: AssetSource, type: string, expanded: AssetOptions): Asset {
    const { url, contents, mapUrl, ...extra } = typeof src === 'string' ? { url: src } : src;
    const file = { url, ...(contents !== undefined && { contents }), ...expanded.file };
    const options = { ...(mapUrl !== undefined && { mapUrl }), ...expanded.options };

    // PlayCanvas 2.24 types file.contents as ArrayBuffer and options as { crossOrigin },
    // but SOG and PLY parsers also accept Response/JSON contents and options.mapUrl.
    const asset = new Asset(
        url,
        type as AssetTypeArg,
        file as AssetFileArg,
        { ...extra, ...expanded.data },
        options as AssetOptionsArg
    );
    asset.preload = false;
    return asset;
}

function noop(): void {
    // Intentionally empty.
}

interface CacheRecord {
    readonly entry: AssetEntry;
    readonly listeners: Set<() => void>;
    gcTime: number;
    refCount: number;
    gcTimer: ReturnType<typeof setTimeout> | null;
    snapshot: AssetStatus;
    promise: Promise<Asset>;
    resolvePromise: ((asset: Asset) => void) | null;
    rejectPromise: ((error: unknown) => void) | null;
    cleanupListeners: () => void;
}

function cancelEviction(record: CacheRecord): void {
    if (record.gcTimer !== null) {
        clearTimeout(record.gcTimer);
        record.gcTimer = null;
    }
}

/**
 * Per-`AppBase` ref-counted asset cache with grace-period GC, StrictMode
 * lease stability, lazy registration, and aggregate loading progress tracking.
 */
export class AssetCache {
    private readonly _app: AppBase;
    private readonly _entries = new Map<string, CacheRecord>();
    private readonly _activeBatch = new Set<CacheRecord>();
    private readonly _progressListeners = new Set<() => void>();
    private _progress = 1;
    private _progressNotifyScheduled = false;
    private _acquiringDepth = 0;
    private _destroyed = false;

    constructor(app: AppBase) {
        this._app = app;
        app.once('destroy', this.dispose, this);
    }

    /**
     * Acquires (or reuses) a cached asset entry for `(src, type, options)`.
     */
    acquire(src: AssetSource, type: string, options?: AssetOptions): AssetEntry {
        this._acquiringDepth++;
        try {
            const expanded = expandAssetOptions(type, options);
            const key = canonicalCacheKey(src, type, expanded);
            let record = this._entries.get(key);
            if (!record) {
                record = this._register(key, src, type, expanded);
            } else if (expanded.gcTime !== undefined) {
                record.gcTime = Math.max(record.gcTime, expanded.gcTime);
            }

            if (record.snapshot.status === 'idle') {
                cancelEviction(record);
                if (expanded.lazy !== true) {
                    this._startLoad(record, expanded.decoders);
                }
            } else if (record.snapshot.status === 'loaded') {
                this._scheduleEviction(record);
            }
            return record.entry;
        } finally {
            this._acquiringDepth--;
        }
    }

    /**
     * Increments the active lease count for a cached entry and cancels any pending GC timer.
     */
    retain(key: string): void {
        const record = this._entries.get(key);
        if (!record) {
            return;
        }
        record.refCount++;
        cancelEviction(record);
    }

    /**
     * Decrements the active lease count for a cached entry and schedules eviction
     * after `gcTime` once `refCount` reaches `0`.
     */
    release(key: string): void {
        const record = this._entries.get(key);
        if (!record) {
            return;
        }
        if (record.refCount > 0) {
            record.refCount--;
        }
        this._scheduleEviction(record, record.gcTime);
    }

    /**
     * Returns an existing cached entry by canonical key, if present.
     */
    get(key: string): AssetEntry | undefined {
        return this._entries.get(key)?.entry;
    }

    /**
     * Returns whether an entry exists in the cache for the given canonical key.
     */
    has(key: string): boolean {
        return this._entries.has(key);
    }

    /**
     * Returns the current aggregate loading progress (`0..1`) across active loads.
     * Returns `1` when no assets are actively loading.
     */
    getProgress(): number {
        return this._progress;
    }

    /**
     * Subscribes to aggregate loading progress changes.
     */
    subscribeProgress(listener: () => void): () => void {
        this._progressListeners.add(listener);
        return () => {
            this._progressListeners.delete(listener);
        };
    }

    /**
     * Cancels all pending GC timers and detaches listeners.
     */
    dispose(): void {
        if (this._destroyed) {
            return;
        }
        this._destroyed = true;
        this._app.off('destroy', this.dispose, this);
        this._progressNotifyScheduled = false;
        for (const record of this._entries.values()) {
            cancelEviction(record);
            record.cleanupListeners();
            record.listeners.clear();
        }
        this._entries.clear();
        this._activeBatch.clear();
        this._progressListeners.clear();
        cacheByApp.delete(this._app);
    }

    private _register(key: string, src: AssetSource, type: string, expanded: AssetOptions): CacheRecord {
        const asset = createAsset(src, type, expanded);
        const listeners = new Set<() => void>();
        const record: CacheRecord = {
            listeners,
            gcTime: expanded.gcTime ?? DEFAULT_GC_TIME,
            refCount: 0,
            gcTimer: null,
            snapshot: { status: 'idle', progress: 0, asset: null, error: null },
            promise: Promise.resolve(asset),
            resolvePromise: null,
            rejectPromise: null,
            cleanupListeners: noop,
            entry: {
                key,
                asset,
                // A lazy entry keeps its identity when promoted to an eager load.
                get promise() {
                    return record.promise;
                },
                getStatus: () => record.snapshot,
                subscribe(listener) {
                    listeners.add(listener);
                    return () => {
                        listeners.delete(listener);
                    };
                }
            }
        };

        this._attachAssetListeners(record);
        this._entries.set(key, record);
        this._app.assets.add(asset);
        return record;
    }

    private _attachAssetListeners(record: CacheRecord): void {
        const { asset } = record.entry;

        const onProgress = (received: number, total = 1): void => {
            if (record.snapshot.status !== 'loading' && record.snapshot.status !== 'idle') {
                return;
            }
            if (!Number.isFinite(received) || !Number.isFinite(total) || total <= 0) {
                return;
            }
            const progress = Math.max(0, Math.min(1, received / total));
            if (record.snapshot.status === 'loading' && record.snapshot.progress === progress) {
                return;
            }
            this._trackLoad(record, progress);
            this._notifyEntry(record);
        };

        const onSettled = (): void => {
            record.resolvePromise = null;
            record.rejectPromise = null;
            this._notifyEntry(record);
            this._scheduleEviction(record);
        };

        const onLoad = (): void => {
            record.snapshot = { status: 'loaded', progress: 1, asset, error: null };
            if (record.resolvePromise) {
                record.resolvePromise(asset);
            } else {
                record.promise = Promise.resolve(asset);
            }
            onSettled();
        };

        const onError = (err: unknown): void => {
            const error = err ?? new Error(`Failed to load asset: ${asset.name}`);
            record.snapshot = { status: 'error', progress: record.snapshot.progress, asset: null, error };
            if (record.rejectPromise) {
                record.rejectPromise(error);
            } else {
                record.promise = Promise.reject(error);
                record.promise.catch(noop);
            }
            onSettled();
        };

        asset.on('progress', onProgress);
        asset.on('load', onLoad);
        asset.on('error', onError);

        record.cleanupListeners = () => {
            asset.off('progress', onProgress);
            asset.off('load', onLoad);
            asset.off('error', onError);
        };
    }

    private _trackLoad(record: CacheRecord, progress: number): void {
        // A registry listener can start loading during assets.add(), before acquire() returns.
        if (record.snapshot.status === 'idle') {
            record.promise = new Promise<Asset>((resolve, reject) => {
                record.resolvePromise = resolve;
                record.rejectPromise = reject;
            });
            // useAssetStatus may be the only observer. Keep the same rejection for React use().
            record.promise.catch(noop);
            this._activeBatch.add(record);
        }
        record.snapshot = { status: 'loading', progress, asset: null, error: null };
    }

    private _startLoad(record: CacheRecord, decoders: DecoderConfig | undefined): void {
        this._trackLoad(record, 0);
        ensureDecodersForType(record.entry.asset.type, decoders);
        this._app.assets.load(record.entry.asset);

        // If `app.assets.load` resolved/errored synchronously, handlers already updated progress.
        if (record.snapshot.status === 'loading') {
            this._recomputeProgress();
        }
    }

    private _canEvict(record: CacheRecord): boolean {
        // Suspended consumers cannot retain an in-flight asset until they commit.
        return (
            !this._destroyed &&
            record.refCount === 0 &&
            record.snapshot.status !== 'loading' &&
            Number.isFinite(record.gcTime)
        );
    }

    // Give Suspense time to commit even at gcTime=0. An explicit release uses the actual gcTime.
    private _scheduleEviction(record: CacheRecord, delay = record.gcTime > 0 ? record.gcTime : 50): void {
        cancelEviction(record);
        if (!this._canEvict(record)) {
            return;
        }
        const timeout = record.snapshot.status === 'error' ? 0 : delay;
        record.gcTimer = setTimeout(() => {
            record.gcTimer = null;
            if (!this._canEvict(record)) {
                return;
            }
            const { key, asset } = record.entry;
            this._entries.delete(key);
            this._activeBatch.delete(record);
            record.cleanupListeners();

            // Unload while the registry is still bound so PlayCanvas clears its resource cache.
            asset.unload();
            this._app.assets?.remove(asset);
            this._recomputeProgress();
        }, timeout);
    }

    private _notifyEntry(record: CacheRecord): void {
        for (const listener of Array.from(record.listeners)) {
            listener();
        }
        this._recomputeProgress();
    }

    private _recomputeProgress(): void {
        let sum = 0;
        let hasPending = false;
        for (const { snapshot } of this._activeBatch) {
            if (snapshot.status === 'loading') {
                hasPending = true;
                sum += snapshot.progress;
            } else {
                sum += 1;
            }
        }
        if (!hasPending) {
            this._activeBatch.clear();
        }
        const nextProgress = hasPending ? sum / this._activeBatch.size : 1;
        if (this._progress === nextProgress) {
            return;
        }
        this._progress = nextProgress;

        // Defer notifications from acquire() so siblings aren't updated during render.
        if (this._acquiringDepth === 0) {
            this._flushProgressNotifications();
        } else if (!this._progressNotifyScheduled) {
            this._progressNotifyScheduled = true;
            queueMicrotask(() => {
                this._progressNotifyScheduled = false;
                if (!this._destroyed) {
                    this._flushProgressNotifications();
                }
            });
        }
    }

    private _flushProgressNotifications(): void {
        const container = getContainerForApp(this._app);
        container?.store?.setState({ loadingProgress: this._progress });
        for (const listener of Array.from(this._progressListeners)) {
            listener();
        }
    }
}

const cacheByApp = new WeakMap<AppBase, AssetCache>();

/**
 * Returns the `AssetCache` associated with a PlayCanvas `AppBase` instance,
 * creating one lazily on first access.
 */
export function getAssetCache(app: AppBase): AssetCache {
    let cache = cacheByApp.get(app);
    if (!cache) {
        cache = new AssetCache(app);
        cacheByApp.set(app, cache);
    }
    return cache;
}

/**
 * Imperatively warms an asset into the per-app `AssetCache` with `gcTime: Infinity`.
 */
export function preloadAsset(app: AppBase, src: AssetSource, type: string, options?: AssetOptions): Promise<Asset> {
    const cache = getAssetCache(app);
    const entry = cache.acquire(src, type, {
        ...options,
        lazy: false,
        gcTime: Infinity
    });
    return entry.promise;
}
