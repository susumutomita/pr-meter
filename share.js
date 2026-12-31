// 結果を人に見せる形にする。文とURLと画像を作るだけで、投稿はしない。
import { revertRate } from './count.js';

export const SITE = 'https://susumutomita.github.io/pr-meter/';
const num = (n) => n.toLocaleString('ja-JP');
export const percent = (part, whole) => `${part < whole ? Math.floor((part / whole) * 100) : 100}%`;
export const monthLabel = (month) => { const [y, m] = month.split('-'); return `${y}年${Number(m)}月`; };

export const resultUrl = (r) => `${SITE}?user=${encodeURIComponent(r.user.login)}&month=${r.month}`;

export function shareText(r, f) {
  const rate = revertRate(r);
  const lines = [
    `${r.user.login}の${monthLabel(r.month)}`,
    '',
    `📊 全体のマージ済みPR ${num(r.team)}件`,
    `📊 参加した人 ${num(r.people)}人${r.peopleAtLeast ? '以上' : ''}`,
    `📊 個人のマージ済みPR ${num(r.mine)}件`,
    `📊 ロールバック率 ${rate ? `約${rate.fraction}` : '0件'}（目安）`,
  ];
  if (f?.ai !== undefined) lines.push(`🤖 AIの跡があるPR ${f.ai < r.mine ? '少なくとも' : ''}${percent(f.ai, r.mine)}`);
  return [...lines, '', '公開リポジトリだけの数字。あなたは？', '#PRメーター'].join('\n');
}

export const xUrl = (r, f) =>
  `https://x.com/intent/post?text=${encodeURIComponent(shareText(r, f))}&url=${encodeURIComponent(resultUrl(r))}`;

/** 1200×630の画像に、マージ記録表を描く。 */
export function drawCard(canvas, r, f) {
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
  text('マージ記録表', 600, 68, 48, { weight: 800, color: '#ffffff', align: 'center' });
  text(`${r.user.login}、${monthLabel(r.month)}`, 600, 152, 34, { align: 'center', max: 1080 });
  row('月間のマージ済みPR', num(r.team), '件', 238);
  row('開発に参加した人', num(r.people), r.peopleAtLeast ? '人以上' : '人', 322);
  row('個人のマージ済みPR', num(r.mine), '件', 406);
  row('ロールバック率（目安）', rate ? rate.fraction : '0', rate ? '' : '件', 490);
  box(20, 530, 1160, 80, '#005c2e');
  const ai = f?.ai === undefined ? '' : `AIの跡があるPR ${f.ai < r.mine ? '少なくとも' : ''}${percent(f.ai, r.mine)}`;
  text(ai, 60, 582, 32, { color: '#ffd400', weight: 800 });
  text('PRメーター（公開リポジトリだけ）', 1140, 580, 26, { color: '#ffffff', align: 'right' });
}
