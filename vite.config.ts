import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // Live reload can be turned off with DISABLE_HMR=true.
      hmr: process.env.DISABLE_HMR !== 'true',
      // With DISABLE_HMR=true, file watching is off too (saves CPU).
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
