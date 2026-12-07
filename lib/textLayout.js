'use strict';

// 文字排版引擎：自動找最大字級、換行、括號上色、emoji 畫成圖片。
// 改寫自（皆為 MIT 授權，見 THIRD_PARTY_NOTICES.md）：
//   - MarkCup-Official/Anan-s-Sketchbook-Chat-Box 的 text_fit_draw.py
//     （二分搜尋字級、【】/[] 上色、置中對齊）
//   - oplivilqo/manosaba_text_box 的 dll/image_processor.cpp
//     （括號配對堆疊、emoji 用 Noto PNG 圖檔、emoji 大小 = 行高 × 0.9）

const fs = require('fs');
const path = require('path');
const { loadImage } = require('@napi-rs/canvas');
const { fetchImage } = require('./fetchImage');

const EMOJI_DIR = path.join(__dirname, '..', 'assets', 'emoji');
const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });

// Discord 自訂表情 <:名字:ID> / <a:名字:ID>
const CUSTOM_EMOJI_RE = /<(a?):(\w{1,32}):(\d{15,25})>/g;
// 會被當成彩色 emoji 的字（有 emoji 外觀、或帶 FE0F/鍵帽/國旗）
const EMOJI_RE = /\p{Emoji_Presentation}|️|⃣|\p{Regional_Indicator}/u;
// 英數單字不要從中間斷開
const WORD_CHAR_RE = /^[A-Za-z0-9'’_\-]$/;
// 避頭點：這些標點不放在行首
const NO_LINE_START = new Set('，。、！？；：）」』》〉】〕〗”’…—～,.!?;:)]}>'.split(''));

// ---------- emoji 圖片 ----------

const emojiCache = new Map(); // 檔名 → Image | null
const EMOJI_CACHE_MAX = 400;

function emojiFileCandidates(emoji) {
  const cps = [...emoji].map((c) => c.codePointAt(0).toString(16).padStart(4, '0'));
  const noFe0f = cps.filter((c) => c !== 'fe0f');
  const names = [cps.join('_'), noFe0f.join('_'), noFe0f[0]];
  return [...new Set(names)].map((n) => `emoji_u${n}.png`);
}

async function loadEmojiImage(emoji) {
  for (const file of emojiFileCandidates(emoji)) {
    if (emojiCache.has(file)) {
      const hit = emojiCache.get(file);
      if (hit) return hit;
      continue;
    }
    const full = path.join(EMOJI_DIR, file);
    let img = null;
    if (fs.existsSync(full)) {
      try {
        img = await loadImage(await fs.promises.readFile(full));
      } catch {
        img = null;
      }
    }
    if (emojiCache.size >= EMOJI_CACHE_MAX) emojiCache.delete(emojiCache.keys().next().value);
    emojiCache.set(file, img);
    if (img) return img;
  }
  return null;
}

const customCache = new Map(); // emoji ID → Image | null
async function loadCustomEmoji(id) {
  if (customCache.has(id)) return customCache.get(id);
  let img = null;
  try {
    img = await fetchImage(`https://cdn.discordapp.com/emojis/${id}.png?size=128`, {
      maxBytes: 2 * 1024 * 1024,
      timeoutMs: 6000,
    });
  } catch {
    img = null;
  }
  if (customCache.size >= 200) customCache.delete(customCache.keys().next().value);
  customCache.set(id, img);
  return img;
}

// ---------- 解析：文字 → 一個個「字」 ----------
// item: { kind: 'char', text } | { kind: 'emoji', img, text } | { kind: 'newline' }

async function parseText(text) {
  const items = [];
  const pushPlain = (str) => {
    for (const { segment } of segmenter.segment(str)) {
      if (segment === '\n') items.push({ kind: 'newline' });
      else if (segment === '\r') continue;
      else if (EMOJI_RE.test(segment)) items.push({ kind: 'emoji', text: segment, unicode: true });
      else items.push({ kind: 'char', text: segment });
    }
  };

  let last = 0;
  for (const m of text.matchAll(CUSTOM_EMOJI_RE)) {
    pushPlain(text.slice(last, m.index));
    items.push({ kind: 'emoji', text: `:${m[2]}:`, customId: m[3] });
    last = m.index + m[0].length;
  }
  pushPlain(text.slice(last));

  // emoji 先全部載好，畫的時候就不用等
  await Promise.all(
    items
      .filter((it) => it.kind === 'emoji')
      .map(async (it) => {
        it.img = it.customId ? await loadCustomEmoji(it.customId) : await loadEmojiImage(it.text);
      })
  );
  // 載不到圖的 emoji 退回成一般文字（unicode 交給字型畫，自訂表情寫 :名字:）
  return items.map((it) => (it.kind === 'emoji' && !it.img ? { kind: 'char', text: it.text } : it));
}

// ---------- 括號上色 ----------
// pairs: { '【': '】', ... }。用堆疊配對（同 manosaba_text_box），只有配成對的才上色。
function markBrackets(items, pairs) {
  const closers = new Map(Object.entries(pairs).map(([l, r]) => [r, l]));
  const stack = [];
  const ranges = [];
  items.forEach((it, i) => {
    if (it.kind !== 'char') return;
    if (pairs[it.text] !== undefined) {
      stack.push({ i, open: it.text });
    } else if (closers.has(it.text)) {
      const want = closers.get(it.text);
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k].open === want) {
          ranges.push([stack[k].i, i]);
          stack.splice(k, 1);
          break;
        }
      }
    }
  });
  for (const [a, b] of ranges) {
    for (let i = a; i <= b; i++) items[i].bracket = true;
  }
  return items;
}

// ---------- 換行 ----------

// 把字組成「不可拆的單位」：英數單字一組、其他每個字一組
function toUnits(items) {
  const units = [];
  let word = null;
  for (const it of items) {
    if (it.kind === 'char' && WORD_CHAR_RE.test(it.text)) {
      if (!word) {
        word = [];
        units.push(word);
      }
      word.push(it);
    } else {
      word = null;
      units.push([it]);
    }
  }
  return units;
}

function makeMeasurer(ctx, emojiSize) {
  const cache = new Map();
  const charWidth = (t) => {
    if (!cache.has(t)) cache.set(t, ctx.measureText(t).width);
    return cache.get(t);
  };
  const itemWidth = (it) => (it.kind === 'emoji' ? emojiSize : it.kind === 'char' ? charWidth(it.text) : 0);
  const unitWidth = (u) => u.reduce((s, it) => s + itemWidth(it), 0);
  return { itemWidth, unitWidth };
}

function wrapUnits(units, maxWidth, m) {
  const lines = [[]];
  let width = 0;
  const cur = () => lines[lines.length - 1];
  const newLine = () => {
    lines.push([]);
    width = 0;
  };

  for (const unit of units) {
    if (unit[0].kind === 'newline') {
      newLine();
      continue;
    }
    const isSpace = unit.length === 1 && unit[0].kind === 'char' && /^\s$/.test(unit[0].text);
    if (isSpace && cur().length === 0) continue; // 行首不留空白

    let w = m.unitWidth(unit);
    // 單字本身就比一行還寬 → 拆成一個個字
    if (w > maxWidth && unit.length > 1) {
      for (const it of unit) {
        const iw = m.itemWidth(it);
        if (width + iw > maxWidth && cur().length) newLine();
        cur().push(it);
        width += iw;
      }
      continue;
    }
    if (width + w > maxWidth && cur().length) {
      if (isSpace) {
        newLine();
        continue;
      }
      const isPunct = unit.length === 1 && NO_LINE_START.has(unit[0].text);
      if (isPunct && cur().length > 1) {
        // 標點不能在行首 → 把上一個字一起帶到下一行
        const carried = cur().pop();
        newLine();
        cur().push(carried);
        width = m.itemWidth(carried);
      } else {
        newLine();
      }
    }
    cur().push(...unit);
    width += w;
  }
  // 去掉行尾空白
  return lines.map((line) => {
    while (line.length && line[line.length - 1].kind === 'char' && /^\s$/.test(line[line.length - 1].text)) line.pop();
    return line;
  });
}

// 行數不變的前提下把寬度縮窄，讓每行字數平均（避免最後一行只剩一兩個字）
function balanceLines(units, lines, maxWidth, m) {
  if (lines.length < 2) return lines;
  let best = lines;
  for (let w = maxWidth - 4; w >= maxWidth * 0.45; w -= 4) {
    const tryLines = wrapUnits(units, w, m);
    if (tryLines.length !== lines.length) break;
    best = tryLines;
  }
  return best;
}

// ---------- 主函式：在框裡畫字 ----------

/**
 * @param ctx        canvas 2D context
 * @param items      parseText() 的結果（可先 markBrackets）
 * @param box        { x, y, w, h }
 * @param opt.font   字型名稱（CSS font-family 字串）
 * @param opt.maxSize / opt.minSize  字級範圍
 * @param opt.color / opt.bracketColor  文字顏色 / 括號內顏色
 * @param opt.align  'left' | 'center'；opt.valign 'top' | 'middle'
 * @param opt.lineSpacing  行距（anan 素描本 0.15，對話框 0）
 * @param opt.balance  是否平均每行字數
 * @param opt.shadow  { color, x, y } 或 null
 */
function drawTextInBox(ctx, items, box, opt) {
  const {
    font,
    maxSize,
    minSize = 8,
    color = '#000',
    bracketColor = color,
    align = 'center',
    valign = 'middle',
    lineSpacing = 0,
    balance = false,
    shadow = null,
    emojiScale = 0.9,
  } = opt;
  const units = toUnits(items);

  const layout = (size) => {
    ctx.font = `${size}px ${font}`;
    const metric = ctx.measureText('国');
    const ascent = metric.fontBoundingBoxAscent;
    const descent = metric.fontBoundingBoxDescent;
    const glyphH = ascent + descent;
    const lineHeight = glyphH * (1 + lineSpacing);
    const emojiSize = Math.round(glyphH * emojiScale);
    const m = makeMeasurer(ctx, emojiSize);
    const lines = wrapUnits(units, box.w, m);
    const widths = lines.map((l) => l.reduce((s, it) => s + m.itemWidth(it), 0));
    return { size, lines, widths, lineHeight, ascent, glyphH, emojiSize, m };
  };
  const fits = (L) => L.lines.length * L.lineHeight <= box.h && L.widths.every((w) => w <= box.w + 0.5);

  // 二分搜尋能塞進框裡的最大字級
  let lo = minSize;
  let hi = maxSize;
  let best = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const L = layout(mid);
    if (fits(L)) {
      best = L;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (!best) best = layout(minSize); // 最小字級還塞不下：畫到框底為止
  if (balance) {
    ctx.font = `${best.size}px ${font}`;
    best.lines = balanceLines(units, best.lines, box.w, best.m);
    best.widths = best.lines.map((l) => l.reduce((s, it) => s + best.m.itemWidth(it), 0));
  }

  ctx.font = `${best.size}px ${font}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const maxLines = Math.max(1, Math.floor(box.h / best.lineHeight + 0.001));
  const lines = best.lines.slice(0, maxLines);
  const blockH = lines.length * best.lineHeight;
  let y = valign === 'middle' ? box.y + (box.h - blockH) / 2 : box.y;

  lines.forEach((line, li) => {
    const lw = best.widths[li];
    let x = align === 'center' ? box.x + (box.w - lw) / 2 : align === 'right' ? box.x + box.w - lw : box.x;
    const baseline = y + best.ascent;
    // 同顏色連續的字一次畫（保留字距調整）
    let run = '';
    let runColor = null;
    let runX = x;
    const flush = () => {
      if (!run) return;
      if (shadow) {
        ctx.fillStyle = shadow.color;
        ctx.fillText(run, runX + shadow.x, baseline + shadow.y);
      }
      ctx.fillStyle = runColor;
      ctx.fillText(run, runX, baseline);
      run = '';
    };
    for (const it of line) {
      if (it.kind === 'emoji') {
        flush();
        const s = best.emojiSize;
        const ratio = it.img.width / it.img.height || 1;
        const dw = ratio >= 1 ? s : s * ratio;
        const dh = ratio >= 1 ? s / ratio : s;
        ctx.drawImage(it.img, x + (s - dw) / 2, y + (best.glyphH - dh) / 2, dw, dh);
        x += s;
        runX = x;
        continue;
      }
      const c = it.bracket ? bracketColor : color;
      if (c !== runColor) {
        flush();
        runColor = c;
        runX = x;
      }
      run += it.text;
      x += best.m.itemWidth(it);
    }
    flush();
    y += best.lineHeight;
  });
  return { size: best.size, lines: lines.length };
}

module.exports = { parseText, markBrackets, drawTextInBox };
