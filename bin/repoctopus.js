#!/usr/bin/env node

import process from 'node:process';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major >= 24 || (major === 22 && minor >= 20)) {
  await import('../dist/repoctopus.mjs');
} else {
  process.stderr.write(
    `Repoctopus requires Node.js ^22.20.0 or >=24.0.0. Upgrade Node.js (current: ${process.versions.node}).\n`,
  );
  process.exitCode = 1;
}
