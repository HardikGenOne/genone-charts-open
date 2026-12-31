import {fileURLToPath} from 'node:url';
import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';

export default defineConfig({
  plugins: [react(), tailwind()],
  resolve: {alias: {'@': fileURLToPath(new URL('./src', import.meta.url))}},
  worker: {format: 'es'},
  server: {port: 4602, host: '127.0.0.1', proxy: {'/data': 'http://127.0.0.1:4601', '/api': {target: 'http://127.0.0.1:4601', changeOrigin: false}}},
});
