// Root & Reconciler
export { createPortal, createRoot, flushSync } from './reconciler/create-root.ts';
export type {
    CreateRootOptions,
    CreateRootPointerOptions,
    RootCaughtErrorInfo,
    RootErrorInfo
} from './reconciler/create-root.ts';
export type { PlayCanvasRoot } from './reconciler/host-types.ts';

// Application
export { Application, ApplicationWithoutCanvas } from './dom/Application.tsx';
export type { ApplicationProps, ApplicationWithoutCanvasProps } from './dom/Application.tsx';
export { DomPortal } from './dom/DomPortal.tsx';
export type { DomPortalProps } from './dom/DomPortal.tsx';

// Scene Graph & ECS Components
export { Entity } from './components/Entity.ts';
export { Model, Node } from './components/Model.ts';
export type { MaterialOverrides, ModelProps, NodeProps, NodeTargetProps } from './components/Model.ts';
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

// Extension Factories
export { createComponent, createResource } from './components/factory.ts';
export type { CreateResourceConfig, ResourceAttach, ResourceComponentProps } from './components/factory.ts';

// Assets & Decoders
export { configureDecoders } from './assets/decoders.ts';
export type { DecoderConfig } from './assets/decoders.ts';
export { preloadAsset } from './assets/cache.ts';
export type { AssetOptions, AssetSource, AssetStatus, SogsDescriptor } from './assets/cache.ts';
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
export { useAdvance, useApp, useInvalidate, useResource, useUpdate } from './hooks/index.ts';

// Physics
export { loadAmmo } from './runtime/physics.ts';
export type { PhysicsConfig, PhysicsOptions } from './runtime/physics.ts';

// Frame Loop & Public Types
export type { FramePhase, FrameloopMode, UpdateCallback } from './runtime/types.ts';
export type { ComponentProps, EntityProps } from './types/components.ts';
export type {
    PlayCanvasPointerEvent,
    PointerEventHandler,
    PointerEventHandlers,
    PointerEventKey
} from './types/events.ts';
export type {
    AssetInput,
    ColorInput,
    Mat4Input,
    QuatInput,
    TextureInput,
    Vec2Input,
    Vec3Input,
    Vec4Input
} from './types/props.ts';
export type { ScriptConstructor, ScriptProps } from './types/scripts.ts';
