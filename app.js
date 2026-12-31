import { count, countFactory, createClient, recentMonths, revertRate, isUserName, shiftMonth } from './count.js?v=1';
import { texts } from './lang.js?v=1';
import { badges, drawCard, percent, resultUrl, shareText, xUrl } from './share.js?v=1';

const $ = (id) => document.getElementById(id);
const t = texts[document.documentElement.lang];
const num = (n) => n.toLocaleString('en-US');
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
  spoken.textContent = value === null ? t.notCounted : [before, value, unit].filter(Boolean).join(t.gap);
  el.replaceChildren(spoken, ...parts);
}

function status(text, isError = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', isError);
}

function reset() {
  plates('team', null, t.units.pr);
  plates('people', null, t.units.people);
  plates('mine', null, t.units.pr);
  plates('rate', null);
  $('who').replaceChildren();
  $('team-note').textContent = t.teamNote();
  $('rate-note').textContent = t.rateNote;
  $('factory').hidden = true;
  $('details').hidden = true;
  $('share').hidden = true;
  $('card').hidden = true;
  $('badges').hidden = true;
  $('badge-list').replaceChildren();
}

function showWho(user, month) {
  const name = document.createElement('span');
  name.textContent = t.who(user.login, t.month(month)) + (month === months[0] ? t.soFar : '');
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
    plates('rate', rate.fraction, '', t.units.about);
    $('rate-note').textContent = t.rateFound(r.reverts.length, r.revertsAtLeast, rate.percent);
  } else {
    plates('rate', '0', t.units.pr);
    $('rate-note').textContent = t.rateNone;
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
  $('repos-title').textContent = t.repos(r.repos.length, r.reposLeftOut);
  list('repos', r.repos.map((x) => ({ text: x, url: `https://github.com/${x}` })));
  $('reverts-box').hidden = !r.reverts.length;
  $('reverts-title').textContent = t.reverts(r.reverts.length);
  list('reverts', r.reverts.map((x) => ({ text: `${x.repo} #${x.number} ${x.title}`, url: x.url })));
  const search = (q) => `https://github.com/search?type=pullrequests&q=${encodeURIComponent(q)}`;
  $('link-team').href = search(r.queries.team);
  $('link-mine').href = search(r.queries.mine);
  $('details').hidden = false;
}

function duration(minutes) {
  if (minutes < 1) return t.underMinute;
  if (minutes < 60) return t.minutes(Math.round(minutes));
  if (minutes < 48 * 60) return t.hours((minutes / 60).toFixed(1));
  return t.days((minutes / 1440).toFixed(1));
}

function showFactory(r, f) {
  $('factory').hidden = false;
  const wait = '…';
  const set = (id, text) => { $(id).textContent = text; };
  const share = (part, whole) => (part === undefined ? wait : percent(part, whole));
  const rate = revertRate(r);
  set('per', t[r.peopleAtLeast ? 'atMost' : 'prs'](num(Number(f.perPerson.toFixed(f.perPerson < 10 ? 1 : 0)))));
  set('own', t.prs(num(r.mine)));
  set('team-lead', f.teamLead === null ? t.unknown : duration(f.teamLead));
  set('lead', duration(f.lead));
  set('stable', rate ? t.about(rate.fraction) : t.noReverts);
  set('team-ai', share(f.teamAi, r.team));
  set('ai', share(f.ai, r.mine));
  set('unapproved', f.approved === undefined ? ''
    : t.unapproved(percent(r.mine - f.approved, r.mine), r.mine - f.approved, r.mine));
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

async function copy(button, text, label) {
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = t.copied;
  } catch {
    button.textContent = t.copyFailed;
  }
  setTimeout(() => { button.textContent = label; }, 2000);
}

/** 見本の画像はShields.ioから届く。名前を送ることになるので、ボタンを押すまで読み込まない。 */
function showBadges(r, f) {
  const list = badges(r, f, t, r.month !== months[0]);
  if ($('badge-list').children.length === list.length) return;
  $('badge-list').replaceChildren(...list.map((b) => {
    const li = document.createElement('li');
    const img = document.createElement('img');
    img.src = b.image;
    img.alt = b.alt;
    const note = document.createElement('p');
    note.textContent = b.kind === 'all' ? t.badge.all : t.badge[b.kind](t.month(r.month));
    const code = document.createElement('input');
    code.readOnly = true;
    code.value = b.markdown;
    code.setAttribute('aria-label', `${t.badge.code}: ${b.alt}`);
    code.onfocus = () => code.select();
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = t.badge.copy;
    button.onclick = () => copy(button, b.markdown, t.badge.copy);
    const line = document.createElement('div');
    line.append(code, button);
    li.append(img, note, line);
    return li;
  }));
}

function showShare(r, f) {
  $('post').href = xUrl(r, f, t);
  $('share').hidden = false;
  $('copy').onclick = () => copy($('copy'), `${shareText(r, f, t)}\n${resultUrl(r, t)}`, t.copy);
  $('badge').onclick = () => {
    $('badges').hidden = false;
    showBadges(r, f);
  };
  if (!$('badges').hidden) showBadges(r, f);
  $('picture').onclick = () => {
    const canvas = document.createElement('canvas');
    drawCard(canvas, r, f, t);
    canvas.toBlob((blob) => {
      URL.revokeObjectURL($('card-image').src);
      const url = URL.createObjectURL(blob);
      $('card-image').src = url;
      $('card-image').alt = shareText(r, f, t);
      $('card-save').href = url;
      $('card-save').download = `pr-meter-${r.user.login}-${r.month}.png`;
      $('card').hidden = false;
    }, 'image/png');
  };
}

async function run(name, month) {
  running?.abort();
  const mine = (running = new AbortController());
  const alive = () => running === mine;
  reset();
  let doing = t.steps.user;
  const say = (text) => { doing = text; if (alive()) status(text); };
  const client = createClient({
    fetch: (url, init) => fetch(url, { ...init, signal: mine.signal }),
    sleep: (ms) => new Promise((ok, ng) => {
      if (mine.signal.aborted) { ng(new DOMException('', 'AbortError')); return; }
      const t = setTimeout(ok, ms);
      mine.signal.addEventListener('abort', () => { clearTimeout(t); ng(new DOMException('', 'AbortError')); }, { once: true });
    }),
    onWait: (left) => { if (alive()) status(left ? t.waiting(doing, left) : doing); },
  });
  say(doing);
  let result;
  try {
    result = await count(client, name, month, (p) => {
      if (!alive()) return;
      if (p.user) showWho(p.user, month);
      if (p.mine !== undefined) plates('mine', num(p.mine), t.units.pr);
      if (p.repos) $('team-note').textContent = t.teamNote(p.repos.length);
      if (p.team !== undefined) plates('team', num(p.team), t.units.pr);
      if (p.people) {
        const more = p.step === 'people' || p.peopleAtLeast;
        plates('people', num(p.people), t.units.people + (more ? t.units.atLeastAfter : ''), more ? t.units.atLeastBefore : '');
      }
      say(t.steps[p.step]);
    });
    if (!alive()) return;
    if (!result.mine) {
      plates('mine', '0', t.units.pr);
      status(t.none(t.month(month)));
      return;
    }
    showRate(result);
    showDetails(result);
    showShare(result);
    say(t.steps.factory);
    const factory = await countFactory(client, result, (f) => {
      if (!alive()) return;
      showFactory(result, f);
      showShare(result, f);
    });
    if (alive()) status(factory.incomplete ? t.doneIncomplete : t.done);
  } catch (e) {
    if (!alive() || e.name === 'AbortError') return;
    if (!e.kind) console.error(e);
    const text = (t.errors[e.kind] ?? t.errors.github)(name);
    status(result ? t.partial + text : text, true);
  }
}

for (const m of months) $('month').add(new Option(t.month(m) + (m === months[0] ? t.soFar : ''), m));

/** 言語を切り替えても、見ている結果を引き継ぐ。 */
function keepResultInLanguageLink() {
  $('lang').href = $('lang').getAttribute('href').replace(/\?.*$/, '') + location.search;
}

function fromAddress() {
  const p = new URLSearchParams(location.search);
  const month = months.includes(p.get('month')) ? p.get('month') : months[1];
  $('month').value = month;
  const user = (p.get('user') ?? '').trim();
  keepResultInLanguageLink();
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
    status(name ? t.badName : t.empty, true);
    $('user').focus();
    return;
  }
  const month = $('month').value;
  if (remember) {
    try { history.pushState(null, '', `?user=${encodeURIComponent(name)}&month=${month}`); } catch { /* ファイルとして開いたとき */ }
    keepResultInLanguageLink();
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
