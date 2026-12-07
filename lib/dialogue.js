'use strict';

// 遊戲對話框：背景 + 角色立繪 + 名牌 + 文字框。
// 改寫自 oplivilqo/manosaba_text_box（MIT）的 config/styles.yml「default」樣式（3:1）、
// core.py（generate_preview）與 dll/image_processor.cpp（各圖層的位置計算、名牌文字）。
// 立繪、背景、文字框、名牌、字型也來自該專案。

const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const { parseText, markBrackets, drawTextInBox } = require('./textLayout');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'assets', 'dialogue');
const DATA = JSON.parse(fs.readFileSync(path.join(DIR, 'data.json'), 'utf8'));
// 沒有立繪資料夾的角色不列出來（例如自架時沒有希羅的立繪）
const CHARACTERS = Object.fromEntries(
  Object.entries(DATA.characters).filter(([id]) => fs.existsSync(path.join(DIR, 'chara', id))),
);
const BACKGROUNDS = DATA.backgrounds;

GlobalFonts.registerFromPath(path.join(ROOT, 'fonts', 'SourceHanSerifCN-Bold.otf'), 'AnanDialogue');
const FONT = 'AnanDialogue, "Noto Serif CJK TC", "Noto Sans CJK TC", "Microsoft JhengHei", serif';

// 畫布：寬 2560，3:1 → 高 854（core.py _calculate_canvas_size）
const W = 2560;
const H = 854;
// 文字區（default 樣式 textbox_x/y/width/height）
const TEXT_BOX = { x: 760, y: 355, w: 1579, h: 445 };
const FONT_SIZE = 90;
const TEXT_COLOR = '#FFFFFF';
// 括號配對（image_processor.cpp 的 lt_bracket_pairs），配到的整段塗上角色顏色
const BRACKETS = {
  '[': ']', '<': '>', '【': '】', '〔': '〕', '「': '」', '『': '』',
  '〖': '〗', '《': '》', '〈': '〉', '“': '”',
};

// CalculatePosition：依 align 決定基準點再加偏移
function place(align, offX, offY, w, h) {
  let x = 0;
  let y = 0;
  if (align.includes('right')) x = W - w;
  else if (align.includes('center')) x = (W - w) / 2;
  if (align.includes('bottom')) y = H - h;
  else if (align.includes('middle')) y = (H - h) / 2;
  return [Math.trunc(x + offX), Math.trunc(y + offY)];
}

async function readImage(file) {
  return loadImage(await fs.promises.readFile(file));
}

// 文字框、名牌底圖每次都一樣，留在記憶體
const shaderCache = new Map();
async function shader(name) {
  if (!shaderCache.has(name)) shaderCache.set(name, await readImage(path.join(DIR, 'shader', `${name}.webp`)));
  return shaderCache.get(name);
}

function rgb([r, g, b]) {
  return `rgb(${r},${g},${b})`;
}

function expressionLabels(id) {
  const c = CHARACTERS[id];
  if (!c) return [];
  return Array.from({ length: c.count }, (_, i) => c.expressions?.[i] ?? `表情 ${i + 1}`);
}

function characterFile(id, n) {
  for (const ext of ['webp', 'png']) {
    const f = path.join(DIR, 'chara', id, `${id} (${n}).${ext}`);
    if (fs.existsSync(f)) return f;
  }
  throw new Error(`找不到立繪：${id} (${n})`);
}

// DrawNameboxWithText：在名牌圖上由左往右畫名字，每段字級不同，基線在高度 65%，
// 第一個字用角色顏色、其餘白色，都帶 2px 黑影
async function drawNamebox(ch) {
  const box = await shader('namebox');
  const canvas = createCanvas(box.width, box.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(box, 0, 0);
  const maxSize = Math.max(...ch.nameParts.map(([, s]) => s));
  const baseline = Math.trunc(box.height * 0.65);
  let x = 270 - maxSize / 2;
  ctx.textBaseline = 'alphabetic';
  ch.nameParts.forEach(([text, size], i) => {
    ctx.font = `${size}px ${FONT}`;
    ctx.fillStyle = '#000';
    ctx.fillText(text, x + 2, baseline + 2);
    ctx.fillStyle = i === 0 ? rgb(ch.color) : '#FFFFFF';
    ctx.fillText(text, x, baseline);
    x += ctx.measureText(text).width;
  });
  return canvas;
}

function drawScaled(ctx, img, align, offX, offY, scale) {
  const w = Math.trunc(img.width * scale);
  const h = Math.trunc(img.height * scale);
  const [x, y] = place(align, offX, offY, w, h);
  ctx.drawImage(img, x, y, w, h);
}

// 使用者自訂背景：等比例放大到蓋滿整張畫布，置中裁切
function drawCover(ctx, img) {
  const s = Math.max(W / img.width, H / img.height);
  const w = img.width * s;
  const h = img.height * s;
  ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
}

const pick = (n) => 1 + Math.floor(Math.random() * n);

/**
 * @param {object} p
 * @param {string} p.character        角色 id（data.json 的 key）
 * @param {string} p.text             台詞
 * @param {number} [p.expression]     表情編號（1 起算），不給就隨機
 * @param {string} [p.background]     背景編號 '01'~'32'，不給就隨機
 * @param {Image}  [p.customBackground] 自訂背景圖
 * @returns {Promise<{ image: Buffer, expression: number, background: string|null }>}
 */
async function renderDialogue({ character, text, expression = null, background = null, customBackground = null }) {
  const ch = CHARACTERS[character];
  if (!ch) throw new Error(`沒有這個角色：${character}`);
  const expr = Number.isInteger(expression) && expression >= 1 && expression <= ch.count ? expression : pick(ch.count);
  const bgKeys = Object.keys(BACKGROUNDS);
  const bg = customBackground ? null : BACKGROUNDS[background] ? background : bgKeys[pick(bgKeys.length) - 1];

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 圖層 0：背景（原尺寸、底部置中）
  if (customBackground) drawCover(ctx, customBackground);
  else drawScaled(ctx, await readImage(path.join(DIR, 'background', `${bg}.webp`)), 'bottom-center', 0, 0, 1);

  // 圖層 1：底部文字框
  drawScaled(ctx, await shader('textbox'), 'bottom-center', 0, 0, 1);

  // 圖層 2：角色立繪（樣式 scale 1.6 × 角色 scale；樣式偏移 + 角色偏移 + 表情個別偏移）
  const chara = await readImage(characterFile(character, expr));
  const offX = ch.offset[0] + (ch.offsetX?.[String(expr)] ?? 0);
  const offY = 50 + ch.offset[1] + (ch.offsetY?.[String(expr)] ?? 0);
  drawScaled(ctx, chara, 'bottom-left', offX, offY, 1.6 * ch.scale);

  // 圖層 3：名牌（放大 1.2 倍，左下往右 450、往上 400）
  drawScaled(ctx, await drawNamebox(ch), 'bottom-left', 450, -400, 1.2);

  // 文字：白字、靠左上，括號裡用角色顏色
  const items = markBrackets(await parseText(text), BRACKETS);
  drawTextInBox(ctx, items, TEXT_BOX, {
    font: FONT,
    maxSize: FONT_SIZE,
    minSize: 12,
    color: TEXT_COLOR,
    bracketColor: rgb(ch.color),
    align: 'left',
    valign: 'top',
    lineSpacing: 0,
  });

  return { image: canvas.toBuffer('image/jpeg', 92), expression: expr, background: bg };
}

module.exports = { renderDialogue, CHARACTERS, BACKGROUNDS, expressionLabels };
