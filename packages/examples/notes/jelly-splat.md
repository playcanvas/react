# jelly-splat

- **`<Application>` asks for WebGL 2 only; `<pc-app>` asks for WebGPU first.**
  The original sets no `backend`, so it runs on WebGPU wherever that exists.
  On WebGL 2 the port differed from it by 1.96% of pixels, all on the splat.
  With `deviceTypes={[DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2]}` it matches at
  0.00%. The other three splat examples set `backend="webgl2"` themselves and
  need nothing.
- **`<Entity>` sets its transform again on every render that hands it a new
  array.** `position={[0, 0.77, 0]}` written inline is a new array each
  render, and the jelly script moves its own entity (it stands it on the
  floor and refits it on reset). Moving the slider would have put the entity
  back where the JSX says. The dinosaur's position, rotation and scale are
  module constants for that reason. Any port whose script moves an entity
  that also re-renders has the same trap.
- **Slider value.** The original hands the script the slider's string and
  `<pc-script-instance>` converts it to a number, because the attribute is
  one. `<Script>` converts nothing, so the port passes `Number(value)`.
- `<GSplat unified>`: see `basic-splat.md`.
