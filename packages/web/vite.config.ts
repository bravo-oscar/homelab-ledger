import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    // Dev convenience: same-origin /api calls work without VITE_API_URL.
    proxy: { '/api': 'http://localhost:4010' }
  },
  test: {
    environment: 'jsdom'
  }
});
