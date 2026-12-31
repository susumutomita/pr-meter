// GitHubの公開データから4つの数字を数える。画面には触らない。
const API = 'https://api.github.com';
const MAX_URL = 7500; // これより長いURLはGitHubが受け付けない（実測で約8,000文字）
const MAX_REPO_CHARS = 3500; // 参加者を除外する条件のために余白を残す
const MAX_PEOPLE_REQUESTS = 8;
const MAX_REPO_REQUESTS = 6;
const MAX_REVERT_PAGES = 3;

export class CountError extends Error {
  constructor(kind, message) {
    super(message ?? kind);
    this.kind = kind; // not-found | not-person | rate-limit | network | github
  }
}

/** "2026-12" を、日本時間の月初から月末までの検索条件にする。 */
export function mergedIn(month) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `merged:${month}-01T00:00:00+09:00..${month}-${last}T23:59:59+09:00`;
}

/** 日本時間で数えた最近の月。先頭が今月。 */
export function recentMonths(now, count) {
  const jst = new Date(now + 9 * 3600e3);
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
}

export const isUserName = (s) => /^[a-z\d](?:[a-z\d]|[-_](?=[a-z\d])){0,38}$/i.test(s);

/** 変更の取り消しと読める題名か。取り消しの取り消しと、別ブランチへの写しは数えない。 */
export function isRevert(title) {
  if (/cherry[- ]?pick|backport/i.test(title)) return false;
  if (/revert\s+["'“「]?\s*revert\b/i.test(title)) return false;
  return /^\s*(?:\[[^\]]*\]\s*|[\w@][\w@ ./(),-]*!?:\s*)*(?:(?:clean|partial(?:ly)?)\s+)?revert(?:s|ed|ing)?\b/i.test(title);
}

const repoOf = (item) => item.repository_url.split('/repos/')[1];

function authorOf(item) {
  const u = item.user;
  if (!u) return null;
  if (u.type === 'Bot') return { key: `app/${u.html_url.split('/').pop()}`, bot: true };
  return { key: u.login, bot: /(?:^|[-_])(?:ro)?bot$/i.test(u.login) };
}

const openAndMerge = (i) => ({ opened: i.created_at, merged: i.pull_request.merged_at });

const searchUrl = (q, perPage, page) =>
  `${API}/search/issues?q=${encodeURIComponent(q)}&sort=created&order=desc&per_page=${perPage}&page=${page}`;

/** 回数制限に当たったら、明けるまで待って続ける。 */
export function createClient({ fetch, sleep, now = Date.now, onWait = () => {} }) {
  let searchOpensAt = 0;
  const stats = { requests: 0, incomplete: false };

  async function pause(ms) {
    const s = Math.ceil(Math.min(Math.max(ms, 1000), 65000) / 1000);
    for (let left = s; left > 0; left--) { onWait(left); await sleep(1000); }
    onWait(0);
  }

  async function get(url, { search }) {
    let failures = 0;
    for (;;) {
      if (search && searchOpensAt > now()) await pause(searchOpensAt - now());
      let res;
      try {
        stats.requests++;
        res = await fetch(url, { headers: { Accept: 'application/vnd.github+json' } });
      } catch (e) {
        if (e?.name === 'AbortError') throw e;
        throw new CountError('network');
      }
      const left = res.headers.get('x-ratelimit-remaining');
      const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
      if (search) searchOpensAt = left === '0' ? reset + 1000 : 0;
      if (res.ok) return res.json();
      if (res.status === 404 || res.status === 422) throw new CountError('not-found');
      const limited = res.status === 429 || res.status === 403;
      if (++failures > 3 || (!limited && res.status < 500)) throw new CountError(limited ? 'rate-limit' : 'github');
      if (!limited) { await pause(2000); continue; }
      if (!search) throw new CountError('rate-limit');
      if (left !== '0') { // 短時間に集中したときの別の制限
        searchOpensAt = 0;
        await pause(Number(res.headers.get('retry-after') || 60) * 1000);
      }
    }
  }

  return {
    stats,
    user: (name) => get(`${API}/users/${encodeURIComponent(name)}`, { search: false }),
    async search(q, perPage = 100, page = 1) {
      const r = await get(searchUrl(q, perPage, page), { search: true });
      if (r.incomplete_results) stats.incomplete = true;
      return r;
    },
  };
}

/**
 * 検索1回で見られるのは100件、1つの条件では1,000件まで。
 * 見つけた人（リポジトリ）を条件から外して検索し直すと、少ない回数で全員にたどり着く。
 */
async function discover(client, base, qualifier, keyOf, maxRequests, onFound = () => {}) {
  const found = new Set();
  const items = [];
  let total = 0;
  for (let n = 0; n < maxRequests; n++) {
    const q = base + [...found].map((k) => ` -${qualifier}:${k}`).join('');
    if (searchUrl(q, 100, 1).length > MAX_URL) break;
    const r = await client.search(q);
    if (n === 0) total = r.total_count;
    const before = found.size;
    for (const item of r.items) {
      items.push(item);
      const key = keyOf(item);
      if (key) found.add(key);
    }
    onFound(found.size, total);
    if (r.total_count <= r.items.length) return { found, items, total, complete: true };
    if (found.size === before) break;
  }
  return { found, items, total, complete: false };
}

export async function count(client, name, month, onProgress = () => {}) {
  let user = { login: name };
  try {
    const u = await client.user(name);
    if (u.type !== 'User') throw new CountError('not-person');
    user = { login: u.login, avatar: u.avatar_url };
  } catch (e) {
    // ユーザー情報の回数制限は検索とは別枠。当たっても検索だけで数えられる。
    if (e.kind !== 'rate-limit') throw e;
  }

  const merged = `is:pr is:merged is:public ${mergedIn(month)}`;
  const mineQuery = `author:${user.login} ${merged}`;
  onProgress({ step: 'mine', user });
  const mine = await discover(client, mineQuery, 'repo', repoOf, MAX_REPO_REQUESTS);
  const result = {
    user, month, mine: mine.total, team: 0, people: 0, peopleAtLeast: false, bots: 0,
    reverts: [], revertsAtLeast: false, repos: [], reposLeftOut: false,
    queries: { mine: mineQuery }, incomplete: false,
    // 開いてからマージまでの時間は、新しい順に最大100件で見る
    sample: mine.items.slice(0, 100).map(openAndMerge),
    teamSample: [],
  };
  if (mine.total === 0) return { ...result, incomplete: client.stats.incomplete };

  let repoPart = '';
  for (const repo of mine.found) {
    const next = `${repoPart}repo:${repo} `;
    if (encodeURIComponent(next).length > MAX_REPO_CHARS) break;
    repoPart = next;
    result.repos.push(repo);
  }
  result.reposLeftOut = !mine.complete || result.repos.length < mine.found.size;
  const teamQuery = repoPart + merged;
  result.queries.team = teamQuery;
  onProgress({ step: 'people', mine: mine.total, repos: result.repos, people: 0 });

  const bots = new Set();
  const isBot = (item) => {
    const a = authorOf(item);
    return Boolean(a?.bot && a.key.toLowerCase() !== user.login.toLowerCase());
  };
  const team = await discover(client, teamQuery, 'author', (item) => {
    const a = authorOf(item);
    if (a && isBot(item)) bots.add(a.key);
    return a?.key;
  }, MAX_PEOPLE_REQUESTS, (n) => onProgress({ step: 'people', people: n - bots.size }));

  if (bots.size) {
    result.bots = team.complete && team.items.length === team.total
      ? team.items.filter(isBot).length
      : (await client.search(`${teamQuery} ${[...bots].map((b) => `author:${b}`).join(' ')}`, 1)).total_count;
  }
  result.team = team.total - result.bots;
  result.people = team.found.size - bots.size;
  result.peopleAtLeast = !team.complete;
  // 2回目からの検索は、PRの多い人を外してあって偏る。1回目の100件だけを使う。
  result.teamSample = team.items.slice(0, 100).filter((i) => !isBot(i)).map(openAndMerge);
  onProgress({ step: 'reverts', team: result.team, people: result.people, peopleAtLeast: result.peopleAtLeast });

  result.queries.humans = teamQuery + [...bots].map((b) => ` -author:${b}`).join('');
  result.queries.reverts = `${teamQuery} revert in:title`;
  for (let page = 1; page <= MAX_REVERT_PAGES; page++) {
    const r = await client.search(result.queries.reverts, 100, page);
    for (const item of r.items) {
      if (isRevert(item.title) && !isBot(item)) {
        result.reverts.push({ repo: repoOf(item), number: item.number, title: item.title, url: item.html_url });
      }
    }
    if (page * 100 >= r.total_count) break;
    if (page === MAX_REVERT_PAGES) result.revertsAtLeast = true;
  }
  result.incomplete = client.stats.incomplete;
  return result;
}

/** 「約1/200」と「0.50%」。取り消しが見つからなければ null。 */
export function revertRate({ reverts, team }) {
  if (!reverts.length || !team) return null;
  const percent = (reverts.length / team) * 100;
  return {
    fraction: `1/${Math.round(team / reverts.length).toLocaleString('en-US')}`,
    percent: `${percent < 0.1 ? percent.toFixed(2) : percent.toFixed(1)}%`,
  };
}

// AIのツールが自分で付けるブランチ名と本文の署名。本文に名前が出てくるだけのPRは数えない。
const AI_BRANCHES = ['claude/', 'codex/', 'cursor/', 'copilot/', 'devin/'];
const AI_SIGNATURES = ['Generated with Claude Code', 'Generated by Claude Code', 'Co-Authored-By: Claude',
  'Made with Cursor', 'cursor.com/agents', 'chatgpt.com/codex']; // ORは5つまで

export function median(numbers) {
  if (!numbers.length) return null;
  const s = [...numbers].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function shiftMonth(month, by) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

const monthOf = (iso) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 7);

const leadMinutes = (sample) => median(sample.map((s) => (Date.parse(s.merged) - Date.parse(s.opened)) / 60000));

/** AIの跡があるPR。ブランチ名で見つけた分を外してから署名を探すので、二重には数えない。 */
async function countAi(client, base, total) {
  const byBranch = await client.search(`${base} ${AI_BRANCHES.map((b) => `head:${b}`).join(' ')}`, 1);
  const bySignature = await client.search(
    `${base} ${AI_BRANCHES.map((b) => `-head:${b}`).join(' ')} (${AI_SIGNATURES.map((s) => `"${s}"`).join(' OR ')}) in:body`, 1);
  return Math.min(byBranch.total_count + bySignature.total_count, total);
}

/**
 * 量、速さ、安定、AIの割合の4指標と、承認、6か月の動き。count() の結果を受け取る。
 * 安定（ロールバック率）は count() で数え終わっている。
 */
export async function countFactory(client, result, onProgress = () => {}) {
  const { mine, month, user, team } = result;
  const out = {
    perPerson: team / result.people,
    lead: leadMinutes(result.sample),
    leadSample: result.sample.length,
    teamLead: leadMinutes(result.teamSample),
    teamLeadSample: result.teamSample.length,
  };
  onProgress(out);

  const base = result.queries.mine;
  out.ai = await countAi(client, base, mine);
  onProgress(out);
  // 全員が本人なら、同じ検索を繰り返さない
  out.teamAi = team === mine ? out.ai : await countAi(client, result.queries.humans, team);
  onProgress(out);

  out.approved = Math.min((await client.search(`${base} review:approved`, 1)).total_count, mine);
  onProgress(out);

  // 前の5か月。100件以下なら1回で分かり、多ければ月ごとに数えて残りは引き算で出す。
  const months = [-5, -4, -3, -2, -1].map((n) => shiftMonth(month, n));
  const from = mergedIn(months[0]).split('..')[0];
  const to = mergedIn(months[4]).split('..')[1];
  const author = `author:${user.login} is:pr is:merged is:public`;
  const all = await client.search(`${author} ${from}..${to}`);
  const counts = new Map(months.map((m) => [m, 0]));
  if (all.total_count <= all.items.length) {
    for (const i of all.items) {
      const m = monthOf(i.pull_request.merged_at);
      counts.set(m, (counts.get(m) ?? 0) + 1);
    }
  } else {
    let rest = all.total_count;
    for (const m of months.slice(1)) {
      const n = (await client.search(`${author} ${mergedIn(m)}`, 1)).total_count;
      counts.set(m, n);
      rest -= n;
    }
    counts.set(months[0], Math.max(rest, 0));
  }
  out.trend = [...counts].map(([m, n]) => ({ month: m, count: n })).concat({ month, count: mine });
  out.incomplete = client.stats.incomplete;
  onProgress(out);
  return out;
}
