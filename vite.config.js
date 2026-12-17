import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The local .env may say NODE_ENV=development (for the server). A build must still be a production
// build: Vite would otherwise bundle the development copy of React (double effects, larger files).
// Defined-but-empty tells Vite to ignore NODE_ENV from .env (VITE_API_BASE_URL is still read).
if (process.argv.includes('build')) process.env.VITE_USER_NODE_ENV = '';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          'briefready-engine': [
            './src/engine/extractor.js',
            './src/engine/validator.js',
            './src/engine/briefBuilder.js',
            './src/engine/projectDetector.js',
            './src/engine/sanitize.js',
            './src/engine/aiExtractor.js',
          ],
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
  },
});
