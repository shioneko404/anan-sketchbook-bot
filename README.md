# 📓 夏目安安（素描本＆對話框圖產生器）

> 粉絲自製，與《魔法少女ノ魔女裁判》官方無關。其他魔女在 [witch-bots](https://github.com/shioneko404/witch-bots)。

安安不說話，她把想說的寫在素描本上舉起來。也能產生遊戲風格的對話框圖片。

## 指令

| 指令 | 說明 |
|---|---|
| `/sketchbook 內容 [表情] [圖片]` | 請安安把字（最多 150 字）或圖片畫在素描本上。用 `[ ]` 或 `【 】` 括起來的字會變紫色 |
| `/dialogue 角色 內容 [表情] [背景] [自訂背景]` | 產生遊戲對話框圖片（台詞最多 200 字），括號裡的字會塗上角色顏色 |
| 右鍵訊息 →「應用程式」→「寫在安安的素描本上」 | 把那則訊息畫成素描本 |

所有人都能用。

## 架設

照 [共通架設教學](https://github.com/shioneko404/witch-bots#共通架設教學nodejs-的機器人) 做，這隻要多一個步驟：

- **特權 Intent**：不用開。
- **邀請權限數字**：`35840`（看頻道、發訊息、附加檔案）
- `.env` 填 `DISCORD_TOKEN`、`CLIENT_ID`。
- **`npm install` 之後要先下載圖片和字型**（約 120 MB），不然啟動會失敗：

  ```
  npm install
  npm run fetch-assets
  npm start
  ```

### 為什麼圖片要另外下載

角色立繪、背景、文字框、素描本底圖是《魔法少女ノ魔女裁判》的遊戲美術，版權屬於遊戲官方，所以不放在這個專案裡。`npm run fetch-assets` 會從原本提供這些素材的兩個專案（固定在特定版本）下載，照 `scripts/assets-map.json` 放到 `assets/` 和 `fonts/`。

希羅的對話框立繪在原專案只有 PSD 檔，所以 `/dialogue` 的角色清單不會有希羅。自己準備圖片的話，放在 `assets/dialogue/chara/hiro/hiro (1).webp`～`hiro (12).webp` 就會出現。

素材僅供同好二創使用；不要拿去營利，官方要求下架時要移除。

## 致謝與授權

- 程式改寫自 [MarkCup-Official/Anan-s-Sketchbook-Chat-Box](https://github.com/MarkCup-Official/Anan-s-Sketchbook-Chat-Box) 和 [oplivilqo/manosaba_text_box](https://github.com/oplivilqo/manosaba_text_box)（都是 MIT），詳細來源見 `THIRD_PARTY_NOTICES.md`，授權全文在 `licenses/`。
- 這個專案的程式碼：MIT。字型、emoji 依各自的授權（見 `THIRD_PARTY_NOTICES.md`）。
