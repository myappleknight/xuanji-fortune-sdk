import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./status.mjs', import.meta.url));
const fixture = {
  name: '玄機命盤',
  api_version: 'v1',
  public_reading_enabled: false,
  guide_url: 'https://easylifehub.net/xuanji-api/',
  reading_website_url: 'https://easylifehub.net/xuanji_fortune/',
};

function run(args, response, status = 200) {
  const upstream = `globalThis.fetch = async (url) => {
    if (url !== 'https://easylifehub.net/wp-json/xuanji/v1/service') throw Error('Unexpected endpoint');
    return Response.json(${JSON.stringify(response)}, { status: ${status} });
  };`;
  return spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(upstream)}`, cli, ...args], {
    encoding: 'utf8',
    timeout: 8000,
  });
}

test('reads the status and prints a short Traditional Chinese explanation', () => {
  const output = run([], fixture);
  assert.equal(output.status, 0, output.stderr);
  assert.match(output.stdout, /API v1/);
  assert.match(output.stdout, /完整解讀 API 尚未開放/);
});

test('JSON mode emits only the supported response fields', () => {
  const output = run(['--json'], { ...fixture, upstream_debug: 'ignored' });
  assert.equal(output.status, 0, output.stderr);
  assert.deepEqual(JSON.parse(output.stdout), fixture);
});

test('reports service errors and invalid responses without printing the upstream body', () => {
  for (const [body, code] of [[{ detail: 'private diagnostic' }, 503], [{ ...fixture, public_reading_enabled: 'false' }, 200]]) {
    const output = run([], body, code);
    assert.equal(output.status, 1);
    assert.equal(output.stdout, '');
    assert.match(output.stderr, /無法讀取玄機 API/);
    assert.doesNotMatch(output.stderr, /private diagnostic/);
  }
});
