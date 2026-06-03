import * as esbuild from 'esbuild';

const isWatch = process.argv.includes('--watch');

const options = {
  entryPoints: [
    'client/voter.ts',
    'client/presenter.ts',
    'client/admin.ts',
  ],
  bundle: true,
  outdir: 'dist',
  format: 'esm',
  sourcemap: true,
  target: 'es2022',
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  minify: !isWatch,
};

if (isWatch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log('Watching for changes...');
} else {
  await esbuild.build(options);
  console.log('Build complete.');
}
