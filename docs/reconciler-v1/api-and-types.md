# Public API & Zero-Maintenance TypeScript Specification (`types/*`, `components/*`)

Designed for human readability, minimal maintenance across PlayCanvas upgrades, strict TypeScript inference, and high accuracy for AI coding agents.

---

## 1. Public Export Map

Keep `@playcanvas/react` flat (no v0 split across `@playcanvas/react/components` and `@playcanvas/react/hooks`), with `"sideEffects": false` so bundlers tree-shake unused exports:

- **`@playcanvas/react`** (main entrypoint):
  - **Root & Scene Graph**: `Application`, `ApplicationWithoutCanvas`, `Entity`, `Model`, `Node`, `Nodes`, `createPortal`
  - **ECS Components**: `Camera`, `Light`, `Render`, `GSplat`, `Sound` (`Sound.Slot`), `AudioListener`, `Anim` (`Anim.Clip`, `Anim.Layer`), `Sprite` (`Sprite.Clip`), `ParticleSystem`, `RigidBody`, `Collision`, `Joint`, `Screen`, `Element`, `Button`, `LayoutGroup`, `LayoutChild`, `ScrollView`, `Scrollbar`
  - **Scripts**: `Script`
  - **Scene Singletons**: `Scene`, `Sky`, `Fog`, `Environment`
  - **Materials**: `StandardMaterial`, `ShaderMaterial`, `useMaterial`, `useShaderMaterial`
  - **DOM Overlays**: `Html`, `DomPortal`
  - **Generic Escape Hatches**: `Component`, `Resource`, `createComponent`, `createResource`
  - **Hooks & Assets**: `useApp`, `useStore`, `useInvalidate`, `useAdvance`, `useUpdate`, `useAppEvent`, `usePhysics`, `useAsset`, `useModel`, `useSplat`, `useTexture`, `useEnvAtlas`, `useAudio`, `useFont`, `useJson`, `useBinary`, `useAnimation`, `useTextureAtlas`, `useSprite`, `useAssets`, `useAssetStatus`, `useLoadingProgress`, `preloadAsset`, `configureDecoders`
- **`@playcanvas/react/core`** (zero `react-dom` imports):
  - `createRoot`, `AppBase`, `composePresets`, `splatPreset`, `standard3dPreset`, `uiPreset`, `physicsPreset`, `audioPreset`, `fullPreset`, plus all non-DOM components, hooks, and asset utilities.
- **`@playcanvas/react/testing`**:
  - `createTestRoot`, `createMockPicker` (real `AppBase` + `NullGraphicsDevice` + `frameloop="manual"` + React `act()`).

---

## 2. Zero-Maintenance TypeScript Derivation (PlayCanvas `>= 2.24.0`)

PlayCanvas `2.24+` exports `ComponentMap`, `ComponentName`, and `ComponentOptions<K>` directly from `'playcanvas'` (`framework/entity.d.ts`, `framework/components/component.d.ts`, `framework/components/registry.d.ts`). Custom user `ComponentSystem`s extend `ComponentMap` via standard module augmentation:

```ts
declare module 'playcanvas' {
    interface Entity {
        readonly mySystem: MyComponent | undefined;
    }
}
```

### Core Type Utilities (`src/types/props.ts`)
Watch two real TypeScript traps caught during our audit:
1. **Contravariance under `strictFunctionTypes: true`**: Filter methods using `(...args: any[]) => unknown` (never `(...args: unknown[]) => unknown`, which fails to match parameterized methods).
2. **`any`-typed engine fields**: Guard `MethodKeys` and `ToPropInput` with `IsAny<T> = 0 extends 1 & T ? true : false` so `any` properties (`SpriteComponent.material`, `AnimComponent.stateGraph`) are preserved instead of stripped.
3. **Distributive math unions**: `ToPropInput<V>` distributes over unions (`Color | null`, `Vec4 | number[]`) to accept both PlayCanvas math instances and `readonly` tuples (`as const`).

```ts
export type Vec2Input  = pc.Vec2  | readonly [number, number];
export type Vec3Input  = pc.Vec3  | readonly [number, number, number];
export type Vec4Input  = pc.Vec4  | readonly [number, number, number, number];
export type QuatInput  = pc.Quat  | readonly [number, number, number, number];
export type Mat4Input  = pc.Mat4  | readonly number[];
export type ColorInput = pc.Color | string | number
                       | readonly [number, number, number]
                       | readonly [number, number, number, number];
export type AssetInput = pc.Asset | number | null;
```

### Component Props & Factory (`src/types/components.ts`, `src/components/factory.ts`)

```ts
export type ComponentProps<K extends pc.ComponentName> = Prettify<
    MergeOverride<TransformOptions<pc.ComponentOptions<K>>, OverrideFor<K>> & {
        ref?: React.Ref<pc.ComponentMap[K]>; // React 19 native ref — no forwardRef!
        remove?: boolean;                    // Adopt-mode removal inside <Node>
    }
>;

export function createComponent<K extends pc.ComponentName>(system: K) {
    function PlayCanvasComponent({ ref, ...props }: ComponentProps<K>) {
        return createElement(HOST_COMPONENT, { ...props, __system: system, ref });
    }
    PlayCanvasComponent.displayName = `PlayCanvas(${system})`;
    return PlayCanvasComponent;
}

// Generic zero-registration escape hatch for ANY future or custom ComponentSystem:
export function Component<K extends pc.ComponentName>({
    type,
    ref,
    ...props
}: { type: K } & ComponentProps<K>) {
    return createElement(HOST_COMPONENT, { ...props, __system: type, ref });
}
```

Targeted `ComponentOverrideMap` refines only what upstream `.d.ts` leaves loose:
- `AssetInput` (`Asset | number | null`) on `render.asset`, `gsplat.asset`, `element.{font,texture,sprite,material}Asset`, `sprite.spriteAsset`, `collision.{asset,renderAsset}`.
- Narrowed literal unions on `light.type`, `element.type`, `sprite.type`, `collision.type`, `rigidbody.type`, `screen.scaleMode`.
- `children?: ReactNode` on `render`, `gsplat`, `element`, `sound`, `sprite`, `anim`.

Adding any new PlayCanvas component is 1 line (`export const Joint = createComponent('joint');`) — and `<Component type="..." />` works on day 0 without waiting for a library release.

---

## 3. Generic `<Script<T>>` & Untyped Engine ESM Scripts

Infer `T` exclusively from `script={ScriptClass}` via TypeScript's `NoInfer<T>`:

```ts
export type ScriptConstructor<T extends pc.Script = pc.Script> = new (args: {
    app: pc.AppBase;
    entity: pc.Entity;
    [key: string]: any;
}) => T;

export type ScriptProps<T extends pc.Script = pc.Script> = {
    script: ScriptConstructor<T>;
    ref?: React.Ref<NoInfer<T>>;
    enabled?: boolean;
    attributes?: Record<string, unknown>; // Escape hatch for legacy / untyped JS scripts
} & (IsAny<T> extends true ? Record<string, unknown> : PlayCanvasWritableProps<T, 'app' | 'entity' | 'attributes'>);
```

**Handling `playcanvas/scripts/esm/*.mjs`:** PlayCanvas ships rich JSDoc `@type` comments in `.mjs` scripts without `.d.ts` sidecars.
- When consumers import an untyped `.mjs` script (`any`), `IsAny<T>` degrades cleanly to `Record<string, unknown>`.
- Optionally emit a build-time `@playcanvas/react/playcanvas-scripts` ambient `.d.ts` generated from `playcanvas/scripts/esm/*.mjs` via `tsc --allowJs --declaration --emitDeclarationOnly` so `CameraControls`, `CameraFrame`, `ShadowCatcher`, etc. gain full prop + ref checking until upstream ships `.d.ts`.

---

## 4. Compound Sub-Items, Singletons & Materials

- **Sub-items (`pc-subitem`)**:
  - `<Sound>` + `<Sound.Slot name asset autoPlay loop overlap pitch startTime duration volume ref />` (handles late-arriving `asset` auto-play cleanly; warns on post-mount `autoPlay` changes).
  - `<Sprite>` + `<Sprite.Clip name fps loop spriteAsset sprite ref />` (calls `clip.stop(); clip._destroy(); sprite.removeClip(name)` on detach to avoid engine `AssetReference` leak).
  - `<Anim>` + `<Anim.Clip name track layer speed loop />` + `<Anim.Layer name weight mask blendType />` (also supports `stateGraph` / `stateGraphAsset` and `rootBone` Entity or GUID).
- **Scene Singletons (`pc-singleton`)**:
  - `<Scene exposure ambientLight ambientLuminance physicalUnits clusteredLightingEnabled ... />`
  - `<Sky type center scale position rotation depthWrite fisheye enabled />` (maps `position`/`rotation`/`scale` onto `app.scene.sky.node`)
  - `<Fog type color density start end />`
  - `<Environment src encoding lighting envAtlas skybox skyboxIntensity skyboxMip skyboxRotation showSkybox ... />` — handles both prefiltered `envAtlas` AND equirectangular HDR (`rgbe`/`rgbp`) via `EnvLighting.generateSkyboxCubemap` + `generateLightingSource` + `generateAtlas`, tracking generated textures in `DeviceResourceTracker`.
  - Every singleton snapshots original values before first overwrite and restores them on prop removal or unmount (no hardcoded reset constants).
- **Materials (Dual API sharing one prop/disposal engine)**:
  - Declarative `<StandardMaterial attach="material" ... />` and `<ShaderMaterial attach="material" ... />` (via `pc-resource`; defaults `attach="material"`, supports nested `<Texture attach="diffuseMap" />`, calls batched `material.update()` in `resetAfterCommit`).
  - Shared `useMaterial(props)` and `useShaderMaterial(props)` hooks for materials reused across many entities.
  - Both support all base `Material` props (`blendType`, `cull`, `depthTest`, `depthWrite`, `depthBias`, `slopeDepthBias`, `flatShading`), unwrap `Asset` texture slots (`Asset | Texture | null`), default `useMetalness = true` when `metalness`/`metalnessMap` is passed without explicit `useMetalness={false}`, and destroy safely before `graphicsDevice` teardown under StrictMode.

---

## 5. Target JSX Ergonomics (Reference Shape)

```tsx
import {
    Application, Entity, Camera, Light, Render, Script, Sound,
    Model, Node, Scene, Sky, Fog, StandardMaterial, Html,
    useModel, useAudio
} from '@playcanvas/react';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

export function DroneScene({ accent }: { accent: string }) {
    const drone = useModel('/drone.glb');
    const hum = useAudio('/hum.mp3');

    return (
        <Application frameloop="demand" physics fallback={<LoadingOverlay />}>
            <Scene exposure={1.2} />
            <Sky src="/studio.rgbe.webp" encoding="rgbe" lighting />
            <Fog type="exp2" color="#111318" density={0.015} />

            <Entity name="camera" position={[0, 1.5, 4]}>
                <Script script={CameraControls} enableFly={false} />
                <Camera fov={50} clearColor="#111318" />
            </Entity>

            <Entity rotation={[45, 30, 0]}>
                <Light type="directional" color="#fff4e0" intensity={2} castShadows />
            </Entity>

            <Model asset={drone}>
                <Node path="Chassis/Rotor_FL" onClick={() => console.log('clicked')}>
                    <Render castShadows>
                        <StandardMaterial diffuse={accent} metalness={0.85} />
                    </Render>
                    <Html>
                        <span className="callout">Front-Left Rotor</span>
                    </Html>
                </Node>
                <Sound positional>
                    <Sound.Slot name="hum" asset={hum} autoPlay loop volume={0.4} />
                </Sound>
            </Model>
        </Application>
    );
}
```
