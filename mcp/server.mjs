import { acceptedContent, inputRequired, McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const api = 'https://easylifehub.net/wp-json/xuanji/v1';
const approvalKey = randomBytes(32);
const serviceStatus = z.object({
  name: z.literal('玄機命盤'),
  api_version: z.literal('v1'),
  public_reading_enabled: z.boolean(),
});
const publicOffer = z.object({
  currency: z.literal('TWD'),
  amount: z.number().int().positive(),
  expires: z.number().int().positive().nullable(),
});
const balanceResponse = z.object({ current_points: z.number().int().nonnegative() });
const keySchema = z.string().regex(/^[A-Za-z0-9._-]{8,96}$/);
const quoteSchema = z.object({ points: z.number().int().positive(), expires: z.number().int().positive(), proof: z.string().regex(/^[0-9a-f]{64}$/) });
const pillar = z.object({ pillar: z.string(), ten_god: z.string().optional() });
const cast = z.object({ name: z.string(), lines: z.array(z.union([z.literal(0), z.literal(1)])).length(6).optional() });
const answer = z.object({
  question: z.string().optional(), answer_summary: z.string(), long_term_tendency: z.string().optional(),
  current_situation: z.string().optional(), iching_observation: z.string().optional(),
  recommended_actions: z.array(z.string()).optional(), things_to_avoid: z.array(z.string()).optional(),
  citations: z.array(z.object({ label: z.string(), explanation: z.string(), source_fact: z.string().optional() })).optional(),
});
const reportSchema = z.object({
  status: z.literal('complete'), unlocked: z.boolean().optional(),
  questions: z.array(z.object({ question_id: z.string().optional(), question_text: z.string(), status: z.string(), answer })).length(1),
  basis: z.object({
    bazi: z.object({
      pillars: z.object({ year: pillar.optional(), month: pillar.optional(), day: pillar.optional(), hour: pillar.optional() }),
      day_master: z.string().optional(),
      five_elements: z.object({ 木: z.number(), 火: z.number(), 土: z.number(), 金: z.number(), 水: z.number() }).optional(),
    }).optional(),
    iching: z.object({ primary: cast, mutual: cast.optional(), changed: cast, moving_line: z.number().int().min(1).max(6), relation: z.string().optional() }),
  }),
});
const readingResult = z.object({
  status: z.enum(['reserved', 'running', 'completed', 'released', 'expired']),
  operation_id: z.string().regex(/^pcr_[0-9a-f]{24}$/),
  charged_points: z.number().int().nonnegative().optional(), report: reportSchema.optional(),
});
const readingInput = z.strictObject({
  question: z.string().min(1).max(50),
  birth: z.strictObject({
    subject_type: z.enum(['person', 'company']).optional(),
    birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    birth_time: z.string().regex(/^\d{2}:\d{2}$/),
    name: z.string().max(50).optional(),
    gender: z.enum(['男性', '女性']).optional(),
  }),
});
const knownErrors = new Set([
  'invalid_card', 'disabled_card', 'duplicate_card', 'insufficient_points', 'invalid_request', 'invalid_quote',
  'quote_expired', 'reading_not_found', 'reading_not_ready', 'idempotency_conflict', 'request_too_large',
  'rate_limited', 'rate_limit_unavailable', 'reading_unavailable', 'readings_not_available',
  'billing_storage_unavailable', 'provider_budget_exceeded',
]);

class ReadingRateLimit extends Error {
  constructor(response, retryAfter) {
    super('Xuanji rate limit');
    this.detail = { code: response.status === 429 ? 'rate_limited' : 'rate_limit_unavailable', retry_after: Number(retryAfter) };
  }
}

function checkRateLimit(response) {
  const retryAfter = response.headers.get('Retry-After');
  if ([429, 503].includes(response.status) && retryAfter && /^\d+$/.test(retryAfter)) throw new ReadingRateLimit(response, retryAfter);
}

function result(data, isError = false) {
  return { ...(isError && { isError }), content: [{ type: 'text', text: JSON.stringify(data) }] };
}

async function request(path, body, headers = {}, timeout = 5000, signal) {
  const deadline = AbortSignal.timeout(timeout);
  return fetch(`${api}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { Accept: 'application/json', 'Content-Type': 'application/json', ...headers } : { Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
  });
}

async function readingCall(endpoint, input, key, card, timeout, signal) {
  try {
    signal?.throwIfAborted();
    const response = await request(`/point-readings/${endpoint}`, input, {
      Authorization: `Bearer ${card}`,
      ...(key && { 'Idempotency-Key': key }),
    }, timeout, signal);
    const data = await response.json();
    const retry = response.headers.get('Retry-After');
    const retryAfter = retry && /^\d+$/.test(retry) ? Number(retry) : undefined;
    if (response.ok && data?.ok === true) return { ok: true, data, retryAfter };
    const code = knownErrors.has(data?.code) ? data.code : response.status === 404 ? 'readings_not_available' : 'upstream_unavailable';
    return { ok: false, data: { code, retry_after: retryAfter } };
  } catch {
    return { ok: false, data: { code: endpoint === 'submit' ? 'submission_unconfirmed' : 'upstream_unavailable' } };
  }
}

function readingReply(response) {
  if (!response.ok) return result(response.data, true);
  const parsed = readingResult.safeParse(response.data);
  if (!parsed.success || (parsed.data.status === 'completed' && !parsed.data.report)) return result({ code: 'upstream_unavailable' }, true);
  return result({ ...parsed.data, retry_after: response.retryAfter });
}

async function readingQuote(input) {
  const card = process.env.XUANJI_POINT_CARD?.trim();
  if (!card) return result({ code: 'card_not_configured' }, true);
  const idempotency_key = randomUUID();
  const response = await readingCall('quote', input, idempotency_key, card);
  if (!response.ok) return result(response.data, true);
  const quote = quoteSchema.safeParse(response.data);
  return quote.success ? result({ idempotency_key, quote: quote.data }) : result({ code: 'upstream_unavailable' }, true);
}

function approvalState(input, until) {
  const signature = createHmac('sha256', approvalKey).update(JSON.stringify([until, input])).digest('hex');
  return `${until}.${signature}`;
}

async function submitReading(input, ctx, modern) {
  const { reading, idempotency_key, quote } = input;
  const card = process.env.XUANJI_POINT_CARD?.trim();
  if (!card) return result({ code: 'card_not_configured' }, true);
  const signal = ctx.mcpReq.signal;
  const form = {
    mode: 'form',
    message: `同意此玄機解讀成功後扣除 ${quote.points} 點？ / Spend ${quote.points} Xuanji points if this reading succeeds?`,
    requestedSchema: { type: 'object', properties: { confirm: { type: 'boolean', title: '同意扣點 / Confirm point charge' } }, required: ['confirm'] },
  };
  let confirmed = false;
  try {
    signal?.throwIfAborted();
    if (modern) {
      const state = ctx.mcpReq.requestState();
      const now = Math.floor(Date.now() / 1000);
      if (state === undefined && !ctx.mcpReq.inputResponses?.charge) {
        return inputRequired({ inputRequests: { charge: inputRequired.elicit(form) }, requestState: approvalState(input, now + 120) });
      }
      const match = typeof state === 'string' && /^(\d{10})\.[a-f0-9]{64}$/.exec(state);
      if (match && Number(match[1]) > now && timingSafeEqual(Buffer.from(state), Buffer.from(approvalState(input, Number(match[1]))))) {
        confirmed = acceptedContent(ctx.mcpReq.inputResponses, 'charge')?.confirm === true;
      }
    } else {
      const answer = await ctx.mcpReq.elicitInput(form, { signal });
      confirmed = answer.action === 'accept' && answer.content?.confirm === true;
    }
  } catch {
    return result({ code: signal?.aborted ? 'charge_declined' : 'confirmation_unavailable' }, true);
  }
  if (signal?.aborted || !confirmed) return result({ code: 'charge_declined' }, true);
  const reply = await readingCall('submit', { ...reading, quote, confirm_charge: true }, idempotency_key, card, 125000, signal);
  return readingReply(reply);
}

async function getReading({ operation_id }) {
  const card = process.env.XUANJI_POINT_CARD?.trim();
  if (!card) return result({ code: 'card_not_configured' }, true);
  return readingReply(await readingCall('result', { operation_id }, undefined, card));
}

async function status() {
  const response = await request('/service');
  checkRateLimit(response);
  if (!response.ok) throw new Error('Service unavailable');
  return serviceStatus.parse(await response.json());
}

async function catalog() {
  try {
    const [availability, response] = await Promise.all([status(), request('/paid-reading/status')]);
    checkRateLimit(response);
    if (!response.ok) throw new Error('Offer status unavailable');
    const { offer } = z.object({ offer: z.record(z.string(), z.unknown()).nullable() }).parse(await response.json());
    const price = publicOffer.safeParse(offer);
    const available = price.success && !offer.acceptance && (price.data.expires === null || price.data.expires > Date.now() / 1000);
    return result({ ...availability, website_paid_offer: available ? price.data : null });
  } catch (error) {
    return result(error instanceof ReadingRateLimit ? error.detail : { code: 'upstream_unavailable' }, true);
  }
}

async function balance() {
  const card = process.env.XUANJI_POINT_CARD?.trim();
  if (!card) return result({ code: 'card_not_configured' }, true);
  try {
    const response = await request('/points/balance', { card_token: card });
    checkRateLimit(response);
    const data = await response.json();
    if (response.status === 404 && data?.ok === false && ['invalid_card', 'disabled_card'].includes(data.code)) {
      return result({ code: data.code }, true);
    }
    if (!response.ok || data?.ok !== true) throw new Error('Balance unavailable');
    return result(balanceResponse.parse(data));
  } catch (error) {
    return result(error instanceof ReadingRateLimit ? error.detail : { code: 'upstream_unavailable' }, true);
  }
}

function createServer() {
  const server = new McpServer({ name: 'xuanji', version: '0.3.0' });
  server.registerTool('get_xuanji_api_status', {
    description: '查詢玄機 API 版本與公開解讀是否開放。免費查詢，不接收個人資料。',
    inputSchema: z.strictObject({}),
    annotations: { readOnlyHint: true, idempotentHint: true },
  }, async () => {
    try {
      return result(await status());
    } catch (error) {
      if (error instanceof ReadingRateLimit) return result(error.detail, true);
      return {
        isError: true,
        content: [{ type: 'text', text: '玄機 API 狀態目前無法讀取，請稍後再試。' }],
      };
    }
  });
  server.registerTool('get_xuanji_service_catalog', {
    description: '免費查詢第三方解讀開放狀態及官網目前的公開付費方案。無公開方案時價格為空，這項工具不會下單。',
    inputSchema: z.strictObject({}),
    annotations: { readOnlyHint: true, idempotentHint: true },
  }, catalog);
  server.registerTool('get_xuanji_point_balance', {
    description: '免費查詢已在本機設定的點數卡餘額，不扣點。請勿要求在對話中輸入卡號。',
    inputSchema: z.strictObject({}),
    annotations: { readOnlyHint: true, idempotentHint: true },
  }, balance);
  server.registerTool('get_xuanji_reading_quote', {
    description: '取得命盤解讀的免費點數報價。 / Quote a specific reading without charging any points.',
    inputSchema: readingInput,
    annotations: { readOnlyHint: true },
  }, readingQuote);
  server.registerTool('submit_xuanji_reading', {
    description: '顯示點數並要求使用者確認，解讀成功後扣點。重試須使用原報價和相同明細。 / Requires interactive approval. Charges only for a completed reading. Retry with the original quote and key.',
    inputSchema: z.strictObject({ reading: readingInput, idempotency_key: keySchema, quote: quoteSchema }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  }, (input, ctx) => submitReading(input, ctx, server.server.getNegotiatedProtocolVersion() === '2026-07-28'));
  server.registerTool('get_xuanji_reading', {
    description: '從本機點數卡查詢既有私人報告，不扣點。 / Read the status or private report for the configured card without charging.',
    inputSchema: z.strictObject({ operation_id: z.string().regex(/^pcr_[0-9a-f]{24}$/) }),
    annotations: { readOnlyHint: true, idempotentHint: true },
  }, getReading);
  return server;
}

void serveStdio(createServer);
