import { defineConfig } from 'tsdown';

export default defineConfig([
  {
    entry: [{ index: 'src/index.ts' }],
    format: ['esm'],
    dts: true,
    clean: true,
    sourcemap: true,
    minify: false,
    target: 'es2022',
    treeshake: true,
  },
]);
