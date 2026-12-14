import {
    AnimClipHandler,
    AnimComponentSystem,
    AnimStateGraphHandler,
    AnimationComponentSystem,
    AnimationHandler,
    AppOptions,
    AudioHandler,
    AudioListenerComponentSystem,
    BatchManager,
    BinaryHandler,
    ButtonComponentSystem,
    CameraComponentSystem,
    CollisionComponentSystem,
    ContainerHandler,
    CssHandler,
    CubemapHandler,
    ElementComponentSystem,
    ElementInput,
    FolderHandler,
    FontHandler,
    GSplatComponentSystem,
    GSplatHandler,
    HierarchyHandler,
    HtmlHandler,
    JointComponentSystem,
    JsonHandler,
    LayoutChildComponentSystem,
    LayoutGroupComponentSystem,
    LightComponentSystem,
    Lightmapper,
    MaterialHandler,
    ModelComponentSystem,
    ModelHandler,
    ParticleSystemComponentSystem,
    RenderComponentSystem,
    RenderHandler,
    RigidBodyComponentSystem,
    SceneHandler,
    ScreenComponentSystem,
    ScriptComponentSystem,
    ScriptHandler,
    ScrollViewComponentSystem,
    ScrollbarComponentSystem,
    ShaderHandler,
    SoundComponentSystem,
    SoundManager,
    SpriteComponentSystem,
    SpriteHandler,
    TemplateHandler,
    TextHandler,
    TextureAtlasHandler,
    TextureHandler,
    XrManager,
    ZoneComponentSystem
} from 'playcanvas';
import type { ResourceHandler } from 'playcanvas';

import type { ComponentSystemConstructor, ComposedPreset, Preset, ResourceHandlerConstructor } from './types.ts';

/**
 * Canonical PlayCanvas AppBase component system update order.
 * Systems execute `update` listeners in registration order, so e.g. `sound` / `audiolistener`
 * must always follow `script`.
 */
export const CANONICAL_SYSTEM_ORDER: readonly string[] = [
    'rigidbody',
    'joint',
    'animation',
    'anim',
    'model',
    'render',
    'camera',
    'light',
    'script',
    'sound',
    'audiolistener',
    'particlesystem',
    'screen',
    'element',
    'button',
    'scrollview',
    'scrollbar',
    'sprite',
    'layoutgroup',
    'layoutchild',
    'gsplat'
] as const;

/**
 * Pure string-keyed fallback rank table (zero PlayCanvas constructor references!) so
 * tree-shaking `splatPreset` + `composePresets` + `buildAppOptions` never retains unused systems.
 */
const SYSTEM_RANK_BY_NAME: Record<string, number> = {
    RigidBodyComponentSystem: 0,
    CollisionComponentSystem: 0.5,
    JointComponentSystem: 1,
    AnimationComponentSystem: 2,
    AnimComponentSystem: 3,
    ModelComponentSystem: 4,
    RenderComponentSystem: 5,
    CameraComponentSystem: 6,
    LightComponentSystem: 7,
    ScriptComponentSystem: 8,
    SoundComponentSystem: 9,
    AudioListenerComponentSystem: 10,
    ParticleSystemComponentSystem: 11,
    ScreenComponentSystem: 12,
    ElementComponentSystem: 13,
    ButtonComponentSystem: 14,
    ScrollViewComponentSystem: 15,
    ScrollbarComponentSystem: 16,
    SpriteComponentSystem: 17,
    LayoutGroupComponentSystem: 18,
    LayoutChildComponentSystem: 19,
    ZoneComponentSystem: 19.5,
    GSplatComponentSystem: 20
};

const SYSTEM_TO_PRESET: Record<string, string> = {
    gsplat: 'splatPreset',
    camera: 'standard3dPreset',
    light: 'standard3dPreset',
    render: 'standard3dPreset',
    anim: 'standard3dPreset',
    script: 'standard3dPreset',
    screen: 'uiPreset',
    element: 'uiPreset',
    button: 'uiPreset',
    layoutgroup: 'uiPreset',
    layoutchild: 'uiPreset',
    scrollview: 'uiPreset',
    scrollbar: 'uiPreset',
    sprite: 'uiPreset',
    rigidbody: 'physicsPreset',
    collision: 'physicsPreset',
    joint: 'physicsPreset',
    sound: 'audioPreset',
    audiolistener: 'audioPreset',
    particlesystem: 'fullPreset',
    model: 'fullPreset',
    animation: 'fullPreset',
    zone: 'fullPreset'
};

/**
 * Lean preset for Gaussian Splat viewers (Camera, GSplat, Script + matching handlers).
 */
export const splatPreset: Preset = /* @__PURE__ */ Object.freeze<Preset>({
    name: 'splatPreset',
    componentSystems: [CameraComponentSystem, ScriptComponentSystem, GSplatComponentSystem],
    systemRanks: [
        [CameraComponentSystem, 6],
        [ScriptComponentSystem, 8],
        [GSplatComponentSystem, 20]
    ],
    resourceHandlers: [GSplatHandler, TextureHandler, ContainerHandler]
});

/**
 * Standard 3D scene preset (Camera, Light, Render, Anim, Script + core 3D handlers).
 */
export const standard3dPreset: Preset = /* @__PURE__ */ Object.freeze<Preset>({
    name: 'standard3dPreset',
    componentSystems: [
        AnimComponentSystem,
        RenderComponentSystem,
        CameraComponentSystem,
        LightComponentSystem,
        ScriptComponentSystem
    ],
    systemRanks: [
        [AnimComponentSystem, 3],
        [RenderComponentSystem, 5],
        [CameraComponentSystem, 6],
        [LightComponentSystem, 7],
        [ScriptComponentSystem, 8]
    ],
    resourceHandlers: [ContainerHandler, TextureHandler, MaterialHandler, AnimClipHandler, AnimStateGraphHandler]
});

/**
 * 2D/3D UI & Sprite preset (Screen, Element, Button, Layout*, Scroll*, Sprite + ElementInput).
 */
export const uiPreset: Preset = /* @__PURE__ */ Object.freeze<Preset>({
    name: 'uiPreset',
    componentSystems: [
        ScreenComponentSystem,
        ElementComponentSystem,
        ButtonComponentSystem,
        ScrollViewComponentSystem,
        ScrollbarComponentSystem,
        SpriteComponentSystem,
        LayoutGroupComponentSystem,
        LayoutChildComponentSystem
    ],
    systemRanks: [
        [ScreenComponentSystem, 12],
        [ElementComponentSystem, 13],
        [ButtonComponentSystem, 14],
        [ScrollViewComponentSystem, 15],
        [ScrollbarComponentSystem, 16],
        [SpriteComponentSystem, 17],
        [LayoutGroupComponentSystem, 18],
        [LayoutChildComponentSystem, 19]
    ],
    resourceHandlers: [FontHandler, TextureAtlasHandler, SpriteHandler],
    needsElementInput: true,
    elementInputFactory: (canvas: Element) => new ElementInput(canvas),
    xr: XrManager,
    lightmapper: Lightmapper,
    batcher: BatchManager
});

/**
 * Physics preset (RigidBody, Collision, Joint).
 */
export const physicsPreset: Preset = /* @__PURE__ */ Object.freeze<Preset>({
    name: 'physicsPreset',
    componentSystems: [RigidBodyComponentSystem, CollisionComponentSystem, JointComponentSystem],
    systemRanks: [
        [RigidBodyComponentSystem, 0],
        [CollisionComponentSystem, 0.5],
        [JointComponentSystem, 1]
    ],
    resourceHandlers: []
});

/**
 * Spatial & non-positional audio preset (Sound, AudioListener + SoundManager + AudioHandler).
 */
export const audioPreset: Preset = /* @__PURE__ */ Object.freeze<Preset>({
    name: 'audioPreset',
    componentSystems: [SoundComponentSystem, AudioListenerComponentSystem],
    systemRanks: [
        [SoundComponentSystem, 9],
        [AudioListenerComponentSystem, 10]
    ],
    resourceHandlers: [AudioHandler],
    needsSoundManager: true,
    soundManagerFactory: () => new SoundManager()
});

/**
 * Batteries-included preset used by `<Application>` (canonical system update order,
 * keeping WebGPU, XR, and Ammo physics opt-in/lazy).
 */
export const fullPreset: Preset = /* @__PURE__ */ Object.freeze<Preset>({
    name: 'fullPreset',
    componentSystems: [
        RigidBodyComponentSystem,
        CollisionComponentSystem,
        JointComponentSystem,
        AnimationComponentSystem,
        AnimComponentSystem,
        ModelComponentSystem,
        RenderComponentSystem,
        CameraComponentSystem,
        LightComponentSystem,
        ScriptComponentSystem,
        SoundComponentSystem,
        AudioListenerComponentSystem,
        ParticleSystemComponentSystem,
        ScreenComponentSystem,
        ElementComponentSystem,
        ButtonComponentSystem,
        ScrollViewComponentSystem,
        ScrollbarComponentSystem,
        SpriteComponentSystem,
        LayoutGroupComponentSystem,
        LayoutChildComponentSystem,
        ZoneComponentSystem,
        GSplatComponentSystem
    ],
    systemRanks: [
        [RigidBodyComponentSystem, 0],
        [CollisionComponentSystem, 0.5],
        [JointComponentSystem, 1],
        [AnimationComponentSystem, 2],
        [AnimComponentSystem, 3],
        [ModelComponentSystem, 4],
        [RenderComponentSystem, 5],
        [CameraComponentSystem, 6],
        [LightComponentSystem, 7],
        [ScriptComponentSystem, 8],
        [SoundComponentSystem, 9],
        [AudioListenerComponentSystem, 10],
        [ParticleSystemComponentSystem, 11],
        [ScreenComponentSystem, 12],
        [ElementComponentSystem, 13],
        [ButtonComponentSystem, 14],
        [ScrollViewComponentSystem, 15],
        [ScrollbarComponentSystem, 16],
        [SpriteComponentSystem, 17],
        [LayoutGroupComponentSystem, 18],
        [LayoutChildComponentSystem, 19],
        [ZoneComponentSystem, 19.5],
        [GSplatComponentSystem, 20]
    ],
    resourceHandlers: [
        RenderHandler,
        AnimationHandler,
        AnimClipHandler,
        AnimStateGraphHandler,
        ModelHandler,
        MaterialHandler,
        TextureHandler,
        TextHandler,
        JsonHandler,
        AudioHandler,
        ScriptHandler,
        SceneHandler,
        CubemapHandler,
        HtmlHandler,
        CssHandler,
        ShaderHandler,
        HierarchyHandler,
        FolderHandler,
        FontHandler,
        BinaryHandler,
        TextureAtlasHandler,
        SpriteHandler,
        TemplateHandler,
        ContainerHandler,
        GSplatHandler
    ],
    needsSoundManager: true,
    soundManagerFactory: () => new SoundManager(),
    needsElementInput: true,
    elementInputFactory: (canvas: Element) => new ElementInput(canvas),
    xr: XrManager,
    lightmapper: Lightmapper,
    batcher: BatchManager
});

/**
 * Composes presets without referencing any concrete PlayCanvas ComponentSystem constructors
 * directly, preserving full bundler tree-shaking for lean presets such as `splatPreset`.
 */
export function composePresets(...presets: Preset[]): ComposedPreset {
    const systemOrder = new Map<ComponentSystemConstructor, number>();
    const explicitRanks = new Map<ComponentSystemConstructor, number>();
    const handlerSet = new Set<ResourceHandlerConstructor>();
    const configureCallbacks: ComposedPreset['configureCallbacks'] = [];

    let needsSoundManager = false;
    let needsElementInput = false;
    let soundManagerFactory: ComposedPreset['soundManagerFactory'];
    let elementInputFactory: ComposedPreset['elementInputFactory'];
    let xr: ComposedPreset['xr'];
    let lightmapper: ComposedPreset['lightmapper'];
    let batcher: ComposedPreset['batcher'];
    let declarationIndex = 0;

    for (let i = 0; i < presets.length; i++) {
        const preset = presets[i];
        if (!preset) {
            continue;
        }

        if (preset.systemRanks) {
            for (let j = 0; j < preset.systemRanks.length; j++) {
                const [sys, rank] = preset.systemRanks[j];
                explicitRanks.set(sys, rank);
            }
        }

        if (preset.componentSystems) {
            for (let j = 0; j < preset.componentSystems.length; j++) {
                const sys = preset.componentSystems[j];
                if (!systemOrder.has(sys)) {
                    systemOrder.set(sys, declarationIndex++);
                }
            }
        }

        if (preset.resourceHandlers) {
            for (let j = 0; j < preset.resourceHandlers.length; j++) {
                handlerSet.add(preset.resourceHandlers[j]);
            }
        }

        if (preset.needsSoundManager) {
            needsSoundManager = true;
        }
        if (preset.soundManagerFactory && !soundManagerFactory) {
            soundManagerFactory = preset.soundManagerFactory;
        }

        if (preset.needsElementInput) {
            needsElementInput = true;
        }
        if (preset.elementInputFactory && !elementInputFactory) {
            elementInputFactory = preset.elementInputFactory;
        }
        if (preset.xr && !xr) {
            xr = preset.xr;
        }
        if (preset.lightmapper && !lightmapper) {
            lightmapper = preset.lightmapper;
        }
        if (preset.batcher && !batcher) {
            batcher = preset.batcher;
        }

        if (preset.configure) {
            configureCallbacks.push(preset.configure);
        }
    }

    const getRank = (ctor: ComponentSystemConstructor): number | undefined => {
        const explicit = explicitRanks.get(ctor);
        if (explicit !== undefined) return explicit;
        return SYSTEM_RANK_BY_NAME[ctor.name];
    };

    const componentSystems = Array.from(systemOrder.keys());
    componentSystems.sort((a, b) => {
        const rankA = getRank(a);
        const rankB = getRank(b);
        if (rankA !== undefined && rankB !== undefined) {
            return rankA - rankB;
        }
        if (rankA !== undefined) {
            return -1;
        }
        if (rankB !== undefined) {
            return 1;
        }
        return (systemOrder.get(a) ?? 0) - (systemOrder.get(b) ?? 0);
    });

    const resourceHandlers = Array.from(handlerSet);

    return {
        componentSystems,
        resourceHandlers,
        needsSoundManager,
        needsElementInput,
        soundManagerFactory,
        elementInputFactory,
        xr,
        lightmapper,
        batcher,
        configureCallbacks
    };
}

export function buildAppOptions(
    presets: Preset | readonly Preset[],
    overrides?: Partial<AppOptions>,
    canvas?: Element | null
): AppOptions {
    const presetList = Array.isArray(presets) ? presets : [presets];
    const composed = composePresets(...presetList);

    const options = new AppOptions();
    options.componentSystems = composed.componentSystems as AppOptions['componentSystems'];
    options.resourceHandlers = composed.resourceHandlers as unknown as (typeof ResourceHandler)[];

    if (overrides) {
        const target = options as unknown as Record<string, unknown>;
        for (const [key, value] of Object.entries(overrides)) {
            if (value !== undefined) {
                target[key] = value;
            }
        }
    }

    if (composed.needsSoundManager && !options.soundManager && composed.soundManagerFactory) {
        options.soundManager = composed.soundManagerFactory();
    }

    const targetCanvas = canvas ?? overrides?.graphicsDevice?.canvas ?? null;
    if (
        composed.needsElementInput &&
        !options.elementInput &&
        composed.elementInputFactory &&
        targetCanvas &&
        typeof window !== 'undefined' &&
        typeof targetCanvas.addEventListener === 'function'
    ) {
        options.elementInput = composed.elementInputFactory(targetCanvas);
    }

    if (composed.xr && !options.xr) {
        options.xr = composed.xr;
    }
    if (composed.lightmapper && !options.lightmapper) {
        options.lightmapper = composed.lightmapper;
    }
    if (composed.batcher && !options.batchManager) {
        options.batchManager = composed.batcher;
    }

    return options;
}

export function getRecommendedPresetForSystem(systemId: string): string {
    return SYSTEM_TO_PRESET[systemId] ?? 'fullPreset';
}
