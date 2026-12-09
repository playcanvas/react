---
'@playcanvas/react': minor
---

Added sound. `<Sound>` gives an entity a sound component and holds its `<SoundSlot>` children, one per named sound; `<AudioListener>` makes an entity the point positional sounds are heard from; and `useAudio` loads an audio file (`useAsset` now accepts the `audio` type).

```tsx
const { asset } = useAudio('music.mp3');

<Entity>
    <Sound positional={false}>
        <SoundSlot name="music" asset={asset} autoPlay loop />
    </Sound>
</Entity>
```

A slot with `autoPlay` starts once it mounts and has an asset. Any other slot is played via a `ref` on `<Sound>` or `<SoundSlot>` (`soundRef.current?.play('name')` / `slotRef.current?.play()`) or through the engine (`entity.sound.play('name')`). `<Sound>` and `<SoundSlot>` write a prop to the engine only when it changes, so a value a script has set since, such as a volume it is fading, is kept.
