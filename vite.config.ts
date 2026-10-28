import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  define: { __COMMERCIAL_BUILD__: JSON.stringify(mode === 'commercial') },
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8787' } },
  build: { rollupOptions: { output: { manualChunks: (id) => id.includes('node_modules/zrender') ? 'map-renderer' : id.includes('node_modules/echarts') ? 'map-engine' : undefined } } },
}));
