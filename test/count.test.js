import test from 'node:test';
import assert from 'node:assert/strict';
import { count, countFactory, createClient, isRevert, isUserName, median, mergedIn, recentMonths, revertRate } from '../count.js';

const pr = (repo, number, login, extra = {}) => ({
  repository_url: `https://api.github.com/repos/${repo}`,
  html_url: `https://github.com/${repo}/pull/${number}`,
  number,
  title: `change ${number}`,
  body: '',
  head: 'feature',
  created_at: '2026-11-10T00:00:00Z',
  pull_request: { merged_at: '2026-11-10T01:00:00Z' },
  user: { login, type: 'User', html_url: `https://github.com/${login}` },
  ...extra,
});
const bot = (slug) => ({ user: { login: `${slug}[bot]`, type: 'Bot', html_url: `https://github.com/apps/${slug}` } });

/** GitHubの検索のうち、このサイトが使う条件だけをまねる。 */
function fakeGitHub(prs, { users = {}, before = () => null } = {}) {
  const urls = [];
  const reply = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
  const fetch = async (url) => {
    urls.push(url);
    const early = before(url, urls.length);
    if (early) return early;
    const u = new URL(url);
    if (u.pathname.startsWith('/users/')) {
      const name = u.pathname.split('/').pop();
      return users[name] ? reply(users[name]) : reply({ message: 'Not Found' }, 404);
    }
    const q = u.searchParams.get('q');
    const all = (re) => [...q.matchAll(re)].map((m) => m[1].toLowerCase());
    const author = (i) => (i.user.type === 'Bot' ? `app/${i.user.html_url.split('/').pop()}` : i.user.login).toLowerCase();
    const [from, to] = q.match(/merged:(\S+)\.\.(\S+)/).slice(1).map(Date.parse);
    const only = { repo: all(/(?<!-)\brepo:(\S+)/g), author: all(/(?<![-\w])author:(\S+)/g), head: all(/(?<!-)\bhead:(\S+)/g) };
    const not = { repo: all(/-repo:(\S+)/g), author: all(/-author:(\S+)/g), head: all(/-head:(\S+)/g) };
    const phrases = all(/"([^"]+)"/g);
    const hit = prs.filter((i) => {
      const repo = i.repository_url.split('/repos/')[1].toLowerCase();
      const at = Date.parse(i.pull_request.merged_at);
      return at >= from && at <= to
        && (!only.repo.length || only.repo.includes(repo)) && !not.repo.includes(repo)
        && (!only.author.length || only.author.includes(author(i))) && !not.author.includes(author(i))
        && (!only.head.length || only.head.some((h) => i.head.startsWith(h))) && !not.head.some((h) => i.head.startsWith(h))
        && (!phrases.length || phrases.some((p) => i.body.toLowerCase().includes(p)))
        && (!q.includes('revert in:title') || /revert/i.test(i.title))
        && (!q.includes('review:approved') || i.approved);
    });
    const size = Number(u.searchParams.get('per_page'));
    const page = Number(u.searchParams.get('page'));
    return reply({ total_count: hit.length, incomplete_results: false, items: hit.slice((page - 1) * size, page * size) });
  };
  return { fetch, urls };
}

const alice = { login: 'alice', type: 'User', avatar_url: 'a.png' };
const start = (gh, extra = {}) => createClient({ fetch: gh.fetch, sleep: async () => {}, ...extra });

test('月は日本時間の月初から月末まで', () => {
  assert.equal(mergedIn('2028-02'), 'merged:2028-02-01T00:00:00+09:00..2028-02-29T23:59:59+09:00');
  assert.deepEqual(recentMonths(Date.parse('2026-12-31T15:30:00Z'), 3), ['2027-01', '2026-12', '2026-11']);
});

test('4つの数字を数え、ボットを除く', async () => {
  const gh = fakeGitHub([
    pr('o/a', 1, 'alice'), pr('o/a', 2, 'bob'), pr('o/a', 3, 'bob', { title: 'Revert "change 2"' }),
    pr('o/a', 4, 'x', bot('dependabot')), pr('o/a', 5, 'k8s-ci-robot'), pr('o/other', 6, 'carol'),
  ], { users: { alice } });
  const r = await count(start(gh), 'alice', '2026-11');
  assert.deepEqual([r.mine, r.team, r.people, r.bots, r.reverts.length], [1, 3, 2, 2, 1]);
  assert.deepEqual(revertRate(r), { fraction: '1/3', percent: '33.3%' });
});

test('100件を超えても、少ない回数で全員とボットを見つける', async () => {
  const prs = [];
  for (let i = 0; i < 900; i++) prs.push(pr('o/a', i, 'alice'));
  for (let i = 0; i < 250; i++) prs.push(pr('o/a', 1000 + i, `dev${i % 120}`));
  for (let i = 0; i < 30; i++) prs.push(pr('o/a', 2000 + i, 'x', bot('renovate')));
  for (let i = 0; i < 3; i++) prs.push(pr('o/b', i, 'alice'));
  const gh = fakeGitHub(prs, { users: { alice } });
  const client = start(gh);
  const r = await count(client, 'alice', '2026-11');
  assert.deepEqual([r.mine, r.team, r.people, r.bots, r.peopleAtLeast], [903, 1153, 121, 30, false]);
  assert.deepEqual(r.repos, ['o/a', 'o/b']);
  assert.ok(client.stats.requests <= 10, `${client.stats.requests}回`);
});

test('人が多すぎるときは「以上」と分かる', async () => {
  const prs = [pr('o/a', 0, 'alice')];
  for (let i = 1; i < 2000; i++) prs.push(pr('o/a', i, `dev${i}`));
  const r = await count(start(fakeGitHub(prs, { users: { alice } })), 'alice', '2026-11');
  assert.equal(r.team, 2000);
  assert.equal(r.peopleAtLeast, true);
});

test('PRが0件なら、全体は数えない', async () => {
  const gh = fakeGitHub([], { users: { alice } });
  const r = await count(start(gh), 'alice', '2026-11');
  assert.equal(r.mine, 0);
  assert.equal(gh.urls.length, 2);
});

test('いない人と組織を区別する', async () => {
  const gh = fakeGitHub([], { users: { acme: { login: 'acme', type: 'Organization' } } });
  await assert.rejects(count(start(gh), 'nobody', '2026-11'), { kind: 'not-found' });
  await assert.rejects(count(start(gh), 'acme', '2026-11'), { kind: 'not-person' });
});

test('回数制限に当たったら、明けるまで待って同じ検索を続ける', async () => {
  let time = 1_000_000;
  let refused = 0;
  const waits = [];
  const gh = fakeGitHub([pr('o/a', 1, 'alice')], { users: { alice }, before: (url) => {
    if (!url.includes('/search/') || refused) return null;
    refused++;
    return new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1030' } });
  } });
  const client = start(gh, { now: () => time, sleep: async (ms) => { time += ms; }, onWait: (s) => waits.push(s) });
  const r = await count(client, 'alice', '2026-11');
  assert.equal(r.mine, 1);
  assert.equal(waits[0], 31);
  assert.equal(waits[31], 0);
});

test('制限が明けないときは止まる', async () => {
  const gh = fakeGitHub([], { users: { alice }, before: (url) => (url.includes('/search/')
    ? new Response('{}', { status: 429, headers: { 'retry-after': '5' } }) : null) });
  await assert.rejects(count(start(gh), 'alice', '2026-11'), { kind: 'rate-limit' });
  assert.equal(gh.urls.length, 5);
});

test('ユーザー情報だけが制限中でも数えられる', async () => {
  const gh = fakeGitHub([pr('o/a', 1, 'alice')], { before: (url) => (url.includes('/users/')
    ? new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }) : null) });
  assert.equal((await count(start(gh), 'alice', '2026-11')).mine, 1);
});

test('つながらないとき', async () => {
  const client = createClient({ fetch: async () => { throw new TypeError('Failed to fetch'); }, sleep: async () => {} });
  await assert.rejects(count(client, 'alice', '2026-11'), { kind: 'network' });
});

test('取り消しの題名', () => {
  for (const t of ['Revert "feat: x"', 'revert: feat x', 'revert(pgo): remove targets', 'fix: revert the new default',
    '[1.143] Revert sandbox configuration', 'Partially revert #12', 'Clean revert of recent changes']) assert.ok(isRevert(t), t);
  for (const t of ['Revert "Revert "feat: x""', 'Git - stage/unstage/revert the resource', 'Add revert button',
    '[cherry-pick] Revert "x"', 'fix: button that reverts edits']) assert.ok(!isRevert(t), t);
});

test('ユーザー名の形', () => {
  for (const s of ['a', 'susumutomita', 'a-b', 'name_corp']) assert.ok(isUserName(s), s);
  for (const s of ['', '-a', 'a-', 'a b', 'é', 'a'.repeat(40), 'a+repo:x']) assert.ok(!isUserName(s), s);
});

test('AI時代の指標', async () => {
  const at = (iso, extra) => ({ created_at: iso, pull_request: { merged_at: iso }, ...extra });
  const prs = [
    pr('o/a', 1, 'alice', { head: 'claude/x', body: 'Generated with Claude Code' }), // 二重に数えない
    pr('o/a', 2, 'alice', { head: 'codex/y', approved: true }),
    pr('o/a', 3, 'alice', { body: 'Co-Authored-By: Claude' }),
    pr('o/a', 4, 'alice', { body: 'claudeの説明を直す' }),
    pr('o/a', 5, 'bob', { created_at: '2026-11-09T22:00:00Z' }),
    pr('o/a', 8, 'bob', { head: 'claude/z' }),
    pr('o/a', 9, 'x', { ...bot('renovate'), head: 'claude/bot' }), // ボットは全体の割合に入れない
    pr('o/a', 6, 'alice', at('2026-06-30T16:00:00Z')), // 日本時間では7月1日。6か月の外は入らない
    pr('o/a', 7, 'alice', at('2026-05-31T14:00:00Z')),
  ];
  const client = start(fakeGitHub(prs, { users: { alice } }));
  const f = await countFactory(client, await count(client, 'alice', '2026-11'));
  assert.deepEqual([f.ai, f.teamAi, f.approved, f.perPerson, f.lead, f.teamLead, f.teamLeadSample], [3, 4, 1, 3, 60, 60, 6]);
  assert.deepEqual(f.trend.map((t) => [t.month, t.count]),
    [['2026-06', 0], ['2026-07', 1], ['2026-08', 0], ['2026-09', 0], ['2026-10', 0], ['2026-11', 4]]);
});

test('前の月が多いときは月ごとに数え、残りを引き算で出す', async () => {
  const prs = [pr('o/a', 0, 'alice')];
  for (let i = 1; i <= 150; i++) prs.push(pr('o/a', i, 'alice', { pull_request: { merged_at: i <= 90 ? '2026-06-10T00:00:00Z' : '2026-09-10T00:00:00Z' } }));
  const client = start(fakeGitHub(prs, { users: { alice } }));
  const f = await countFactory(client, await count(client, 'alice', '2026-11'));
  assert.deepEqual(f.trend.map((t) => t.count), [90, 0, 0, 60, 0, 1]);
});

test('中央値', () => {
  assert.equal(median([]), null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
});
