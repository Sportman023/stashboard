import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (name: string): string => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

test('Caddy also serves the site files in sites/', () => {
  assert.match(read('Caddyfile'), /^import sites\/\*\.caddy$/m);
  assert.match(read('docker-compose.yml'), /- \.\/sites:\/etc\/caddy\/sites:ro$/m);
});

test('a deploy neither copies nor removes sites/', () => {
  const deploy = read('deploy.sh');
  const copied = deploy.match(/^FILES=\((.*)\)$/m)?.[1]?.split(/\s+/) ?? [];
  const removed = deploy.match(/rm -rf ([^"]+)"/)?.[1]?.split(/\s+/) ?? [];
  assert.ok(copied.includes('Caddyfile'));
  assert.ok(removed.includes('src'));
  assert.ok(!copied.includes('sites'));
  assert.ok(!removed.includes('sites'));
});
