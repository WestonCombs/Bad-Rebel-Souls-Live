import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

export async function buildScopedWorker(outfile) {
  // Use the driver's Cloudflare implementation, which uses cloudflare:sockets.
  const driver = fileURLToPath(new URL('../cf/src/index.js', import.meta.resolve('postgres')));
  await build({
    entryPoints: [fileURLToPath(new URL('./entry.mjs', import.meta.url))],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    alias: {postgres: driver},
    external: ['cloudflare:*', 'node:*'],
    logLevel: 'warning'
  });
}
