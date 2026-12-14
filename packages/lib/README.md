[![Version](https://img.shields.io/npm/v/@playcanvas/react?style=flat&colorA=333333&colorB=444444)](https://www.npmjs.com/package/@playcanvas/react)
[![Discord](https://img.shields.io/discord/740090768164651008?style=flat&colorA=333333&colorB=444444&label=discord&logo=discord&logoColor=ffffff)](https://discord.com/channels/408617316415307776/408617316415307778)
[![Twitter](https://img.shields.io/twitter/follow/playcanvas?label=%40playcanvas&style=flat&colorA=333333&colorB=333333&logo=x&logoColor=ffffff)](https://x.com/playcanvas)
[![Issues](https://img.shields.io/github/issues/playcanvas/react?style=flat&colorA=333333&colorB=444444)](https://github.com/playcanvas/react)
[![pkg.pr.new](https://pkg.pr.new/badge/playcanvas/react)](https://pkg.pr.new/~/playcanvas/react)

# @playcanvas/react

_A custom React 19 renderer for PlayCanvas — build interactive 3D, Gaussian splat, physics, audio, and UI experiences declaratively._

`@playcanvas/react` 1.0 reconciles JSX directly to PlayCanvas's scene graph, component systems, resources, and singletons via a dedicated `react-reconciler` host. It supports WebGPU and WebGL2, ships modular tree-shakable presets, and runs identically in browsers and headless Node tests.

## Highlights

- **Custom React 19 Reconciler** — Zero DOM wrappers around 3D entities, native React 19 `ref`s, React StrictMode and `<Activity>` safety, and clean default-restoration when props are removed.
- **3 Clean Entry Points** — `@playcanvas/react` (batteries-included `<Application>` + `<Html>`/`<DomPortal>`), `@playcanvas/react/core` (zero-`react-dom` `<AppBase>`, `createRoot`, and presets), and `@playcanvas/react/testing` (pure-Node `NullGraphicsDevice` test harness).
- **Modular Tree-Shakable Presets** — `fullPreset`, `standard3dPreset`, `splatPreset`, `physicsPreset`, `audioPreset`, `uiPreset`, and `composePresets(...)` so you only ship the PlayCanvas systems you use.
- **Complete ECS Coverage (19 Components + Compound Sub-Items)** — `<Camera>`, `<Light>`, `<Render>`, `<GSplat>`, `<ParticleSystem>`, `<AudioListener>`, `<Sound>` + `<Sound.Slot>`, `<Sprite>` + `<Sprite.Clip>`, `<Anim>` + `<Anim.Clip>` + `<Anim.Layer>`, `<Collision>`, `<RigidBody>`, `<Joint>`, `<Screen>`, `<Element>`, `<Button>`, `<LayoutGroup>`, `<LayoutChild>`, `<ScrollView>`, `<Scrollbar>`.
- **Declarative Models & Materials** — `<Model>`, `<Node>`, `<Nodes match="...">`, `<StandardMaterial>`, `<ShaderMaterial>`, `useMaterial`, `useShaderMaterial`, and scene singletons `<Scene>`, `<Environment>`, `<Sky>`, `<Fog>`.
- **Type-Safe `<Script<T>>`** — Infers writable attributes and `ref` types directly from PlayCanvas `Script` classes.
- **Suspense-First Asset Hooks** — `useModel`, `useSplat`, `useTexture`, `useEnvAtlas`, `useAudio`, `useFont`, `useJson`, `useBinary`, `useAnimation`, `useTextureAtlas`, `useSprite`, `useAsset`, `useAssets`, plus `{ lazy: true }`, `useAssetStatus`, `useLoadingProgress`, and `configureDecoders`.
- **Frame Loop Control** — `frameloop="always" | "demand" | "manual"` with `useUpdate`, `useInvalidate`, and `useAdvance`.
- **Transactional Physics** — Batches `collision`, `rigidbody`, and `joint` additions, updates, and removals per commit in strict topological order (safe with compound colliders and StrictMode).
- **Single-Tree DOM Overlays** — `<Html>` (3D-projected labels with optional occlusion) and `<DomPortal>` render inside `<Application>`'s outer DOM tree with full React Context continuity.

## Installation

`@playcanvas/react` 1.0 requires React 19 (`>=19.3.0`) and PlayCanvas `>=2.24.0`:

```bash
npm install @playcanvas/react playcanvas react react-dom
```

For physics (`<Application physics>`), optionally install `sync-ammo` (or pass custom Ammo WASM URLs via `physics={{ glueUrl, wasmUrl }}`):

```bash
npm install sync-ammo
```

## Quick Start

```tsx
import {
    Application,
    Camera,
    Entity,
    Environment,
    Light,
    Model,
    Node,
    Render,
    Script,
    StandardMaterial,
    useModel,
    useTexture
} from '@playcanvas/react';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

function SceneContent() {
    const sky = useTexture('/skies/studio.rgbe.webp', { encoding: 'rgbe' });
    const model = useModel('/models/shoe.glb');

    return (
        <>
            <Environment src={sky} encoding="rgbe" lighting />
            <Entity name="camera" position={[0, 1.5, 4]}>
                <Camera clearColor="#11151c" />
                <Script script={CameraControls} />
            </Entity>
            <Entity name="light" rotation={[45, 30, 0]}>
                <Light type="directional" castShadows />
            </Entity>
            <Model name="shoe" asset={model}>
                <Node name="Laces">
                    <StandardMaterial slot="index:0" diffuse="#ff6600" metalness={0} gloss={0.3} />
                </Node>
            </Model>
            <Entity name="floor" position={[0, -0.5, 0]} scale={[10, 1, 10]}>
                <Render type="box">
                    <StandardMaterial diffuse="#22252b" metalness={0} gloss={0.2} />
                </Render>
            </Entity>
        </>
    );
}

export function App() {
    return (
        <Application>
            <SceneContent />
        </Application>
    );
}
```

## Modular Entry Points & Presets

For minimal bundle size (e.g., a Gaussian splat viewer or zero-`react-dom` custom host), import from `@playcanvas/react/core` and pick only the presets you need:

```tsx
import { AppBase, Camera, Entity, GSplat, splatPreset, useSplat } from '@playcanvas/react/core';

function SplatScene() {
    const splat = useSplat('/splats/scene.sog');
    return (
        <>
            <Entity position={[0, 1, 4]}>
                <Camera clearColor="#000000" />
            </Entity>
            <Entity>
                <GSplat asset={splat} />
            </Entity>
        </>
    );
}

export function SplatViewer() {
    return (
        <AppBase presets={splatPreset} frameloop="demand">
            <SplatScene />
        </AppBase>
    );
}
```

## Headless Testing (`@playcanvas/react/testing`)

Test scenes, scripts, pointer events, and animations in pure Node with real PlayCanvas `AppBase` + `NullGraphicsDevice` (no jsdom, no mocks):

```tsx
import { Entity, Render } from '@playcanvas/react/core';
import { createTestRoot } from '@playcanvas/react/testing';

const root = createTestRoot();
await root.render(
    <Entity name="box" position={[1, 2, 3]}>
        <Render type="box" />
    </Entity>
);

const box = root.app.root.findByName('box');
root.stepFrame(1 / 60);
await root.unmount();
```

## Migrating from 0.x to 1.0 (AI Migration Prompt)

`@playcanvas/react` 1.0 replaces the 0.x React-DOM wrapper architecture with a native React 19 reconciler and flattens all imports onto `@playcanvas/react` (plus `/core` and `/testing`).

### Key Breaking Changes (0.x → 1.0)

| 0.x                                                         | 1.0                                                                                                         |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `@playcanvas/react/components`, `/hooks`, `/utils`          | Single root import: `@playcanvas/react` (or `@playcanvas/react/core`)                                       |
| `const { asset } = useModel(url); if (!asset) return null;` | `const asset = useModel(url);` (Suspense with React 19 `use()`; pass `{ lazy: true }` to opt out)           |
| `useAssets` (not available)                                 | `useAssets([{ src, type, options }, ...])` for parallel loading                                             |
| `<Application usePhysics>`                                  | `<Application physics>` or `<Application physics={{ gravity, glueUrl, wasmUrl }}>`                          |
| `<EnvAtlas asset={...} />` / manual sky setup               | `<Environment src={hdr} encoding="rgbe" lighting />` + `<Sky type="dome" />`                                |
| `<Gltf>` / `<Modify.Node path="a.b">`                       | `<Model asset={asset}>` + `<Node path="a/b">` or `<Node name="b" index={0}>` + `<Nodes match="**[render]">` |
| `<Render type="asset" asset={modelAsset} />`                | `<Model asset={modelAsset} />` (for GLB/glTF containers)                                                    |
| `<Sound>` + `<SoundSlot>`                                   | `<Sound>` + `<Sound.Slot>`                                                                                  |
| `<Anim>` (single clip)                                      | `<Anim>` + `<Anim.Clip>` + `<Anim.Layer>`                                                                   |
| `<Sprite>` (no clips)                                       | `<Sprite>` + `<Sprite.Clip>`                                                                                |
| `usePhysics().isPhysicsLoaded`                              | `usePhysics()` (returns `boolean`)                                                                          |
| `useParent()`                                               | Native React 19 `ref` on `<Entity>` / `<Node>` or component                                                 |
| `createPortal(..., document.body)`                          | `<DomPortal target={document.body}>` or `<Html>` for 3D-tracked overlays                                    |
| Manual `dracoInitialize` / `basisInitialize`                | `<Application decoders={{ draco: { jsUrl, wasmUrl }, basis: { glueUrl, wasmUrl, fallbackUrl } }}>`          |
| `React.forwardRef` wrappers                                 | React 19 native `ref` prop directly on all components                                                       |

### Copy-Paste Prompt for Coding Agents

```text
Migrate this codebase from @playcanvas/react 0.x to @playcanvas/react 1.0:
1. Consolidate all imports from '@playcanvas/react/components', '@playcanvas/react/hooks', and '@playcanvas/react/utils' into '@playcanvas/react' (or '@playcanvas/react/core' for zero-react-dom bundles).
2. Update asset hooks (useModel, useTexture, useSplat, useEnvAtlas, useAudio, useFont, useAsset): they now suspend via React 19 use() and return the PlayCanvas Asset directly (not { asset, loading, error }). Remove null-guard boilerplate and combine multiple asset calls in one component with useAssets([...]) to avoid Suspense waterfalls. Use { lazy: true } or useAssetStatus() when non-suspending behavior is required.
3. Replace <Application usePhysics> with <Application physics> (or physics={{ gravity, glueUrl, wasmUrl }}). Update usePhysics().isPhysicsLoaded to const isPhysicsReady = usePhysics().
4. Replace <Gltf> / <Modify.Node> / <Render type="asset"> (for container GLBs) with <Model asset={asset}> and <Node path="a/b"> (slash-separated, not dot-separated) or <Node name="..." index={0}> or <Nodes match="...">.
5. Replace <EnvAtlas> / custom sky helpers with <Environment src={...} encoding="rgbe" lighting />, <Sky />, <Fog />, and <Scene />.
6. Replace <SoundSlot> with <Sound.Slot>, use <Anim.Clip>/<Anim.Layer> inside <Anim>, and <Sprite.Clip> inside <Sprite>.
7. Move Draco/Basis decoder setup to <Application decoders={{ draco: ..., basis: ... }}>.
8. Replace useParent() with native React 19 refs on <Entity>/<Node> and replace react-dom createPortal calls inside the 3D tree with <DomPortal> or <Html>.
9. Verify with TypeScript (tsc --noEmit) and your test suite.
```

## AI Rules

Install the 1.0 rules file for Cursor, Windsurf, or Claude Code:

```bash
mkdir -p .cursor/rules && cp node_modules/@playcanvas/react/.playcanvas-react.mdc .cursor/rules/playcanvas-react.mdc
```

## Contributing

The monorepo packages:

- [`packages/lib`](packages/lib) — `@playcanvas/react` 1.0 reconciler, components, hooks, presets, and testing harness
- [`packages/examples`](packages/examples) — Ported PlayCanvas Web Components examples running against `packages/lib`
- [`packages/blocks`](packages/blocks) — High-level React components for common 3D use cases

```bash
pnpm install
pnpm --filter @playcanvas/react test
pnpm --filter @playcanvas/react build
```

All contributions are welcome.
