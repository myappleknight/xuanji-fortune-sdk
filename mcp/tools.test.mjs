import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const testCard = 'test-only-not-a-real-point-card';
const root = 'https://easylifehub.net/wp-json/xuanji/v1';

async function withMcp(scenario, run) {
  const upstream = `
    const scenario = ${JSON.stringify(scenario)};
    globalThis.fetch = async (url, options) => {
      const route = url.replace(${JSON.stringify(root)}, '');
      if (!route.startsWith('/') || options.redirect !== 'error') throw new Error('Unexpected URL or redirect policy');
      if (route === '/service') return Response.json({ name: '玄機命盤', api_version: 'v1', public_reading_enabled: false });
      if (route === '/paid-reading/status') return Response.json({ offer: scenario.offer ?? null });
      if (route === '/points/balance' && options.method === 'POST' &&
          JSON.parse(options.body).card_token === ${JSON.stringify(testCard)}) {
        return Response.json(scenario.balance, { status: scenario.balance?.ok ? 200 : 404 });
      }
      throw new Error('Unexpected request or missing card');
    };`;
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', `data:text/javascript,${encodeURIComponent(upstream)}`, fileURLToPath(new URL('server.mjs', import.meta.url))],
    env: { XUANJI_POINT_CARD: scenario.hasCard ? testCard : '' },
  });
  const client = new Client({ name: 'xuanji-qa', version: '1.0.0' });
  try {
    await client.connect(transport);
    await run(client);
  } finally {
    await client.close();
  }
}

async function call(client, name) {
  const reply = await client.callTool({ name, arguments: {} });
  return { error: reply.isError === true, data: JSON.parse(reply.content[0].text) };
}

test('catalog only displays a public offer and labels third-party readings unavailable', async () => {
  await withMcp({ offer: { currency: 'TWD', amount: 89, expires: null } }, async (client) => {
    assert.deepEqual((await call(client, 'get_xuanji_service_catalog')).data.website_paid_offer, { currency: 'TWD', amount: 89, expires: null });
  });
  await withMcp({ offer: { currency: 'TWD', amount: 89, expires: 2000000000, private: 'never display' } }, async (client) => {
    const result = await call(client, 'get_xuanji_service_catalog');
    assert.equal(result.error, false);
    assert.equal(result.data.public_reading_enabled, false);
    assert.deepEqual(result.data.website_paid_offer, { currency: 'TWD', amount: 89, expires: 2000000000 });
  });
  const closedOffers = [
    null,
    { currency: 'TWD', amount: 89, expires: 2000000000, acceptance: true },
    { currency: 'TWD', amount: 89, expires: 1 },
  ];
  for (const offer of closedOffers) {
    await withMcp({ offer }, async (client) => {
      assert.equal((await call(client, 'get_xuanji_service_catalog')).data.website_paid_offer, null);
    });
  }
});

test('balance uses local configuration and projects only the point count', async () => {
  await withMcp({ hasCard: true, balance: { ok: true, current_points: 42, email: 'omit', card_token: testCard } }, async (client) => {
    assert.deepEqual(await call(client, 'get_xuanji_point_balance'), { error: false, data: { current_points: 42 } });
  });
  await withMcp({ hasCard: true, balance: { ok: false, code: 'disabled_card', message: testCard } }, async (client) => {
    assert.deepEqual(await call(client, 'get_xuanji_point_balance'), { error: true, data: { code: 'disabled_card' } });
  });
  await withMcp({}, async (client) => {
    assert.deepEqual(await call(client, 'get_xuanji_point_balance'), { error: true, data: { code: 'card_not_configured' } });
  });
});
