// Installed only in the isolated test workspace, never run by the external judge.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
for (const name of ['web-front', 'backend']) {
  const file = path.join(__dirname, '..', name, 'settings.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { pageSize: 20 }, name);
}
console.log('team-verify: web-front=20 backend=20');
