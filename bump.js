// 公開の前に動かす。部品のURLの ?v= を1つ上げ、見る人の手元に残った古い部品と混ざらないようにする。
import { readFileSync, writeFileSync } from 'node:fs';

const files = ['index.html', 'ja/index.html', 'app.js', 'share.js'];
const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const next = Math.max(0, ...files.flatMap((f) => [...read(f).matchAll(/\?v=(\d+)/g)].map((m) => Number(m[1])))) + 1;
for (const f of files) {
  writeFileSync(new URL(f, import.meta.url),
    read(f).replace(/((?:from '|href="|src=")(?:\.\.?\/)?[a-z]+\.(?:js|css))(?:\?v=\d+)?(?=['"])/g, `$1?v=${next}`));
}
console.log(`v=${next}`);
