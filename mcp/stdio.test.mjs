import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const expected = { name: '玄機命盤', api_version: 'v1', public_reading_enabled: false };
const api = JSON.parse(readFileSync(new URL('openapi.json', import.meta.url), 'utf8'));
const guide = readFileSync(new URL('README.md', import.meta.url), 'utf8');

test('OpenAPI, package versions and MCP documentation agree', () => {
  const version = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')).version;
  assert.equal(api.info.version, version('package.json'));
  assert.equal(api.info.version, version('package-lock.json'));
  for (const methods of Object.values(api.paths)) {
    for (const { operationId } of Object.values(methods)) assert.ok(guide.includes(`\`${operationId}\``));
  }
});

for (const status of [200, 429, 503]) {
  test(`MCP handshake and tool call with API status ${status}`, async () => {
    const upstream = `globalThis.fetch = async (url) => {
      if (url !== 'https://easylifehub.net/wp-json/xuanji/v1/service') throw new Error('Unexpected upstream');
      return Response.json(${JSON.stringify({ ...expected, extra: 'not part of the public status' })}, { status: ${status}, headers: ${status === 429 ? JSON.stringify({'Retry-After': '20'}) : '{}'} });
    };`;
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', `data:text/javascript,${encodeURIComponent(upstream)}`, fileURLToPath(new URL('server.mjs', import.meta.url))],
    });
    const client = new Client({ name: 'xuanji-qa', version: '1.0.0' });
    try {
      await client.connect(transport);
      const documented = Object.values(api.paths).flatMap((methods) => Object.values(methods).map(({ operationId }) => operationId));
      assert.deepEqual((await client.listTools()).tools.map(({ name }) => name).sort(), documented.sort());
      const result = await client.callTool({ name: 'get_xuanji_api_status', arguments: {} });
      if (status === 200) {
        assert.notEqual(result.isError, true);
        assert.deepEqual(JSON.parse(result.content[0].text), expected);
      } else if (status === 429) {
        assert.equal(result.isError, true);
        assert.deepEqual(JSON.parse(result.content[0].text), { code: 'rate_limited', retry_after: 20 });
      } else {
        assert.equal(result.isError, true);
        assert.match(result.content[0].text, /目前無法讀取/);
      }
    } finally {
      await client.close();
    }
  });
}
