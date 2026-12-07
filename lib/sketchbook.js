'use strict';

// 安安的素描本：把文字／圖片畫進安安舉著的素描本裡。
// 改寫自 MarkCup-Official/Anan-s-Sketchbook-Chat-Box（MIT）的
// main.py（process_text_and_image）、image_fit_paste.py、text_fit_draw.py。
// 底圖、字型也來自該專案。

const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const { parseText, markBrackets, drawTextInBox } = require('./textLayout');

const ROOT = path.join(__dirname, '..');
const BASE_DIR = path.join(ROOT, 'assets', 'sketchbook');

GlobalFonts.registerFromPath(path.join(ROOT, 'fonts', 'MiSans-Heavy.ttf'), 'AnanSketch');
// 字型缺字時往後找（Linux 主機要裝 fonts-noto-cjk）
const FONT = 'AnanSketch, "Noto Sans CJK TC", "Microsoft JhengHei", "Noto Sans CJK JP", sans-serif';

// 表情差分（原專案的 baseimage_mapping），第一個是預設
const EXPRESSIONS = ['普通', '開心', '生氣', '無語', '臉紅', '病嬌', '閉眼', '難受', '害怕', '激動', '驚訝', '哭泣'];
// 原專案用簡體標籤 #开心#，兩種寫法都認
const SIMPLIFIED = {
  开心: '開心', 生气: '生氣', 无语: '無語', 脸红: '臉紅', 病娇: '病嬌',
  闭眼: '閉眼', 难受: '難受', 激动: '激動', 惊讶: '驚訝',
};

// 文字框 = 素描本的白紙範圍（config.yaml 的 text_box_topleft / image_box_bottomright）
const X1 = 119;
const Y1 = 450;
const X2 = 398;
const Y2 = 625;
const RATIO = (X2 - X1) / (Y2 - Y1);

const TEXT_COLOR = '#000000';
const BRACKET_COLOR = 'rgb(128,0,128)'; // 【】/[] 裡的字：紫色（吾輩的魔法）
const BRACKETS = { '[': ']', '【': '】' };

const baseCache = new Map();
async function getBase(name) {
  if (!baseCache.has(name)) {
    baseCache.set(name, await loadImage(await fs.promises.readFile(path.join(BASE_DIR, `${name}.png`))));
  }
  return baseCache.get(name);
}

function normalizeExpression(name) {
  if (!name) return null;
  const n = SIMPLIFIED[name] || name;
  if (n === '隨機' || n === 'random') return EXPRESSIONS[Math.floor(Math.random() * EXPRESSIONS.length)];
  return EXPRESSIONS.includes(n) ? n : null;
}

// 文字裡的 #開心# 這種標籤會切換表情並從文字中拿掉（原專案的功能）
function extractExpressionTag(text) {
  const m = text.match(/#([^#\s]{1,4})#/);
  if (!m) return { text, expression: null };
  const expression = normalizeExpression(m[1]);
  if (!expression) return { text, expression: null };
  return { text: text.replace(m[0], '').trim(), expression };
}

// paste_image_auto：等比例縮放到「最大但不超過」框（含 padding），置中
function pasteImage(ctx, img, x1, y1, x2, y2, padding = 12) {
  const rw = Math.max(1, x2 - x1 - padding * 2);
  const rh = Math.max(1, y2 - y1 - padding * 2);
  const scale = Math.min(rw / img.width, rh / img.height);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const px = x1 + padding + Math.floor((rw - w) / 2);
  const py = y1 + padding + Math.floor((rh - h) / 2);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, px, py, w, h);
}

async function drawText(ctx, text, x1, y1, x2, y2) {
  const items = markBrackets(await parseText(text), BRACKETS);
  drawTextInBox(ctx, items, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, {
    font: FONT,
    maxSize: 64, // 原專案 max_font_height=64
    minSize: 6,
    color: TEXT_COLOR,
    bracketColor: BRACKET_COLOR,
    align: 'center',
    valign: 'middle',
    lineSpacing: 0.15,
    balance: true,
  });
}

/**
 * @param {object} p
 * @param {string} [p.text]        要寫的字
 * @param {Image}  [p.image]       要畫上去的圖（@napi-rs/canvas Image）
 * @param {string} [p.expression]  表情（EXPRESSIONS 其中之一或「隨機」）
 * @returns {Promise<{ png: Buffer, expression: string }>}
 */
async function renderSketchbook({ text = '', image = null, expression = null } = {}) {
  const tag = extractExpressionTag(text);
  text = tag.text;
  const expr = tag.expression || normalizeExpression(expression) || EXPRESSIONS[0];

  const base = await getBase(expr);
  const canvas = createCanvas(base.width, base.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(base, 0, 0);

  if (image && !text) {
    pasteImage(ctx, image, X1, Y1, X2, Y2);
  } else if (text && !image) {
    await drawText(ctx, text, X1, Y1, X2, Y2);
  } else if (text && image) {
    if (image.height * RATIO > image.width) {
      // 直的圖：左邊放圖、右邊寫字
      const spacing = 10;
      const leftW = Math.floor((X2 - X1) / 2) - spacing / 2;
      pasteImage(ctx, image, X1, Y1, X1 + leftW, Y2);
      await drawText(ctx, text, X1 + leftW + spacing, Y1, X2, Y2);
    } else {
      // 橫的圖：上面放圖、下面寫字
      const textH = Math.min(Math.floor((Y2 - Y1) / 2), 100);
      pasteImage(ctx, image, X1, Y1, X2, Y2 - textH);
      await drawText(ctx, text, X1, Y2 - textH, X2, Y2);
    }
  }

  // 置頂圖層：安安的手指壓在素描本上
  ctx.drawImage(await getBase('overlay'), 0, 0);
  return { png: canvas.toBuffer('image/png'), expression: expr };
}

module.exports = { renderSketchbook, extractExpressionTag, EXPRESSIONS };
