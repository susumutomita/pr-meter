// 結果を人に見せる形にする。文とURLと画像を作るだけで、投稿はしない。
// t は lang.js の texts.en か texts.ja。
import { revertRate } from './count.js?v=1';

export const SITE = 'https://susumutomita.github.io/pr-meter/';
const num = (n) => n.toLocaleString('en-US');
export const percent = (part, whole) => `${part < whole ? Math.floor((part / whole) * 100) : 100}%`;

export const resultUrl = (r, t) => `${SITE}${t.path}?user=${encodeURIComponent(r.user.login)}&month=${r.month}`;

export function shareText(r, f, t) {
  const lines = [
    t.share.title(r.user.login, t.month(r.month)),
    '',
    `📊 ${t.share.team(num(r.team))}`,
    `📊 ${t.share.people(num(r.people), r.peopleAtLeast)}`,
    `📊 ${t.share.mine(num(r.mine))}`,
    `📊 ${t.share.rate(revertRate(r)?.fraction)}`,
  ];
  if (f?.ai !== undefined) lines.push(`🤖 ${t.share.ai(percent(f.ai, r.mine), f.ai < r.mine)}`);
  return [...lines, '', t.share.end, t.share.tag].join('\n');
}

export const xUrl = (r, f, t) =>
  `https://x.com/intent/post?text=${encodeURIComponent(shareText(r, f, t))}&url=${encodeURIComponent(resultUrl(r, t))}`;

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SHIELDS = 'https://img.shields.io';
const COLOR = '007a3d';

/** Shields.ioに、見る人が開いたときのGitHubの検索件数を描かせる。 */
const liveBadge = (query, label) =>
  `${SHIELDS}/github/issues-search?query=${encodeURIComponent(query)}&label=${encodeURIComponent(label)}&color=${COLOR}`;

/** 数えた値をそのまま描く。あとで変わらない。 */
const fixedBadge = (label, value) =>
  `${SHIELDS}/badge/${[label, value].map((s) => encodeURIComponent(s.replace(/-/g, '--').replace(/_/g, '__'))).join('-')}-${COLOR}`;

/**
 * READMEに貼るバッジ。バッジの文はどちらの画面でも英語で、押すと見ている言語の結果が開く。
 * GitHubの検索は「直近30日」のような動く期間を受け付けないので、自動で変わるのは全期間の件数だけ。
 */
export function badges(r, f, t, monthIsOver) {
  const [y, m] = r.month.split('-');
  const month = `${SHORT_MONTHS[Number(m) - 1]} ${y}`;
  const user = encodeURIComponent(r.user.login);
  const list = [
    { kind: 'all', alt: 'Public merged PRs', image: liveBadge(`author:${r.user.login} is:pr is:merged is:public`, 'public merged PRs'), link: `${SITE}${t.path}?user=${user}` },
    { kind: 'month', alt: `Merged PRs in ${month}`, image: liveBadge(r.queries.mine, `merged PRs in ${month}`), link: resultUrl(r, t) },
  ];
  if (monthIsOver && f?.ai !== undefined) {
    const value = `${f.ai < r.mine ? 'at least ' : ''}${percent(f.ai, r.mine)}`;
    list.push({ kind: 'ai', alt: `PRs with AI traces in ${month}: ${value}`, image: fixedBadge(`AI traces in ${month}`, value), link: resultUrl(r, t) });
  }
  return list.map((b) => ({ ...b, markdown: `[![${b.alt}](${b.image})](${b.link})` }));
}

/** 1200×630の画像に、マージ記録表を描く。 */
export function drawCard(canvas, r, f, t) {
  canvas.width = 1200;
  canvas.height = 630;
  const c = canvas.getContext('2d');
  const sans = '"Hiragino Sans","Noto Sans JP","Yu Gothic UI",Meiryo,sans-serif';
  const box = (x, y, w, h, color) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
  const text = (s, x, y, size, { weight = 700, color = '#161a17', align = 'left', max } = {}) => {
    c.font = `${weight} ${size}px ${sans}`;
    c.fillStyle = color;
    c.textAlign = align;
    c.fillText(s, x, y, max);
    return Math.min(c.measureText(s).width, max ?? Infinity);
  };
  const row = (label, value, unit, y) => {
    text(label, 60, y, 34, { weight: 800 });
    let x = 1140;
    if (unit) x -= text(unit, x, y + 8, 28, { align: 'right' }) + 10;
    for (const ch of [...value].reverse()) {
      const sign = /[,.]/.test(ch);
      const w = sign ? 20 : 52;
      x -= w;
      if (!sign) {
        box(x, y - 48, w, 68, '#161a17');
        box(x + 3, y - 45, w - 6, 62, '#ffffff');
      }
      c.font = '800 50px "Helvetica Neue",Arial,sans-serif';
      c.fillStyle = '#161a17';
      c.textAlign = 'center';
      c.fillText(ch, x + w / 2, y + 4);
      x -= 5;
    }
  };
  const rate = revertRate(r);
  box(0, 0, 1200, 630, '#007a3d');
  box(20, 96, 1160, 514, '#ffffff');
  text(t.card.title, 600, 68, 48, { weight: 800, color: '#ffffff', align: 'center' });
  text(t.share.title(r.user.login, t.month(r.month)), 600, 152, 34, { align: 'center', max: 1080 });
  const [team, people, mine, rollback] = t.card.rows;
  row(team, num(r.team), t.units.pr, 238);
  row(people, `${num(r.people)}${r.peopleAtLeast && !t.units.people ? '+' : ''}`, t.units.people + (r.peopleAtLeast ? t.units.atLeastAfter : ''), 322);
  row(mine, num(r.mine), t.units.pr, 406);
  row(rollback, rate ? rate.fraction : '0', rate ? '' : t.units.pr, 490);
  box(20, 530, 1160, 80, '#005c2e');
  if (f?.ai !== undefined) text(t.share.ai(percent(f.ai, r.mine), f.ai < r.mine), 60, 582, 32, { color: '#ffd400', weight: 800 });
  text(t.card.foot, 1140, 580, 26, { color: '#ffffff', align: 'right' });
}
