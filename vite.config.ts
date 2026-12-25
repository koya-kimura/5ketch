import { defineConfig } from 'vite';
// Plain ESM Node plugin; not part of the browser TypeScript project.
// @ts-expect-error - untyped .mjs server module
import { localServerPlugin } from './server/local-plugin.mjs';

export default defineConfig(({ command }) => {
  const local = command === 'serve';
  return {
    // Relative base keeps the static build portable on GitHub Pages project sites
    // (https://<user>.github.io/<repo>/) and custom domains alike.
    base: './',
    define: {
      __LOCAL__: JSON.stringify(local),
    },
    plugins: local ? [localServerPlugin()] : [],
    server: {
      host: 'localhost',
      port: 5173,
    },
    preview: {
      host: 'localhost',
      port: 4173,
      // Sandboxed sketch iframes fetch shared assets from an opaque origin;
      // GitHub Pages sends ACAO automatically, so mirror it for local preview.
      headers: { 'Access-Control-Allow-Origin': '*' },
    },
    build: {
      target: 'es2022',
      assetsDir: '_app',
      emptyOutDir: true,
      sourcemap: false,
    },
  };
});
