import test from 'node:test';
import assert from 'node:assert/strict';
import { percent, resultUrl, shareText, xUrl } from '../share.js';

const r = { user: { login: 'a'.repeat(39) }, month: '2026-12', team: 10926, people: 1227, peopleAtLeast: true, mine: 3127, reverts: Array(16).fill({}) };

/** Xの数え方。日本語と絵文字は2、英数字は1、URLはいつも23。 */
const weight = (s) => [...s].reduce((n, c) => n + (c.codePointAt(0) < 0x1100 ? 1 : 2), 0);

test('いちばん長い場合でも、URLを足してXの280字に収まる', () => {
  const text = shareText(r, { ai: 3000 });
  assert.ok(weight(text) + 1 + 23 <= 280, `${weight(text)}字`);
  assert.match(text, /公開リポジトリだけ/);
  assert.match(text, /ロールバック率 約1\/683（目安）/);
});

test('投稿画面のURLから、文と結果のURLが取り出せる', () => {
  const u = new URL(xUrl(r));
  assert.equal(u.origin + u.pathname, 'https://x.com/intent/post');
  assert.equal(u.searchParams.get('text'), shareText(r));
  assert.equal(u.searchParams.get('url'), resultUrl(r));
  assert.equal(new URL(resultUrl(r)).searchParams.get('month'), '2026-12');
});

test('割合は切り捨てる。「少なくとも」を超えて言わない', () => {
  assert.equal(percent(199, 200), '99%');
  assert.equal(percent(200, 200), '100%');
});
