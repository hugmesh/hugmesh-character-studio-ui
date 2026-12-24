// Bundles src/talking-figure/ into one plain script next to the built app:
// dist/character-studio/browser/talking-figure.js. Run after `ng build`.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
await build({
  absWorkingDir: root,
  entryPoints: ['src/talking-figure/talking-figure.ts'],
  outfile: process.argv[2] ?? 'dist/character-studio/browser/talking-figure.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  alias: { '@angular/core': './src/talking-figure/no-angular.ts' },
  tsconfigRaw: { compilerOptions: { experimentalDecorators: true, useDefineForClassFields: false } },
  logLevel: 'info',
});
