import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  optimizeDeps: {
    include: ['@dimforge/rapier3d-compat', 'three'],
  },
  build: {
    target: 'es2022',
  },
});
