import { defineConfig } from 'vite';

export default defineConfig({ base: '/lut-cube/', build: { target: 'es2022', chunkSizeWarningLimit: 900 } });
