---
"@playcanvas/react": patch
---

Fix a crash on engine 2.23 and later when an `<Application>` unmounts while a component inside it holds a material from `useMaterial`. The app's graphics device is destroyed before the components inside it clean up, and destroying the material after that threw. The material is now destroyed with the device.
