import baseConfig from '../../eslint.config.mjs';

/** @type {import('eslint').Linter.Config[]} */
export default [
    ...baseConfig,
    {
        files: ['src/**/*.{ts,tsx}'],
        rules: {
            // A port sets up the engine the way its original does: `app.scene.exposure = 0.38`, on the
            // app that `useApp()` returns, inside an effect. The rule reads that as changing a hook's
            // value, which is what driving an imperative engine from React is.
            'react-hooks/immutability': 'off'
        }
    },
    {
        // .original and .compare are the scripts' working folders. src/scripts holds the originals'
        // scripts, copied unchanged from playcanvas/web-components so they can be diffed against it.
        ignores: ['dist/', 'node_modules/', '.original/', '.compare/', 'src/scripts/']
    }
];
