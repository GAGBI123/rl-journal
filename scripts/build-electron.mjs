// Bundles the Electron main + preload processes with esbuild.
import { build } from 'esbuild';

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  // koffi loads its native part for the platform at run time.
  external: ['electron', 'koffi'],
  sourcemap: true,
  logLevel: 'info',
};

await build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist-electron/main.js' });
await build({ ...common, entryPoints: ['src/preload/preload.ts'], outfile: 'dist-electron/preload.js' });
