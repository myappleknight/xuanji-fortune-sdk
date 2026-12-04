import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const reading = { question: '適合先面談嗎？', birth: { birth_date: '1990-02-04', birth_time: '12:00' } };
const operation = `pcr_${'0'.repeat(24)}`;
const fakeCard = 'synthetic-card-for-tests';

for (const confirm of [true, false, null, 'cancelled', 'modern']) {
  test(`paid reading honors interactive confirmation ${confirm}`, async () => {
    const fixture = `
      let quoteKey;
      let submissions = 0;
      globalThis.fetch = async (url, options) => {
        if (options.headers.Authorization !== ${JSON.stringify(`Bearer ${fakeCard}`)} || options.redirect !== 'error') throw new Error('Unsafe card request');
        const body = JSON.parse(options.body);
        if (url.endsWith('/quote')) {
          quoteKey = options.headers['Idempotency-Key'];
          return Response.json({ok:true,points:9,expires:2000000000,proof:'a'.repeat(64)});
        }
        if (url.endsWith('/submit')) {
          ++submissions;
          if (${confirm !== true && confirm !== 'modern'} || body.confirm_charge !== true || quoteKey !== options.headers['Idempotency-Key'] || body.quote.points !== 9) throw new Error('An unapproved request was sent');
        } else if (!url.endsWith('/result') || body.operation_id !== ${JSON.stringify(operation)}) {
          throw new Error('Unexpected request');
        }
        if (url.endsWith('/result') && submissions === 0) return Response.json({ok:true,status:'running',operation_id:${JSON.stringify(operation)}}, {status:202,headers:{'Retry-After':'3'}});
        return Response.json({ok:true,status:'completed',operation_id:${JSON.stringify(operation)},charged_points:9,report:{
          status:'complete', card_token:${JSON.stringify(fakeCard)}, questions:[{question_text:'合成問題',status:'generated',answer:{answer_summary:'合成報告',private_details:${JSON.stringify(fakeCard)}}}],
          basis:{iching:{primary:{name:'乾為天'},changed:{name:'天風姤'},moving_line:1}}
        }});
      };`;
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', `data:text/javascript,${encodeURIComponent(fixture)}`, fileURLToPath(new URL('server.mjs', import.meta.url))],
      env: { XUANJI_POINT_CARD: fakeCard },
    });
    const client = new Client({ name: 'xuanji-reading-qa', version: '1.0.0' }, confirm === null ? {} : {
      capabilities: { elicitation: { form: {} } },
      ...(confirm === 'modern' && { versionNegotiation: { mode: { pin: '2026-07-28' } } }),
    });
    const cancellation = new AbortController();
    let witnessed = false;
    if (confirm !== null) {
      client.setRequestHandler('elicitation/create', async ({ params }) => {
        assert.match(params.message, /9 Xuanji points/);
        assert.ok(!params.message.includes(fakeCard));
        witnessed = true;
        if (confirm === 'cancelled') cancellation.abort();
        return { action: 'accept', content: { confirm: [true, 'cancelled', 'modern'].includes(confirm) } };
      });
    }
    try {
      await client.connect(transport);
      const priced = await client.callTool({ name: 'get_xuanji_reading_quote', arguments: reading });
      assert.notEqual(priced.isError, true);
      const accepted = JSON.parse(priced.content[0].text);
      const pending = client.callTool({ name: 'submit_xuanji_reading', arguments: { reading, ...accepted } }, { signal: cancellation.signal });
      if (confirm === 'cancelled') {
        await assert.rejects(pending);
        const progress = await client.callTool({ name: 'get_xuanji_reading', arguments: { operation_id: operation } });
        assert.deepEqual(JSON.parse(progress.content[0].text), { status: 'running', operation_id: operation, retry_after: 3 });
        return;
      }
      const paid = await pending;
      const outcome = JSON.parse(paid.content[0].text);
      assert.equal(witnessed, confirm !== null);
      if (confirm === true || confirm === 'modern') {
        assert.equal(outcome.operation_id, operation);
        assert.equal(outcome.charged_points, 9);
        const report = await client.callTool({ name: 'get_xuanji_reading', arguments: { operation_id: operation } });
        assert.equal(JSON.parse(report.content[0].text).report.questions[0].answer.answer_summary, '合成報告');
        assert.ok(!JSON.stringify(report).includes(fakeCard));
        assert.ok(!JSON.stringify(paid).includes(fakeCard));
      } else {
        assert.equal(paid.isError, true);
        assert.equal(outcome.code, confirm === null ? 'confirmation_unavailable' : 'charge_declined');
      }
    } finally {
      await client.close();
    }
  });
}
