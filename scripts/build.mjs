import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '..');
const output = path.join(root, 'dist', 'repoctopus.mjs');
const manifest = path.join(root, 'dist', 'manifest.json');
const check = process.argv.includes('--check');

async function buildInto(target) {
  await build({
    entryPoints: [path.join(root, 'app', 'cli', 'main.ts')],
    outfile: target,
    bundle: true,
    // Bundle the many small parser modules so Node can compile them once per package.
    external: [
      '@deepseek-ai/*',
      '@fission-ai/*',
      '@opentelemetry/*',
      '@standard-schema/*',
      'chokidar',
      'playwright-core',
    ],
    platform: 'node',
    target: 'node22',
    format: 'esm',
    sourcemap: false,
    legalComments: 'eof',
    banner: {
      js: '#!/usr/bin/env node\nimport {createRequire as makeRequire} from "node:module";const require=makeRequire(import.meta.url);',
    },
  });
}

if (check) {
  const temporary = `${output}.check-${process.pid}`;
  await buildInto(temporary);
  try {
    const [expected, actual] = await Promise.all([readFile(output), readFile(temporary)]);
    if (!expected.equals(actual))
      throw new Error('dist/repoctopus.mjs is stale; run npm run build');
  } finally {
    await rm(temporary, { force: true });
  }
} else {
  await mkdir(path.dirname(output), { recursive: true });
  await buildInto(output);
  const contents = await readFile(output);
  await writeFile(
    manifest,
    `${JSON.stringify(
      {
        schemaVersion: 1,
        file: 'repoctopus.mjs',
        sha256: createHash('sha256').update(contents).digest('hex'),
      },
      null,
      2,
    )}\n`,
  );
  await mkdir(path.join(root, 'dist', 'workflows'), { recursive: true });
  await cp(
    path.join(root, 'workflows', 'foundation.yaml'),
    path.join(root, 'dist', 'workflows', 'foundation.yaml'),
  );
}
