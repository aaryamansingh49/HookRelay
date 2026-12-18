import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev, proxy API + ingest to the Express server so everything is same-origin.
const target = process.env.VITE_PROXY_TARGET || 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target, changeOrigin: true },
      '/hook': { target, changeOrigin: true },
    },
  },
});
