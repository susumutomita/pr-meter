import { count, countFactory, createClient, recentMonths, revertRate, isUserName, shiftMonth } from './count.js';
import { drawCard, monthLabel as label, percent, resultUrl, shareText, xUrl } from './share.js';

const $ = (id) => document.getElementById(id);
const num = (n) => n.toLocaleString('ja-JP');
const months = recentMonths(Date.now(), 13);
let running = null;

/** 数字を1文字ずつ札にして掛ける。value が null なら空の札。 */
function plates(id, value, unit = '', before = '') {
  const el = $(id);
  const text = value === null ? '---' : value;
  const parts = [...text].map((c) => {
    const s = document.createElement('span');
    s.className = `plate${value === null ? ' empty' : ''}${/[,.]/.test(c) ? ' sign' : ''}`;
    s.textContent = value === null ? '' : c;
    s.setAttribute('aria-hidden', 'true');
    return s;
  });
  const words = (t) => {
    const s = document.createElement('span');
    s.className = 'unit';
    s.textContent = t;
    s.setAttribute('aria-hidden', 'true');
    return s;
  };
  if (before) parts.unshift(words(before));
  if (unit) parts.push(words(unit));
  const spoken = document.createElement('span');
  spoken.className = 'sr';
  spoken.textContent = value === null ? 'まだ数えていません' : `${before}${value}${unit}`;
  el.replaceChildren(spoken, ...parts);
}

function status(text, isError = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', isError);
}

function reset() {
  plates('team', null, '件');
  plates('people', null, '人');
  plates('mine', null, '件');
  plates('rate', null);
  $('who').replaceChildren();
  $('team-note').textContent = '関わったリポジトリの合計';
  $('rate-note').textContent = '題名から見つけた目安';
  $('factory').hidden = true;
  $('details').hidden = true;
  $('share').hidden = true;
  $('card').hidden = true;
}

function showWho(user, month) {
  const name = document.createElement('span');
  name.textContent = `${user.login}さん、${label(month)}${month === months[0] ? '（途中）' : ''}`;
  const nodes = [name];
  if (user.avatar) {
    const img = document.createElement('img');
    img.src = user.avatar;
    img.alt = '';
    nodes.unshift(img);
  }
  $('who').replaceChildren(...nodes);
}

function showRate(r) {
  const rate = revertRate(r);
  if (rate) {
    plates('rate', rate.fraction, '', '約');
    $('rate-note').textContent = `題名から見つけた目安。${num(r.reverts.length)}件${r.revertsAtLeast ? '以上' : ''}、${rate.percent}`;
  } else {
    plates('rate', '0', '件');
    $('rate-note').textContent = '題名が「Revert」で始まるPRは見つかりませんでした';
  }
}

function list(id, entries) {
  $(id).replaceChildren(...entries.map(({ text, url }) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = text;
    li.append(a);
    return li;
  }));
}

function showDetails(r) {
  $('repos-title').textContent = `関わったリポジトリ（${num(r.repos.length)}個${r.reposLeftOut ? '。多いので一部だけ数えました' : ''}）`;
  list('repos', r.repos.map((x) => ({ text: x, url: `https://github.com/${x}` })));
  $('reverts-box').hidden = !r.reverts.length;
  $('reverts-title').textContent = `取り消しと数えたPR（${num(r.reverts.length)}件）`;
  list('reverts', r.reverts.map((x) => ({ text: `${x.repo} #${x.number} ${x.title}`, url: x.url })));
  const search = (q) => `https://github.com/search?type=pullrequests&q=${encodeURIComponent(q)}`;
  $('link-team').href = search(r.queries.team);
  $('link-mine').href = search(r.queries.mine);
  $('details').hidden = false;
}

function duration(minutes) {
  if (minutes < 1) return '1分未満';
  if (minutes < 60) return `${Math.round(minutes)}分`;
  if (minutes < 48 * 60) return `${(minutes / 60).toFixed(1)}時間`;
  return `${(minutes / 1440).toFixed(1)}日`;
}

function showFactory(r, f) {
  $('factory').hidden = false;
  const wait = '…';
  const set = (id, text) => { $(id).textContent = text; };
  const share = (part, whole) => (part === undefined ? wait : percent(part, whole));
  const rate = revertRate(r);
  set('per', `${r.peopleAtLeast ? '最大' : ''}${num(Number(f.perPerson.toFixed(f.perPerson < 10 ? 1 : 0)))}件`);
  set('own', `${num(r.mine)}件`);
  set('team-lead', f.teamLead === null ? '不明' : duration(f.teamLead));
  set('lead', duration(f.lead));
  set('stable', rate ? `約${rate.fraction}` : '0件');
  set('team-ai', share(f.teamAi, r.team));
  set('ai', share(f.ai, r.mine));
  set('unapproved', f.approved === undefined ? ''
    : `承認レビューなしでマージされた個人のPRは${percent(r.mine - f.approved, r.mine)}でした（${num(r.mine)}件のうち${num(r.mine - f.approved)}件）。`);
  const max = Math.max(1, ...(f.trend ?? []).map((t) => t.count));
  const rows = f.trend ?? [-5, -4, -3, -2, -1, 0].map((n) => ({ month: shiftMonth(r.month, n), count: null }));
  $('trend').replaceChildren(...rows.map((t) => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = t.month.replace('-', '/');
    const track = document.createElement('span');
    const bar = document.createElement('span');
    bar.className = 'bar';
    bar.style.display = 'block';
    bar.style.width = `${((t.count ?? 0) / max) * 100}%`;
    track.append(bar);
    const n = document.createElement('b');
    n.textContent = t.count === null ? wait : num(t.count);
    li.append(name, track, n);
    return li;
  }));
}

function showShare(r, f) {
  $('post').href = xUrl(r, f);
  $('share').hidden = false;
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(`${shareText(r, f)}
${resultUrl(r)}`);
      $('copy').textContent = 'コピーしました';
    } catch {
      $('copy').textContent = 'コピーできませんでした';
    }
    setTimeout(() => { $('copy').textContent = '結果をコピー'; }, 2000);
  };
  $('picture').onclick = () => {
    const canvas = document.createElement('canvas');
    drawCard(canvas, r, f);
    canvas.toBlob((blob) => {
      URL.revokeObjectURL($('card-image').src);
      const url = URL.createObjectURL(blob);
      $('card-image').src = url;
      $('card-image').alt = shareText(r, f);
      $('card-save').href = url;
      $('card-save').download = `pr-meter-${r.user.login}-${r.month}.png`;
      $('card').hidden = false;
    }, 'image/png');
  };
}

const MESSAGES = {
  'not-found': (n) => `「${n}」は見つかりませんでした。つづりを確かめてください。非公開にしている人は数えられません。`,
  'not-person': (n) => `「${n}」は組織かボットです。個人のユーザー名を入れてください。`,
  'rate-limit': () => 'GitHubの回数制限が続いています。数分たってから、もう一度押してください。',
  network: () => 'GitHubにつながりませんでした。通信を確かめて、もう一度押してください。',
  github: () => 'GitHubがエラーを返しました。少し待って、もう一度押してください。',
};

async function run(name, month) {
  running?.abort();
  const mine = (running = new AbortController());
  const alive = () => running === mine;
  reset();
  let doing = 'ユーザーを探しています';
  const say = (text) => { doing = text; if (alive()) status(text); };
  const client = createClient({
    fetch: (url, init) => fetch(url, { ...init, signal: mine.signal }),
    sleep: (ms) => new Promise((ok, ng) => {
      if (mine.signal.aborted) { ng(new DOMException('', 'AbortError')); return; }
      const t = setTimeout(ok, ms);
      mine.signal.addEventListener('abort', () => { clearTimeout(t); ng(new DOMException('', 'AbortError')); }, { once: true });
    }),
    onWait: (left) => { if (alive()) status(left ? `${doing}。GitHubの回数制限のため、あと${left}秒待って続けます` : doing); },
  });
  say(doing);
  let result;
  try {
    result = await count(client, name, month, (p) => {
      if (!alive()) return;
      if (p.user) showWho(p.user, month);
      if (p.mine !== undefined) plates('mine', num(p.mine), '件');
      if (p.repos) $('team-note').textContent = `関わったリポジトリ${num(p.repos.length)}個の合計`;
      if (p.team !== undefined) plates('team', num(p.team), '件');
      if (p.people) plates('people', num(p.people), p.step === 'people' || p.peopleAtLeast ? '人以上' : '人');
      say({ mine: '個人のPRを数えています', people: '参加した人を数えています', reverts: '取り消したPRを探しています' }[p.step]);
    });
    if (!alive()) return;
    if (!result.mine) {
      plates('mine', '0', '件');
      status(`${label(month)}に公開リポジトリでマージされたPRはありません。ほかの月も選べます。`);
      return;
    }
    showRate(result);
    showDetails(result);
    showShare(result);
    say('AI時代の指標を数えています');
    const factory = await countFactory(client, result, (f) => {
      if (!alive()) return;
      showFactory(result, f);
      showShare(result, f);
    });
    if (alive()) status(factory.incomplete ? '数え終わりました。GitHubの検索が途中で時間切れになったので、少なめに出ているかもしれません。' : '数え終わりました。');
  } catch (e) {
    if (!alive() || e.name === 'AbortError') return;
    if (!e.kind) console.error(e);
    const text = (MESSAGES[e.kind] ?? MESSAGES.github)(name);
    status(result ? `4つの数字までは数えました。${text}` : text, true);
  }
}

for (const m of months) $('month').add(new Option(`${label(m)}${m === months[0] ? '（途中）' : ''}`, m));

function fromAddress() {
  const p = new URLSearchParams(location.search);
  const month = months.includes(p.get('month')) ? p.get('month') : months[1];
  $('month').value = month;
  const user = (p.get('user') ?? '').trim();
  $('user').value = user;
  if (user) submit(false);
}

function submit(remember) {
  const name = $('user').value.trim().replace(/^@|^https?:\/\/github\.com\//gi, '').replace(/\/.*$/, '');
  $('user').value = name;
  if (!isUserName(name)) {
    running?.abort();
    running = null;
    reset();
    status(name ? 'GitHubのユーザー名は、半角の英数字とハイフンです。' : 'GitHubのユーザー名を入れてください。', true);
    $('user').focus();
    return;
  }
  const month = $('month').value;
  if (remember) {
    try { history.pushState(null, '', `?user=${encodeURIComponent(name)}&month=${month}`); } catch { /* ファイルとして開いたとき */ }
  }
  run(name, month);
}

$('form').addEventListener('submit', (e) => { e.preventDefault(); submit(true); });
$('again').addEventListener('submit', (e) => {
  e.preventDefault();
  $('user').value = $('again-user').value;
  $('again-user').value = '';
  scrollTo({ top: 0 });
  submit(true);
});
$('month').addEventListener('change', () => { if ($('user').value.trim()) submit(true); });
addEventListener('popstate', () => { running?.abort(); running = null; reset(); status(''); fromAddress(); });

reset();
fromAddress();
