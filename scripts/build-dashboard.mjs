import { readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { build as buildRenderer } from 'vite';

const root = path.resolve(import.meta.dirname, '..');
const desktopRoot = path.join(root, 'app', 'desktop');
const expectedOutputRoot = path.join(root, 'dist', 'dashboard');
const check = process.argv.includes('--check');
const outputRoot = check ? `${expectedOutputRoot}.check-${process.pid}` : expectedOutputRoot;
async function buildDashboard() {
  await buildRenderer({
    configFile: false,
    root: path.join(desktopRoot, 'renderer'),
    base: './',
    mode: 'production',
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    build: {
      emptyOutDir: true,
      outDir: path.join(outputRoot, 'renderer'),
    },
  });

  async function filesUnder(directory) {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) files.push(...(await filesUnder(target)));
      else files.push(target);
    }
    return files;
  }

  if (check) {
    const expected = (await filesUnder(expectedOutputRoot))
      .map((file) => path.relative(expectedOutputRoot, file))
      .sort((left, right) => left.localeCompare(right));
    const actual = (await filesUnder(outputRoot))
      .map((file) => path.relative(outputRoot, file))
      .sort((left, right) => left.localeCompare(right));
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      throw new Error('dist/dashboard file set is stale; run npm run build:dashboard');
    }
    for (const relative of expected) {
      const [expectedBytes, actualBytes] = await Promise.all([
        readFile(path.join(expectedOutputRoot, relative)),
        readFile(path.join(outputRoot, relative)),
      ]);
      if (!expectedBytes.equals(actualBytes)) {
        throw new Error(
          `dist/dashboard/${relative.replaceAll('\\', '/')} is stale; run npm run build:dashboard`,
        );
      }
    }
  }
}

try {
  await buildDashboard();
} finally {
  if (check) await rm(outputRoot, { recursive: true, force: true });
}
