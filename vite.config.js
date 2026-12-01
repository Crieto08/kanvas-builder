import { defineConfig } from 'vite';

// base './' keeps every asset path relative, so the build works on GitHub Pages
// (https://<user>.github.io/<repo>/) or inside any sub-folder of the existing website.
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 1200 },
  server: { host: true },
});
