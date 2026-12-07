# 第三方程式碼與素材來源

## 程式碼（MIT 授權，授權全文在 licenses/）

| 來源 | 用在哪 | 授權 |
|---|---|---|
| [MarkCup-Official/Anan-s-Sketchbook-Chat-Box](https://github.com/MarkCup-Official/Anan-s-Sketchbook-Chat-Box)（commit eff4844） | `lib/sketchbook.js`、`lib/textLayout.js`：素描本文字框位置、圖文排版規則、自動縮字級、【】/[] 上色 | MIT © 2025 HZBHZB1234 |
| [oplivilqo/manosaba_text_box](https://github.com/oplivilqo/manosaba_text_box)（commit becf3fe） | `lib/dialogue.js`、`lib/textLayout.js`：對話框各圖層位置、名牌文字、括號配對、emoji 圖檔 | MIT © 2025 oplivilqo |

原專案是 Python 桌面工具，這裡改寫成 Node.js（@napi-rs/canvas）版的 Discord 指令。

## 字型

- `fonts/SourceHanSerifCN-Bold.otf`：思源宋體（Source Han Serif），SIL Open Font License 1.1（licenses/OFL.txt），取自 manosaba_text_box。
- `fonts/MiSans-Heavy.ttf`：小米 MiSans，取自 Anan-s-Sketchbook-Chat-Box，依 MiSans 字型授權免費使用。

## 圖片

- `assets/emoji/`：Google Noto Emoji PNG，SIL Open Font License 1.1，取自 manosaba_text_box。
- `assets/sketchbook/`（安安舉素描本的底圖）、`assets/dialogue/chara/`（角色立繪）、
  `assets/dialogue/background/`（背景）、`assets/dialogue/shader/`（文字框、名牌）：
  取自上面兩個專案，是《魔法少女ノ魔女裁判》的遊戲美術，**版權屬於遊戲官方，不在 MIT 授權範圍內**。
  僅供同好二創使用；不要拿去營利，官方要求下架時要移除。
- `assets/dialogue/chara/hiro/`：從 manosaba_text_box 的 `hiro.psd`（正臉、常服）合成出 12 個表情。
