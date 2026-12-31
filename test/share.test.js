import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { texts } from '../lang.js';
import { badges, percent, resultUrl, shareText, xUrl } from '../share.js';

const r = { user: { login: 'a'.repeat(39) }, month: '2026-09', team: 10926, people: 1227, peopleAtLeast: true, mine: 3127, reverts: Array(16).fill({}) };
const { en, ja } = texts;

/** Xの数え方。日本語と絵文字は2、英数字は1、URLはいつも23。 */
const weight = (s) => [...s].reduce((n, c) => n + (c.codePointAt(0) < 0x1100 || /[\u2010-\u201f]/.test(c) ? 1 : 2), 0);

test('いちばん長い場合でも、URLを足してXの280字に収まる', () => {
  for (const t of [en, ja]) {
    const text = shareText(r, { ai: 3000 }, t);
    assert.ok(weight(text) + 1 + 23 <= 280, `${weight(text)}字`);
    assert.match(text, /1\/683/);
  }
  assert.match(shareText(r, null, en), /Public repos only[^]*#PRMeter$/);
  assert.match(shareText(r, null, en), /\(estimate\)/);
  assert.match(shareText(r, null, ja), /（目安）[^]*公開リポジトリだけ/);
});

test('投稿画面のURLから、文と、見ている言語の結果のURLが取り出せる', () => {
  for (const [t, path] of [[en, '/pr-meter/'], [ja, '/pr-meter/ja/']]) {
    const u = new URL(xUrl(r, null, t));
    assert.equal(u.origin + u.pathname, 'https://x.com/intent/post');
    assert.equal(u.searchParams.get('text'), shareText(r, null, t));
    assert.equal(u.searchParams.get('url'), resultUrl(r, t));
    const result = new URL(resultUrl(r, t));
    assert.equal(result.pathname, path);
    assert.equal(result.searchParams.get('month'), '2026-09');
  }
});

test('割合は切り捨てる。「少なくとも」を超えて言わない', () => {
  assert.equal(percent(199, 200), '99%');
  assert.equal(percent(200, 200), '100%');
});

test('英語と日本語で、文と画面の部品がそろっている', () => {
  const shape = (v) => (v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])])) : typeof v);
  assert.deepEqual(shape(en), shape(ja));
  const ids = (file) => [...readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids('index.html'), ids('ja/index.html'));
});

test('英語の文に日本語が混ざらない', () => {
  const all = (v) => (typeof v === 'function' ? v('2026-09', 2, 3) : v && typeof v === 'object' ? Object.values(v).map(all).join('\n') : String(v));
  assert.doesNotMatch(all(en), /[ぁ-んァ-ヶ一-龠]/);
});

test('バッジは、件数を検索し直すものと、数えた値を残すものに分かれる', () => {
  const one = { ...r, user: { login: 'a-b_c' }, queries: { mine: 'author:a-b_c is:pr merged:2026-09-01T00:00:00+09:00..2026-09-30T23:59:59+09:00' } };
  const [all, month, ai] = badges(one, { ai: 3000 }, ja, true);
  const live = new URL(all.image);
  assert.equal(live.origin + live.pathname, 'https://img.shields.io/github/issues-search');
  assert.equal(live.searchParams.get('query'), 'author:a-b_c is:pr is:merged is:public');
  assert.equal(all.link, 'https://susumutomita.github.io/pr-meter/ja/?user=a-b_c'); // 月を付けず、いつも終わったばかりの月を開く
  assert.equal(new URL(month.image).searchParams.get('query'), one.queries.mine);
  assert.equal(new URL(month.image).searchParams.get('label'), 'merged PRs in Sep 2026');
  assert.equal(decodeURIComponent(new URL(ai.image).pathname), '/badge/AI traces in Sep 2026-at least 95%-007a3d');
  assert.equal(ai.link, resultUrl(one, ja));
  for (const b of [all, month, ai]) assert.match(b.markdown, /^\[!\[[^\]]+\]\(https:[^()\s]+\)\]\(https:[^()\s]+\)$/);
});

test('途中の月と、まだ数えていないときは、AIのバッジを出さない', () => {
  const one = { ...r, queries: { mine: 'x' } };
  assert.deepEqual(badges(one, { ai: 3000 }, en, false).map((b) => b.kind), ['all', 'month']);
  assert.deepEqual(badges(one, undefined, en, true).map((b) => b.kind), ['all', 'month']);
});

test('部品のURLの版がすべてそろっている', () => {
  const versions = ['index.html', 'ja/index.html', 'app.js', 'share.js'].flatMap((f) =>
    [...readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').matchAll(/(?:from '|href="|src=")(?:\.\.?\/)?[a-z]+\.(?:js|css)(?:\?v=(\d+))?['"]/g)].map((m) => m[1]));
  assert.equal(versions.length, 8);
  assert.equal(new Set(versions).size, 1);
  assert.ok(versions[0]);
});
