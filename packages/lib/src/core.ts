// Root & Reconciler
export { createPortal, createRoot, flushSync, getContainerForApp } from './reconciler/create-root.ts';
export type { CreateRootOptions, RootCaughtErrorInfo, RootErrorInfo } from './reconciler/create-root.ts';

export {
    HOST_COMPONENT,
    HOST_ENTITY,
    HOST_RESOURCE,
    HOST_SCRIPT,
    HOST_SINGLETON,
    HOST_SUBITEM,
    POINTER_EVENT_KEYS
} from './reconciler/host-types.ts';
export type {
    ActivatableNode,
    ComponentNode,
    EntityNode,
    EventSlot,
    HostNode,
    HostType,
    PhysicsQueueLike,
    PlayCanvasRoot,
    PointerEventKey,
    PointerRegistryLike,
    RenderContainer,
    ResourceNode,
    ScriptClassConstructor,
    ScriptNode,
    SingletonNode,
    SingletonSlot,
    SubItemAdapter,
    SubItemNode
} from './reconciler/host-types.ts';

// Lean zero-react-dom canvas root
export { AppBase } from './dom/AppBase.tsx';
export type { AppBaseProps } from './dom/AppBase.tsx';
export { BridgeHost, IdentityBridge, useBridge } from './dom/bridge.tsx';
export type { BridgeComponent, ContextBridgeOption } from './dom/bridge.tsx';

// Scene Graph & ECS Components
export { Entity } from './components/Entity.ts';
export { Model, Node, Nodes } from './components/Model.ts';
export type {
    MaterialOverrides,
    ModelProps,
    NodeMatch,
    NodeProps,
    NodeTargetProps,
    NodesProps
} from './components/Model.ts';
export {
    AudioListener,
    Button,
    Camera,
    Collision,
    Element,
    GSplat,
    Joint,
    LayoutChild,
    LayoutGroup,
    Light,
    ParticleSystem,
    Render,
    RigidBody,
    Screen,
    Scrollbar,
    ScrollView
} from './components/components.ts';
export { Sound } from './components/Sound.ts';
export type { SoundSlotProps } from './components/Sound.ts';
export { Sprite } from './components/Sprite.ts';
export type { SpriteClipProps } from './components/Sprite.ts';
export { Anim } from './components/Anim.ts';
export type { AnimClipProps, AnimLayerMask, AnimLayerProps, AnimTrackInput } from './components/Anim.ts';

// Scripts
export { Script } from './components/Script.ts';

// Scene Singletons
export { Environment, Fog, Scene, Sky } from './components/Scene.ts';
export type {
    EnvironmentEncoding,
    EnvironmentProps,
    FogProps,
    FogType,
    SceneProps,
    SkyProps,
    SkyType
} from './components/Scene.ts';

// Materials
export { ShaderMaterial, StandardMaterial, useMaterial, useShaderMaterial } from './components/Material.ts';
export type {
    ShaderMaterialProps,
    StandardMaterialProps,
    UseMaterialProps,
    UseShaderMaterialProps
} from './components/Material.ts';

// Generic Factories & Escape Hatches
export { Component, Resource, createComponent, createResource } from './components/factory.ts';
export type {
    CreateResourceConfig,
    GenericResourceProps,
    ResourceAttach,
    ResourceComponentProps
} from './components/factory.ts';

// Assets & Decoders
export { configureDecoders } from './assets/decoders.ts';
export type { DecoderConfig } from './assets/decoders.ts';
export { AssetCache, canonicalCacheKey, expandAssetOptions, getAssetCache, preloadAsset } from './assets/cache.ts';
export type { AssetEntry, AssetOptions, AssetSource, AssetStatus, SogsDescriptor } from './assets/cache.ts';
export {
    useAnimation,
    useAsset,
    useAssetStatus,
    useAssets,
    useAudio,
    useBinary,
    useEnvAtlas,
    useFont,
    useJson,
    useLoadingProgress,
    useModel,
    useSplat,
    useSprite,
    useTexture,
    useTextureAtlas
} from './assets/hooks.ts';
export type { AssetRequest } from './assets/hooks.ts';

// Hooks
export {
    useAdvance,
    useApp,
    useAppEvent,
    useInvalidate,
    usePhysics,
    useStore,
    useStoreApi,
    useUpdate
} from './hooks/index.ts';

// Props & Runtime Utilities
export { parseColorInto } from './props/color.ts';
export { propValuesEqual } from './props/equality.ts';

export { DeviceResourceTracker, getDeviceTracker } from './runtime/device-tracker.ts';
export { FrameLoopManager, getFrameLoopManager } from './runtime/frame-loop.ts';
export {
    CANONICAL_SYSTEM_ORDER,
    audioPreset,
    buildAppOptions,
    composePresets,
    fullPreset,
    getRecommendedPresetForSystem,
    physicsPreset,
    splatPreset,
    standard3dPreset,
    uiPreset
} from './runtime/presets.ts';
export { FrameScheduler, createFrameScheduler } from './runtime/scheduler.ts';
export { StoreContext, createAppStore } from './runtime/store.ts';
export type { AppStore, AppStoreState, StoreListener } from './runtime/store.ts';
export {
    PlayCanvasPointerEvent,
    PointerManager,
    createCompositePicker,
    createGpuPicker,
    createMockPickerBackend,
    createPhysicsRaycastPicker
} from './runtime/pointer.ts';
export type { PickHit, PickingBackend, PointerManagerOptions } from './runtime/pointer.ts';
export { PhysicsTransaction, configurePhysicsSystem, ensureAmmoLoaded, loadAmmo } from './runtime/physics.ts';
export type { PhysicsConfig, PhysicsOptions } from './runtime/physics.ts';
export { acquireCanvasApp, computeCanvasConfigKey } from './runtime/canvas-lifecycle.ts';
export type { CanvasAppConfig, CanvasLease, InputDeviceConfig } from './runtime/canvas-lifecycle.ts';
export { attachMaxPixelRatio } from './runtime/max-pixel-ratio.ts';
export type { MaxPixelRatioHandle } from './runtime/max-pixel-ratio.ts';
export type {
    ComponentSystemConstructor,
    ComposedPreset,
    DeviceTrackerLike,
    DisposableResource,
    FramePhase,
    FrameSchedulerOptions,
    FrameloopMode,
    Preset,
    ResourceHandlerConstructor,
    SchedulerLike,
    UpdateCallback
} from './runtime/types.ts';

// Public Types
export type { ComponentOverrideMap, ComponentProps, EntityProps } from './types/components.ts';
export type { PlayCanvasPointerEventLike, PointerEventHandler, PointerEventHandlers } from './types/events.ts';
export type {
    AssetInput,
    ColorInput,
    IsAny,
    Mat4Input,
    MergeOverride,
    MethodKeys,
    PlayCanvasWritableProps,
    Prettify,
    QuatInput,
    TextureInput,
    ToPropInput,
    TransformOptions,
    Vec2Input,
    Vec3Input,
    Vec4Input,
    WritableKeys
} from './types/props.ts';
export type { ScriptConstructor, ScriptProps } from './types/scripts.ts';
