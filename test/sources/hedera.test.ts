import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { collectHedera, resetHederaState } from '../../src/sources/hedera.ts';

const original = globalThis.fetch;

type Answer = { status?: number; body: unknown };

function serve(route: (url: URL) => Answer): URL[] {
  const calls: URL[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url);
    const { status = 200, body } = route(url);
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return calls;
}

const LISTED = [
  { id: '0.0.0', symbol: 'HBAR', priceUsd: 0.05, dueDiligenceComplete: false },
  { id: '0.0.1456986', symbol: 'HBAR', priceUsd: 0.05, dueDiligenceComplete: true },
  { id: '0.0.456858', symbol: 'USDC', priceUsd: 1, dueDiligenceComplete: true },
  { id: '0.0.731861', symbol: 'SAUCE', priceUsd: null, dueDiligenceComplete: true },
  { id: '0.0.4858083', symbol: 'HBAR', priceUsd: 9, dueDiligenceComplete: false },
  { id: '0.0.6070123', symbol: 'HCHF', priceUsd: 1.3, dueDiligenceComplete: true },
  { id: '0.0.5892321', symbol: 'HCHF', priceUsd: 0.5, dueDiligenceComplete: true },
];

const PAGES: Record<string, { tokens: unknown[]; links: { next: string | null } }> = {
  '': {
    tokens: [
      { token_id: '0.0.456858', balance: 213_000_000, decimals: 6 },
      { token_id: '0.0.4858083', balance: 1e12, decimals: 8 },
      { token_id: '0.0.731861', balance: 0, decimals: 6 },
    ],
    links: { next: '/api/v1/accounts/0.0.7/tokens?limit=100&token.id=gt:0.0.4858083' },
  },
  'gt:0.0.4858083': {
    tokens: [
      { token_id: '0.0.1456986', balance: 200_000_000, decimals: 8 },
      { token_id: '0.0.731861', balance: 5_000_000, decimals: 6 },
      { token_id: '0.0.6070123', balance: 1e8, decimals: 8 },
    ],
    links: { next: null },
  },
};

const network =
  (hbar = 485_799_000_000, reward = 0, deleted = false) =>
  (url: URL): Answer => {
    if (url.host === 'api.saucerswap.finance') return { body: LISTED };
    if (url.pathname === '/api/v1/accounts/0.0.7')
      return { body: { balance: { balance: hbar }, pending_reward: reward, deleted } };
    if (url.pathname === '/api/v1/accounts/0.0.7/tokens')
      return { body: PAGES[url.searchParams.get('token.id') ?? ''] };
    return { status: 404, body: { _status: { messages: [{ message: 'Not found' }] } } };
  };

beforeEach(resetHederaState);
afterEach(() => {
  globalThis.fetch = original;
});

test('an account is read as HBAR and the tokens SaucerSwap vetted, over every page of tokens', async () => {
  serve(network());
  const { holdings, warnings, contracts } = await collectHedera('0.0.7');
  assert.deepEqual(
    holdings.map((h) => [h.chain, h.symbol, h.type, h.quantity, h.value]),
    [
      ['hedera', 'HBAR', 'wallet', 4857.99, 4857.99 * 0.05],
      ['hedera', 'USDC', 'wallet', 213, 213],
      ['hedera', 'WHBAR', 'wallet', 2, 0.1],
      ['hedera', 'HCHF', 'wallet', 1, 1.3],
    ],
  );
  assert.deepEqual(warnings, ['no price for 5 SAUCE']);
  assert.deepEqual(contracts, [
    { symbol: 'USDC', chain: 'hedera', address: '0.0.456858' },
    { symbol: 'WHBAR', chain: 'hedera', address: '0.0.1456986' },
  ]);
});

test('a symbol two vetted tokens share names no contract, so heat never reads the other token', async () => {
  serve(network());
  const { contracts } = await collectHedera('0.0.7');
  assert.ok(!contracts?.some((c) => c.symbol === 'HCHF'));
});

test('unclaimed staking rewards count as an HBAR reward', async () => {
  serve(network(0, 250_000_000));
  const { holdings } = await collectHedera('0.0.7');
  assert.deepEqual(
    holdings.filter((h) => h.symbol === 'HBAR').map((h) => [h.type, h.quantity]),
    [['reward', 2.5]],
  );
});

test('the token list is asked once for many accounts', async () => {
  const calls = serve(network());
  await collectHedera('0.0.7');
  await collectHedera('0.0.7');
  assert.equal(calls.filter((c) => c.host === 'api.saucerswap.finance').length, 1);
});

test('an account Hedera does not know, or one deleted, is said in plain words', async () => {
  serve(network());
  await assert.rejects(collectHedera('0.0.8'), /^Error: Hedera has no account 0\.0\.8$/);
  serve(network(0, 0, true));
  await assert.rejects(collectHedera('0.0.7'), /^Error: Hedera account 0\.0\.7 is deleted$/);
});
