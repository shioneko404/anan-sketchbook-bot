'use strict';

// 下載安安用到的圖片和字型（npm run fetch-assets）。
// 這些素材不放在這個專案裡：角色立繪、背景、文字框是《魔法少女ノ魔女裁判》的遊戲美術，
// 版權屬於遊戲官方。這個程式會從原本提供素材的兩個專案（固定版本）下載壓縮檔，
// 照 scripts/assets-map.json 把需要的檔案放到 assets/ 和 fonts/。
// 只用 Node.js 內建功能，不需要另外安裝東西。

const fs = require('fs');
const path = require('path');
const https = require('https');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const MAP = JSON.parse(fs.readFileSync(path.join(__dirname, 'assets-map.json'), 'utf8'));

function download(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'anan-sketchbook-bot fetch-assets' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(download(new URL(res.headers.location, url).toString(), redirects - 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`下載失敗（HTTP ${res.statusCode}）：${url}`));
      }
      const chunks = [];
      let got = 0;
      res.on('data', (c) => {
        chunks.push(c);
        got += c.length;
        process.stdout.write(`\r  已下載 ${(got / 1048576).toFixed(1)} MB`);
      });
      res.on('end', () => { process.stdout.write('\n'); resolve(Buffer.concat(chunks)); });
      res.on('error', reject);
    }).on('error', reject);
  });
}

// 讀 tar（含 pax 長檔名），回傳 Map<路徑, 內容>
function untar(buf) {
  const files = new Map();
  let off = 0;
  let paxPath = null;
  const str = (b) => b.toString('utf8').replace(/\0.*$/s, '');
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((x) => x === 0)) break;
    const name = str(h.subarray(0, 100));
    const prefix = str(h.subarray(345, 500));
    const size = parseInt(str(h.subarray(124, 136)).trim() || '0', 8);
    const type = String.fromCharCode(h[156] || 48);
    const body = buf.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') {
      const m = body.toString('utf8').match(/\d+ path=([^\n]*)\n/);
      if (m) paxPath = m[1];
      continue;
    }
    if (type === 'g') continue;
    const full = paxPath || (prefix ? `${prefix}/${name}` : name);
    paxPath = null;
    if (type === '0' || type === '\0') files.set(full.replace(/^[^/]+\//, ''), body); // 去掉最外層資料夾
  }
  return files;
}

async function main() {
  const byRepo = {};
  for (const [dest, [repo, src]] of Object.entries(MAP.files)) {
    (byRepo[repo] ||= []).push([dest, src]);
  }
  let written = 0;
  for (const [repo, list] of Object.entries(byRepo)) {
    const sha = MAP.repos[repo];
    console.log(`下載 ${repo}（${sha.slice(0, 7)}）…`);
    const tar = untar(zlib.gunzipSync(await download(`https://codeload.github.com/${repo}/tar.gz/${sha}`)));
    for (const [dest, src] of list) {
      const data = tar.get(src);
      if (!data) { console.warn(`  找不到 ${src}，跳過`); continue; }
      const out = path.join(ROOT, dest);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, data);
      written++;
    }
  }
  console.log(`完成，放好了 ${written} 個檔案。`);
  console.log('提醒：希羅的對話框立繪原專案只有 PSD 檔，沒有附在這裡，所以 /dialogue 的角色清單不會有希羅。');
}

main().catch((e) => { console.error(e.message); process.exit(1); });
