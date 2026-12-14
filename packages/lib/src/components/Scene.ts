import { Asset, EnvLighting, Quat, TEXTURETYPE_RGBE, TEXTURETYPE_RGBP, Vec3 } from 'playcanvas';
import type * as pc from 'playcanvas';
import { createElement } from 'react';
import type { ReactNode, Ref } from 'react';

import { applyInitialProps, applyPropUpdate, restoreAllDefaults } from '../props/apply.ts';
import { IS_DEV, warnOnce } from '../props/env.ts';
import { propValuesEqual } from '../props/equality.ts';
import { cloneSnapshotValue, coerceQuatInto } from '../props/math.ts';
import { HOST_SINGLETON, HOST_SUBITEM } from '../reconciler/host-types.ts';
import type { SubItemAdapter, SubItemNode } from '../reconciler/host-types.ts';
import { getDeviceTracker } from '../runtime/device-tracker.ts';
import type {
    ColorInput,
    MergeOverride,
    PlayCanvasWritableProps,
    Prettify,
    QuatInput,
    TextureInput,
    Vec3Input
} from '../types/props.ts';

type SceneOmitKeys =
    | 'root'
    | 'renderer'
    | 'device'
    | 'immediate'
    | 'fogColor'
    | 'fogEnd'
    | 'fogStart'
    | 'fogDensity'
    | 'skyboxPrefiltered128'
    | 'skyboxPrefiltered64'
    | 'skyboxPrefiltered32'
    | 'skyboxPrefiltered16'
    | 'skyboxPrefiltered8'
    | 'skyboxPrefiltered4';

export type SceneProps = Prettify<
    MergeOverride<
        PlayCanvasWritableProps<pc.Scene, SceneOmitKeys>,
        {
            envAtlas?: TextureInput;
            skybox?: TextureInput;
            skyboxRotation?: QuatInput | Vec3Input;
        }
    > & {
        ref?: Ref<pc.Scene>;
        children?: ReactNode;
    }
>;

export type SkyType = 'infinite' | 'box' | 'dome';

export interface SkyProps {
    type?: SkyType;
    center?: Vec3Input;
    scale?: Vec3Input | number;
    position?: Vec3Input;
    rotation?: Vec3Input;
    depthWrite?: boolean;
    fisheye?: number;
    enabled?: boolean;
    ref?: Ref<pc.Sky>;
}

export type FogType = 'none' | 'linear' | 'exp' | 'exp2';

export interface FogProps {
    type?: FogType;
    color?: ColorInput;
    density?: number;
    start?: number;
    end?: number;
    ref?: Ref<pc.FogParams>;
}

export type EnvironmentEncoding = 'rgbe' | 'rgbp';

export interface EnvironmentProps {
    envAtlas?: TextureInput;
    skybox?: TextureInput;
    /** Equirectangular HDR texture or Asset (spec name `src`). */
    src?: TextureInput;
    /** Alias for `src`. */
    source?: TextureInput;
    encoding?: EnvironmentEncoding;
    lighting?: boolean;
    showSkybox?: boolean;
    skyboxIntensity?: number;
    skyboxMip?: number;
    skyboxRotation?: Vec3Input | QuatInput;
    skyboxLuminance?: number;
    exposure?: number;
    ref?: Ref<pc.Scene>;
}

function unwrapTexture(input: TextureInput | undefined): pc.Texture | null | undefined {
    if (input === undefined) {
        return undefined;
    }
    if (input === null) {
        return null;
    }
    if (input instanceof Asset) {
        return (input.resource as pc.Texture | null | undefined) ?? null;
    }
    return input;
}

function normalizeSkyboxRotationProp(value: QuatInput | Vec3Input): unknown {
    if (value instanceof Vec3) {
        return [value.x, value.y, value.z];
    }
    return value;
}

function coerceSkyboxRotation(value: unknown, out: Quat): boolean {
    if (value instanceof Vec3) {
        out.setFromEulerAngles(value.x, value.y, value.z);
        return true;
    }
    return coerceQuatInto(value, out);
}

/**
 * Configures writable properties on `app.scene` (exposure, ambient lighting,
 * skybox settings, layers, etc.), snapshotting original values and restoring
 * them automatically on prop removal or unmount.
 */
export function Scene({ envAtlas, skybox, skyboxRotation, ref, children, ...rest }: SceneProps) {
    const props: Record<string, unknown> = { ...rest, __slot: 'scene', ref };
    if (envAtlas !== undefined) {
        props.envAtlas = unwrapTexture(envAtlas);
    }
    if (skybox !== undefined) {
        props.skybox = unwrapTexture(skybox);
    }
    if (skyboxRotation !== undefined) {
        props.skyboxRotation = normalizeSkyboxRotationProp(skyboxRotation);
    }
    return createElement(HOST_SINGLETON as never, props as never, children);
}
Scene.displayName = 'PlayCanvas(Scene)';

const SKY_NODE_ADAPTER: SubItemAdapter<pc.Sky, pc.GraphNode> = {
    attach(sky, props, node) {
        const skyNode = sky.node;
        applyInitialProps(node, skyNode, props);
        return skyNode;
    },
    update(_skyNode, _sky, prevProps, nextProps, node) {
        return applyPropUpdate(node, prevProps, nextProps);
    },
    detach(_skyNode, _sky, node) {
        restoreAllDefaults(node);
    }
};

/**
 * Configures `app.scene.sky` and maps `position`, `rotation`, and `scale` onto
 * `app.scene.sky.node`. Snapshots original values on both `sky` and `sky.node`
 * and restores them cleanly on prop removal or unmount.
 */
export function Sky({ position, rotation, scale, ref, ...skyProps }: SkyProps) {
    const transformProps: Record<string, unknown> = {
        __descriptorKey: 'entity',
        __adapter: SKY_NODE_ADAPTER
    };
    if (position !== undefined) {
        transformProps.position = position;
    }
    if (rotation !== undefined) {
        transformProps.rotation = rotation;
    }
    if (scale !== undefined) {
        transformProps.scale = scale;
    }

    return createElement(
        HOST_SINGLETON as never,
        { ...skyProps, __slot: 'sky', ref } as never,
        createElement(HOST_SUBITEM as never, transformProps as never)
    );
}
Sky.displayName = 'PlayCanvas(Sky)';

/**
 * Configures `app.scene.fog`, snapshotting original fog parameters and
 * restoring them automatically on prop removal or unmount.
 */
export function Fog({ ref, ...props }: FogProps) {
    return createElement(HOST_SINGLETON as never, { ...props, __slot: 'fog', ref } as never);
}
Fog.displayName = 'PlayCanvas(Fog)';

type EnvironmentSceneKey =
    'envAtlas' | 'skybox' | 'skyboxIntensity' | 'skyboxMip' | 'skyboxRotation' | 'skyboxLuminance' | 'exposure';

const ENVIRONMENT_SCALAR_KEYS = ['skyboxIntensity', 'skyboxMip', 'skyboxLuminance', 'exposure'] as const;

interface EnvironmentState {
    sceneDefaults: Map<EnvironmentSceneKey, unknown>;
    hasSkyEnabledDefault: boolean;
    skyEnabledDefault: boolean;
    sourceTex: pc.Texture | null;
    encoding: EnvironmentEncoding | undefined;
    generatedSkybox: pc.Texture | null;
    untrackSkybox: (() => void) | null;
    generatedEnvAtlas: pc.Texture | null;
    untrackEnvAtlas: (() => void) | null;
    scratchQuat: Quat;
    owner: SubItemNode;
}

// Portals have their own containers but share the underlying scene.
const environmentStates = new WeakMap<pc.Scene, EnvironmentState>();

function snapshotSceneProp(state: EnvironmentState, scene: pc.Scene, key: EnvironmentSceneKey): void {
    if (state.sceneDefaults.has(key)) {
        return;
    }
    const raw = (scene as unknown as Record<string, unknown>)[key];
    state.sceneDefaults.set(key, cloneSnapshotValue(raw));
}

function restoreSceneProp(state: EnvironmentState, scene: pc.Scene, key: EnvironmentSceneKey): boolean {
    if (!state.sceneDefaults.has(key)) {
        return false;
    }
    const original = state.sceneDefaults.get(key);
    state.sceneDefaults.delete(key);
    if (key === 'skyboxRotation') {
        if (original instanceof Quat) {
            scene.skyboxRotation = original.clone();
        }
    } else {
        (scene as unknown as Record<string, unknown>)[key] = original;
    }
    return true;
}

function destroyGeneratedSkybox(state: EnvironmentState, scene: pc.Scene): void {
    const tex = state.generatedSkybox;
    if (tex === null) {
        return;
    }
    state.generatedSkybox = null;
    const untrack = state.untrackSkybox;
    state.untrackSkybox = null;
    if (scene.skybox === tex) {
        scene.skybox = null;
    }
    untrack?.();
    tex.destroy();
}

function destroyGeneratedEnvAtlas(state: EnvironmentState, scene: pc.Scene): void {
    const tex = state.generatedEnvAtlas;
    if (tex === null) {
        return;
    }
    state.generatedEnvAtlas = null;
    const untrack = state.untrackEnvAtlas;
    state.untrackEnvAtlas = null;
    if (scene.envAtlas === tex) {
        scene.envAtlas = null;
    }
    untrack?.();
    tex.destroy();
}

function withSourceEncoding<R>(sourceTex: pc.Texture, encoding: EnvironmentEncoding | undefined, fn: () => R): R {
    if (encoding === undefined) {
        return fn();
    }
    const targetType = encoding === 'rgbe' ? TEXTURETYPE_RGBE : TEXTURETYPE_RGBP;
    const prevType = sourceTex.type;
    if (prevType === targetType) {
        return fn();
    }
    sourceTex.type = targetType;
    try {
        return fn();
    } finally {
        sourceTex.type = prevType;
    }
}

function getEnvSourceInput(props: Record<string, unknown>): TextureInput | undefined {
    return (props.src !== undefined ? props.src : props.source) as TextureInput | undefined;
}

function syncEnvironment(
    state: EnvironmentState,
    app: pc.AppBase,
    prevProps: Record<string, unknown> | null,
    nextProps: Record<string, unknown>
): boolean {
    const scene = app.scene;
    const isInitial = prevProps === null;
    let mutated = false;

    const prevSourceInput = prevProps ? getEnvSourceInput(prevProps) : undefined;
    const nextSourceInput = getEnvSourceInput(nextProps);

    const explicitEnvAtlas = unwrapTexture(nextProps.envAtlas as TextureInput | undefined);
    const explicitSkybox = unwrapTexture(nextProps.skybox as TextureInput | undefined);
    const sourceTex = unwrapTexture(nextSourceInput) ?? null;
    const encoding = nextProps.encoding as EnvironmentEncoding | undefined;
    const wantLighting = nextProps.lighting !== false;
    const wantSkybox = nextProps.showSkybox !== false;

    const needGenSkybox = sourceTex !== null && explicitSkybox === undefined && wantSkybox;
    const needGenEnvAtlas = sourceTex !== null && explicitEnvAtlas === undefined && wantLighting;
    const sourceChanged = state.sourceTex !== sourceTex || state.encoding !== encoding;
    let generatedChanged = false;

    if (sourceChanged || !needGenSkybox) {
        if (state.generatedSkybox !== null) {
            destroyGeneratedSkybox(state, scene);
            mutated = true;
            generatedChanged = true;
        }
    }
    if (sourceChanged || !needGenEnvAtlas) {
        if (state.generatedEnvAtlas !== null) {
            destroyGeneratedEnvAtlas(state, scene);
            mutated = true;
            generatedChanged = true;
        }
    }

    state.sourceTex = sourceTex;
    state.encoding = encoding;

    if (
        sourceTex !== null &&
        ((needGenSkybox && state.generatedSkybox === null) || (needGenEnvAtlas && state.generatedEnvAtlas === null))
    ) {
        const tracker = getDeviceTracker(app);
        withSourceEncoding(sourceTex, encoding, () => {
            if (needGenSkybox && state.generatedSkybox === null) {
                const size = !sourceTex.cubemap && sourceTex.width < 4 ? 1 : undefined;
                const skyCube = EnvLighting.generateSkyboxCubemap(sourceTex, size);
                state.generatedSkybox = skyCube;
                state.untrackSkybox = tracker.track(skyCube);
                mutated = true;
                generatedChanged = true;
            }
            if (needGenEnvAtlas && state.generatedEnvAtlas === null) {
                const lightingSource = EnvLighting.generateLightingSource(sourceTex);
                let atlas: pc.Texture;
                try {
                    atlas = EnvLighting.generateAtlas(lightingSource);
                } finally {
                    lightingSource.destroy();
                }
                state.generatedEnvAtlas = atlas;
                state.untrackEnvAtlas = tracker.track(atlas);
                mutated = true;
                generatedChanged = true;
            }
        });
    }

    // Apply or restore envAtlas ONLY when relevant props changed (never diff against live app.scene!)
    const envAtlasPropChanged =
        isInitial ||
        generatedChanged ||
        !propValuesEqual(prevProps.envAtlas, nextProps.envAtlas) ||
        !propValuesEqual(prevSourceInput, nextSourceInput) ||
        prevProps.lighting !== nextProps.lighting;
    if (envAtlasPropChanged) {
        const controlsEnvAtlas =
            nextProps.envAtlas !== undefined || nextSourceInput !== undefined || nextProps.lighting === false;
        if (controlsEnvAtlas) {
            const nextEnvAtlas = wantLighting
                ? explicitEnvAtlas !== undefined
                    ? explicitEnvAtlas
                    : state.generatedEnvAtlas
                : null;
            snapshotSceneProp(state, scene, 'envAtlas');
            scene.envAtlas = nextEnvAtlas;
            mutated = true;
        } else if (restoreSceneProp(state, scene, 'envAtlas')) {
            mutated = true;
        }
    }

    // Apply or restore skybox ONLY when relevant props changed
    const skyboxPropChanged =
        isInitial ||
        generatedChanged ||
        !propValuesEqual(prevProps.skybox, nextProps.skybox) ||
        !propValuesEqual(prevSourceInput, nextSourceInput) ||
        prevProps.showSkybox !== nextProps.showSkybox;
    if (skyboxPropChanged) {
        const controlsSkybox =
            nextProps.skybox !== undefined || nextSourceInput !== undefined || nextProps.showSkybox === false;
        if (controlsSkybox) {
            const nextSkybox = wantSkybox
                ? explicitSkybox !== undefined
                    ? explicitSkybox
                    : state.generatedSkybox
                : null;
            snapshotSceneProp(state, scene, 'skybox');
            scene.skybox = nextSkybox;
            mutated = true;
        } else if (restoreSceneProp(state, scene, 'skybox')) {
            mutated = true;
        }
    }

    // Apply or restore sky visibility ONLY when showSkybox prop changed
    if (isInitial ? nextProps.showSkybox !== undefined : prevProps.showSkybox !== nextProps.showSkybox) {
        if (nextProps.showSkybox !== undefined) {
            if (!state.hasSkyEnabledDefault) {
                state.hasSkyEnabledDefault = true;
                state.skyEnabledDefault = scene.sky.enabled;
            }
            scene.sky.enabled = Boolean(nextProps.showSkybox);
            mutated = true;
        } else if (state.hasSkyEnabledDefault) {
            state.hasSkyEnabledDefault = false;
            scene.sky.enabled = state.skyEnabledDefault;
            mutated = true;
        }
    }

    // Scalar scene lighting/skybox tuning properties — diff prevProps vs nextProps ONLY
    const sceneRecord = scene as unknown as Record<string, unknown>;
    for (let i = 0; i < ENVIRONMENT_SCALAR_KEYS.length; i++) {
        const key = ENVIRONMENT_SCALAR_KEYS[i];
        const prevVal = prevProps?.[key];
        const nextVal = nextProps[key];
        if (isInitial ? nextVal === undefined : propValuesEqual(prevVal, nextVal)) {
            continue;
        }
        if (nextVal !== undefined) {
            snapshotSceneProp(state, scene, key);
            sceneRecord[key] = nextVal;
            mutated = true;
        } else if (restoreSceneProp(state, scene, key)) {
            mutated = true;
        }
    }

    // Skybox rotation (Vec3 Euler degrees or Quat) — diff prevProps vs nextProps ONLY, zero-alloc Quat scratch
    const prevRot = prevProps?.skyboxRotation;
    const nextRot = nextProps.skyboxRotation;
    if (isInitial ? nextRot !== undefined : !propValuesEqual(prevRot, nextRot)) {
        if (nextRot !== undefined) {
            snapshotSceneProp(state, scene, 'skyboxRotation');
            if (coerceSkyboxRotation(nextRot, state.scratchQuat)) {
                scene.skyboxRotation = state.scratchQuat;
                mutated = true;
            }
        } else if (restoreSceneProp(state, scene, 'skyboxRotation')) {
            mutated = true;
        }
    }

    return mutated;
}

const ENVIRONMENT_ADAPTER: SubItemAdapter<unknown, pc.Scene | null> = {
    attach(_parent, props, node) {
        const app = node.container?.app;
        if (!app) return null;
        if (environmentStates.has(app.scene)) {
            if (IS_DEV) {
                warnOnce(
                    'duplicate-singleton:environment',
                    '@playcanvas/react: Duplicate <Environment> mounted on the same PlayCanvas scene. ' +
                        'Only one <Environment> per scene is allowed; the duplicate will be ignored.'
                );
            }
            return app.scene;
        }
        const state: EnvironmentState = {
            sceneDefaults: new Map(),
            hasSkyEnabledDefault: false,
            skyEnabledDefault: true,
            sourceTex: null,
            encoding: undefined,
            generatedSkybox: null,
            untrackSkybox: null,
            generatedEnvAtlas: null,
            untrackEnvAtlas: null,
            scratchQuat: new Quat(),
            owner: node
        };
        environmentStates.set(app.scene, state);
        syncEnvironment(state, app, null, props);
        return app.scene;
    },
    update(scene, _parent, prevProps, nextProps, node) {
        const app = node.container?.app;
        if (!app || !scene) return false;
        const state = environmentStates.get(scene);
        return state?.owner === node && syncEnvironment(state, app, prevProps, nextProps);
    },
    detach(scene, _parent, node) {
        if (!scene) return;
        const state = environmentStates.get(scene);
        if (state?.owner !== node) return;
        environmentStates.delete(scene);

        // Restore original scene properties before tearing down generated textures
        restoreSceneProp(state, scene, 'envAtlas');
        restoreSceneProp(state, scene, 'skybox');
        for (let i = 0; i < ENVIRONMENT_SCALAR_KEYS.length; i++) {
            restoreSceneProp(state, scene, ENVIRONMENT_SCALAR_KEYS[i]);
        }
        restoreSceneProp(state, scene, 'skyboxRotation');
        if (state.hasSkyEnabledDefault) {
            state.hasSkyEnabledDefault = false;
            scene.sky.enabled = state.skyEnabledDefault;
        }

        destroyGeneratedSkybox(state, scene);
        destroyGeneratedEnvAtlas(state, scene);
    }
};

/**
 * Configures image-based lighting and skybox environment on `app.scene`.
 * Accepts prefiltered `envAtlas` / `skybox` textures or an equirectangular HDR
 * `src` / `source` (generating and tracking `EnvLighting` GPU textures automatically),
 * and can be mounted alongside `<Scene>` without colliding on singleton slots.
 */
export function Environment({ ref, ...props }: EnvironmentProps) {
    return createElement(
        HOST_SUBITEM as never,
        {
            ...props,
            __descriptorKey: 'environment',
            __adapter: ENVIRONMENT_ADAPTER,
            ref
        } as never
    );
}
