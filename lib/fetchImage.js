'use strict';

// 從 Discord CDN 下載圖片（使用者上傳的附件、自訂表情）。
// 只接受 Discord 自己的網域，並限制大小、時間與像素數，避免被塞超大圖拖垮主機。

const { loadImage } = require('@napi-rs/canvas');

const ALLOWED_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net']);
const MAX_PIXELS = 40_000_000; // 約 8000×5000

class ImageError extends Error {}

async function fetchImage(url, { maxBytes = 10 * 1024 * 1024, timeoutMs = 10_000 } = {}) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.has(u.hostname)) {
    throw new ImageError('只能讀 Discord 上的圖片');
  }
  const res = await fetch(u, { signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
  if (!res.ok) throw new ImageError(`下載圖片失敗（HTTP ${res.status}）`);
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > maxBytes) throw new ImageError('圖片太大了');

  // 邊讀邊數，超過上限就停
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > maxBytes) throw new ImageError('圖片太大了');
    chunks.push(chunk);
  }
  const img = await loadImage(Buffer.concat(chunks));
  if (!img.width || !img.height) throw new ImageError('看不懂這張圖片');
  if (img.width * img.height > MAX_PIXELS) throw new ImageError('圖片解析度太高了');
  return img;
}

module.exports = { fetchImage, ImageError };
