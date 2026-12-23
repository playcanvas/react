[![Version](https://img.shields.io/npm/v/@playcanvas/react?style=flat&colorA=333333&colorB=444444)](https://www.npmjs.com/package/@playcanvas/react)
[![Discord](https://img.shields.io/discord/740090768164651008?style=flat&colorA=333333&colorB=444444&label=discord&logo=discord&logoColor=ffffff)](https://discord.com/channels/408617316415307776/408617316415307778)
[![Twitter](https://img.shields.io/twitter/follow/playcanvas?label=%40playcanvas&style=flat&colorA=333333&colorB=333333&logo=x&logoColor=ffffff)](https://x.com/playcanvas)
[![Issues](https://img.shields.io/github/issues/playcanvas/react?style=flat&colorA=333333&colorB=444444)](https://github.com/playcanvas/react)
[![pkg.pr.new](https://pkg.pr.new/badge/playcanvas/react)](https://pkg.pr.new/~/playcanvas/react)

# @playcanvas/react

_A custom React 19 renderer for PlayCanvas — build interactive 3D, Gaussian splat, physics, audio, and UI experiences declaratively._

`@playcanvas/react` 1.0 reconciles JSX directly to PlayCanvas's scene graph, component systems, resources, and singletons via a dedicated `react-reconciler` host. It supports WebGPU and WebGL2, and runs identically in browsers and headless Node tests.

## Highlights

- **Custom React 19 Reconciler** — Zero DOM wrappers around 3D entities, native React 19 `ref`s, React StrictMode and `<Activity>` safety, and clean default-restoration when props are removed.
- **Nothing to register** — `<Application>` has every PlayCanvas component system and asset type, so each component works, and so do scripts that add components themselves.
- **Complete ECS Coverage (19 Components + Compound Sub-Items)** — `<Camera>`, `<Light>`, `<Render>`, `<GSplat>`, `<ParticleSystem>`, `<AudioListener>`, `<Sound>` + `<Sound.Slot>`, `<Sprite>` + `<Sprite.Clip>`, `<Anim>` + `<Anim.Clip>` + `<Anim.Layer>`, `<Collision>`, `<RigidBody>`, `<Joint>`, `<Screen>`, `<Element>`, `<Button>`, `<LayoutGroup>`, `<LayoutChild>`, `<ScrollView>`, `<Scrollbar>`.
- **Declarative Models & Materials** — `<Model>`, `<Node>`, `<StandardMaterial>`, `<ShaderMaterial>`, `useMaterial`, `useShaderMaterial`, `useResource` (StrictMode- and device-teardown-safe imperative resources), and scene singletons `<Scene>`, `<Environment>`, `<Sky>`, `<Fog>`.
- **Type-Safe `<Script<T>>`** — Infers writable attributes (including nullable/optional callback fields) and `ref` types directly from PlayCanvas `Script` classes.
- **Suspense-First Asset Hooks** — `useModel`, `useSplat`, `useTexture`, `useEnvAtlas`, `useAudio`, `useFont`, `useJson`, `useBinary`, `useAnimation`, `useTextureAtlas`, `useSprite`, `useAsset`, `useAssets`, plus `{ lazy: true }`, `useAssetStatus`, `useLoadingProgress`, `preloadAsset`, `configureDecoders`, and `<Application onLoadingProgress={...}>`.
- **Frame Loop Control & Custom Roots** — `frameloop="always" | "demand" | "manual"` with `useUpdate`, `useInvalidate`, and `useAdvance`, plus `createRoot(app, { pointer, physics, frameloop })` and `loadAmmo()` for hand-built `AppBase` instances.
- **Transactional Physics** — Batches `collision`, `rigidbody`, and `joint` additions, updates, and removals per commit in strict topological order (safe with compound colliders and StrictMode).
- **DOM from inside the scene** — `<DomPortal>` renders DOM next to the 3D content that it belongs to. It is part of the page's React tree, so it has the contexts around `<Application>`, but not the ones inside it, which includes `useApp()`.
- **Errors reach your app** — An error in the scene goes to the closest error boundary, inside or around `<Application>`, or to its `onError`.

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

## Headless Testing (`@playcanvas/react/testing`)

Test scenes, scripts, pointer events, and animations in pure Node with real PlayCanvas `AppBase` + `NullGraphicsDevice` (no jsdom, no mocks):

```tsx
import { Entity, Render } from '@playcanvas/react';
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

`@playcanvas/react` 1.0 replaces the 0.x React-DOM wrapper architecture with a native React 19 reconciler and flattens all imports onto `@playcanvas/react` (plus `/testing`).

### Key Breaking Changes (0.x → 1.0)

| 0.x                                                         | 1.0                                                                                                |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `@playcanvas/react/components`, `/hooks`, `/utils`          | Single root import: `@playcanvas/react`                                                            |
| `const { asset } = useModel(url); if (!asset) return null;` | `const asset = useModel(url);` (Suspense with React 19 `use()`; pass `{ lazy: true }` to opt out)  |
| `useAssets` (not available)                                 | `useAssets([{ src, type, options }, ...])` for parallel loading                                    |
| `<Application usePhysics>`                                  | `<Application physics>` or `<Application physics={{ gravity, glueUrl, wasmUrl }}>`                 |
| `<EnvAtlas asset={...} />` / manual sky setup               | `<Environment src={hdr} encoding="rgbe" lighting />` + `<Sky type="dome" />`                       |
| `<Gltf>` / `<Modify.Node path="a.b">`                       | `<Model asset={asset}>` + `<Node path="a/b">` or `<Node name="b" index={0}>`                       |
| `<Render type="asset" asset={modelAsset} />`                | `<Model asset={modelAsset} />` (for GLB/glTF containers)                                           |
| `<Sound>` + `<SoundSlot>`                                   | `<Sound>` + `<Sound.Slot>`                                                                         |
| `<Anim>` (single clip)                                      | `<Anim>` + `<Anim.Clip>` + `<Anim.Layer>`                                                          |
| `<Sprite>` (no clips)                                       | `<Sprite>` + `<Sprite.Clip>`                                                                       |
| `usePhysics().isPhysicsLoaded`                              | Not needed — `<Application physics>` loads Ammo before mounting children                           |
| `useParent()`                                               | Native React 19 `ref` on `<Entity>` / `<Node>` or component                                        |
| `createPortal(..., document.body)`                          | `<DomPortal target={document.body}>`                                                               |
| Manual `dracoInitialize` / `basisInitialize`                | `<Application decoders={{ draco: { jsUrl, wasmUrl }, basis: { glueUrl, wasmUrl, fallbackUrl } }}>` |
| `React.forwardRef` wrappers                                 | React 19 native `ref` prop directly on all components                                              |

### Copy-Paste Prompt for Coding Agents

```text
Migrate this codebase from @playcanvas/react 0.x to @playcanvas/react 1.0:
1. Consolidate all imports from '@playcanvas/react/components', '@playcanvas/react/hooks', and '@playcanvas/react/utils' into '@playcanvas/react'.
2. Update asset hooks (useModel, useTexture, useSplat, useEnvAtlas, useAudio, useFont, useAsset): they now suspend via React 19 use() and return the PlayCanvas Asset directly (not { asset, loading, error }). Remove null-guard boilerplate and combine multiple asset calls in one component with useAssets([...]) to avoid Suspense waterfalls. Use { lazy: true } or useAssetStatus() when non-suspending behavior is required.
3. Replace <Application usePhysics> with <Application physics> (or physics={{ gravity, glueUrl, wasmUrl }}). Remove usePhysics().isPhysicsLoaded guards — <Application physics> loads Ammo before mounting children.
4. Replace <Gltf> / <Modify.Node> / <Render type="asset"> (for container GLBs) with <Model asset={asset}> and <Node path="a/b"> (slash-separated, not dot-separated) or <Node name="..." index={0}>.
5. Replace <EnvAtlas> / custom sky helpers with <Environment src={...} encoding="rgbe" lighting />, <Sky />, <Fog />, and <Scene />.
6. Replace <SoundSlot> with <Sound.Slot>, use <Anim.Clip>/<Anim.Layer> inside <Anim>, and <Sprite.Clip> inside <Sprite>.
7. Move Draco/Basis decoder setup to <Application decoders={{ draco: ..., basis: ... }}>.
8. Replace useParent() with native React 19 refs on <Entity>/<Node> and replace react-dom createPortal calls inside the 3D tree with <DomPortal>.
9. Verify with TypeScript (tsc --noEmit) and your test suite.
```

## AI Rules

Install the 1.0 rules file for Cursor, Windsurf, or Claude Code:

```bash
mkdir -p .cursor/rules && cp node_modules/@playcanvas/react/.playcanvas-react.mdc .cursor/rules/playcanvas-react.mdc
```

## Contributing

The monorepo packages:

- [`packages/lib`](packages/lib) — `@playcanvas/react` 1.0 reconciler, components, hooks, and testing harness
- [`packages/examples`](packages/examples) — Ported PlayCanvas Web Components examples running against `packages/lib`
- [`packages/blocks`](packages/blocks) — High-level React components for common 3D use cases

```bash
pnpm install
pnpm --filter @playcanvas/react test
pnpm --filter @playcanvas/react build
```

All contributions are welcome.
