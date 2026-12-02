import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['server/test/**/*.test.js'],
    // Varias pruebas ejecutan procesos reales (npm, vitest anidado); bajo carga pueden pasar de 5 s.
    testTimeout: 30000,
  },
});
