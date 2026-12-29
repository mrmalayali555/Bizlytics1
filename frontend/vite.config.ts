import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@mock-data': path.resolve(__dirname, '../mock-data'),
      '@contracts/types': path.resolve(__dirname, '../contracts/types/index.ts'),
      '@contracts': path.resolve(__dirname, '../contracts'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    fs: {
      allow: ['..'],
    },
  },
  preview: {
    port: 5173,
    strictPort: true,
  },
});
