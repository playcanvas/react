---
"@playcanvas/react": patch
---

Fix an error when an `<Application>` unmounts while a component inside it holds a material from `useMaterial`. The app's graphics device is destroyed before its children unmount, and destroying the material after that threw.
