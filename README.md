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

- **特權 Intent**：不用開；要用聊天功能才需要開 Message Content Intent。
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

## 聊天（選用）

填了 Gemini API 金鑰，安安就能在你指定的伺服器聊天：有人 @安安 或回覆她的訊息時，她會參考頻道最近的對話（6 小時內、最多 15 則），用原作的個性回話。

- 人設在 `chat/persona.md`；白名單外、今天額滿、忙不過來時的固定台詞在 `chat/lines.json`。想改口吻直接改這兩個檔。
- 角色只聊故事裡的事：回覆裡出現「伺服器」「機器人」「程式」「AI」這類幕後的詞時，會請模型改寫一次，改不掉就把那幾句拿掉（清單在 `lib/witchChat.js` 的 `META_RE`）。
- 金鑰到 [Google AI Studio](https://aistudio.google.com/apikey) 申請，填在 `.env` 的 `GEMINI_CHAT_API_KEY`（其他選項看 `.env.example`）。預設模型 `gemini-3.5-flash-lite`，2026 年 12 月實測一則大約 0.001 美元。
- 只在 `WITCH_CHAT_GUILDS` 列出的伺服器聊天，每個伺服器每天最多 `WITCH_CHAT_DAILY_CAP` 句（預設 100）。其他伺服器 @她只會回一句「這裡沒開放」，不會呼叫 AI、不會花錢。
- 要到 Developer Portal → Bot 打開 **Message Content Intent**（沒填金鑰就不需要）。
- 同時架好幾隻魔女、想讓她們共用每日上限和白名單，就填 `WITCH_CHAT_REDIS_URL`。白名單會改存在 Redis 的 `wc:guilds`，可以用 [典獄長](https://github.com/shioneko404/warden-guide-bot) 的 `/聊天開關` 管理。
- **劇透模式**：預設只知道官方公開的五個魔法（諾亞、亞里沙、雪莉、漢娜、梅露露），其他人的魔法會裝作不知道或帶過。`WITCH_CHAT_SPOILER_GUILDS` 列出的伺服器（或填 `all`）、`WITCH_CHAT_SPOILER_CHANNELS` 列出的頻道會知道全部人的魔法；有填 Redis 時改用典獄長的 `/劇透模式` 切換，可以整個伺服器開，也可以只開某些頻道（討論串跟著上層頻道；選分類的話，底下的頻道都算）。人設裡以 `[劇透]` 開頭的行只在劇透模式出現、`[不劇透]` 開頭的只在一般模式出現。
- **個別伺服器的上限**：有填 Redis 時，可以用典獄長的 `/聊天上限` 替某個伺服器另外設定每天幾句（存在 `wc:caps`），馬上生效；沒設定的伺服器用 `WITCH_CHAT_DAILY_CAP`。
- **分段補充**：預設每天的句數一次給完。`WITCH_CHAT_RESETS` 設成 1 以上的話，每天的句數會平均分成（次數＋1）段（例如每天 200 句、補 3 次 → 每段 50 句），一段用完後過 `WITCH_CHAT_RESET_HOURS` 小時（預設 3）才補下一段，最後一段用完就等隔天（台灣時間 0 點換日）。用完時魔女會說幾點再來（台詞在 `chat/lines.json` 的 `capReachedSoon`，`{time}` 會換成時間）。有填 Redis 時，可以用典獄長的 `/聊天上限`「分段重置」替個別伺服器另外設定（存在 `wc:refill`）。
- **魔女化**：人設裡有 `【魔女化的導火線】` 的魔女，在每個伺服器有一個魔女化數值，大家說的話一起累積（模型回話時順便評這句話踩到她導火線的程度，沒人刺激時慢慢退）。超過門檻就魔女化：改用 `【魔女化之後】` 的樣子說話，並把說了最後那句話的人禁言 1 分鐘（機器人要有「禁言成員（Timeout Members）」權限；管理員和伺服器擁有者禁言不了）。`chat/config.json` 設了 `"healer": true` 的魔女（梅露露）會在 1～2 分鐘後出來治好她；梅露露不在那個伺服器的話，10 分鐘後自己恢復。魔女之間的通知要靠 Redis（`WITCH_CHAT_REDIS_URL`）。
- 聊天內容會送到 Google Gemini。用免費方案的話，Google 可能拿這些內容改進產品，記得在你的隱私權政策寫清楚。

## 致謝與授權

- 程式改寫自 [MarkCup-Official/Anan-s-Sketchbook-Chat-Box](https://github.com/MarkCup-Official/Anan-s-Sketchbook-Chat-Box) 和 [oplivilqo/manosaba_text_box](https://github.com/oplivilqo/manosaba_text_box)（都是 MIT），詳細來源見 `THIRD_PARTY_NOTICES.md`，授權全文在 `licenses/`。
- 這個專案的程式碼：MIT。字型、emoji 依各自的授權（見 `THIRD_PARTY_NOTICES.md`）。
