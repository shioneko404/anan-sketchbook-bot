'use strict';

require('dotenv').config();
// 魔女聊天的共用設定（Gemini 金鑰等）放在另一個檔案，.env 的 WITCH_CHAT_ENV 指向它
if (process.env.WITCH_CHAT_ENV) require('dotenv').config({ path: process.env.WITCH_CHAT_ENV });
const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  ContextMenuCommandBuilder,
  ApplicationCommandType,
  ApplicationIntegrationType,
  InteractionContextType,
  AttachmentBuilder,
  MessageFlags,
  ActivityType,
  REST,
  Routes,
} = require('discord.js');
const { renderSketchbook, EXPRESSIONS } = require('./lib/sketchbook');
const { renderDialogue, CHARACTERS, BACKGROUNDS, expressionLabels } = require('./lib/dialogue');
const { fetchImage, ImageError } = require('./lib/fetchImage');

const { createWitchChat } = require('./lib/witchChat');
const { login } = require('./lib/login');

// 魔女聊天：有填 Gemini 金鑰才要求 GuildMessages＋MessageContent（被 @ 或回覆時讀對話）
const chatOn = Boolean(process.env.GEMINI_CHAT_API_KEY);
const client = new Client({ intents: [GatewayIntentBits.Guilds, ...(chatOn ? [GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] : [])] });
const chat = createWitchChat(client, { dir: __dirname });

const SKETCH_MAX = 150;
const DIALOGUE_MAX = 200;
const CONTEXT_MENU_NAME = '寫在安安的素描本上';
const EPHEMERAL = MessageFlags.Ephemeral;
const MAX_UPLOAD = 10 * 1024 * 1024;

// 安安不開口，錯誤訊息都是「素描本上寫著……」
const say = (text) => `📒 *（安安默默舉起素描本，上面寫著：「${text}」）*`;

function applyPresence() {
  try {
    client.user?.setPresence({
      status: 'online',
      activities: [{ name: '在素描本上寫字', type: ActivityType.Playing }],
    });
  } catch (err) {
    console.error('setPresence failed:', err.message);
  }
}

// 把提及代碼換成看得懂的名字；自訂表情 <:名字:ID> 保留，畫圖時會變成表情圖片
function cleanText(text, guild) {
  return text
    .replace(/<@!?(\d+)>/g, (m, id) => {
      const member = guild?.members?.cache.get(id);
      const user = client.users.cache.get(id);
      return `@${member?.displayName ?? user?.displayName ?? '某人'}`;
    })
    .replace(/<@&(\d+)>/g, (m, id) => `@${guild?.roles?.cache.get(id)?.name ?? '身分組'}`)
    .replace(/<#(\d+)>/g, (m, id) => `#${guild?.channels?.cache.get(id)?.name ?? '頻道'}`)
    .replace(/<\/([^:>]+):\d+>/g, '/$1')
    .replace(/<t:(\d+)(?::\w)?>/g, (m, s) => new Date(Number(s) * 1000).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }))
    .replace(/\r/g, '')
    .trim();
}

// 伺服器、私訊、群組私訊都能用；也可以安裝成「個人應用程式」
const everywhere = (b) =>
  b
    .setIntegrationTypes([ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall])
    .setContexts([InteractionContextType.Guild, InteractionContextType.BotDM, InteractionContextType.PrivateChannel]);

const commands = [
  everywhere(
    new SlashCommandBuilder()
      .setName('sketchbook')
      .setDescription('請安安把字或圖片畫在素描本上舉起來')
      .addStringOption((o) =>
        o
          .setName('內容')
          .setDescription(`要寫的話（最多 ${SKETCH_MAX} 字）；用 [ ] 或【 】括起來的字會變紫色`)
          .setMaxLength(SKETCH_MAX)
      )
      .addStringOption((o) =>
        o
          .setName('表情')
          .setDescription('安安的表情（預設普通）')
          .addChoices(
            { name: '隨機', value: '隨機' },
            ...EXPRESSIONS.map((e) => ({ name: e, value: e }))
          )
      )
      .addAttachmentOption((o) => o.setName('圖片').setDescription('要畫在素描本上的圖片（諾亞幫忙畫的）'))
  ),
  everywhere(
    new SlashCommandBuilder()
      .setName('dialogue')
      .setDescription('產生遊戲裡的對話框圖片')
      .addStringOption((o) =>
        o
          .setName('角色')
          .setDescription('誰在說話')
          .setRequired(true)
          .addChoices(...Object.entries(CHARACTERS).map(([id, c]) => ({ name: c.name, value: id })))
      )
      .addStringOption((o) =>
        o
          .setName('內容')
          .setDescription(`台詞（最多 ${DIALOGUE_MAX} 字）；括號裡的字會塗上角色顏色`)
          .setRequired(true)
          .setMaxLength(DIALOGUE_MAX)
      )
      .addStringOption((o) => o.setName('表情').setDescription('角色表情（預設隨機）').setAutocomplete(true))
      .addStringOption((o) => o.setName('背景').setDescription('背景（預設隨機）').setAutocomplete(true))
      .addAttachmentOption((o) => o.setName('自訂背景').setDescription('用自己的圖片當背景'))
  ),
  everywhere(new ContextMenuCommandBuilder().setName(CONTEXT_MENU_NAME).setType(ApplicationCommandType.Message)),
];

async function registerCommands() {
  try {
    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
    await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), {
      body: commands.map((c) => c.toJSON()),
    });
    console.log(`已註冊指令：/sketchbook、/dialogue、右鍵選單「${CONTEXT_MENU_NAME}」`);
  } catch (err) {
    console.error('註冊指令失敗：', err.message);
  }
}

// 同時畫太多張很吃記憶體（一張對話框要解好幾張大圖），最多兩張一起畫，其他排隊
let running = 0;
const waiting = [];
async function withRenderSlot(fn) {
  if (running >= 2) await new Promise((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

function isImageAttachment(a) {
  return a && (a.contentType?.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(a.name || ''));
}

async function loadAttachment(a) {
  if (!isImageAttachment(a)) throw new ImageError('這不是圖片');
  if (a.size > MAX_UPLOAD) throw new ImageError('圖片太大了，最多 10MB');
  return fetchImage(a.url, { maxBytes: MAX_UPLOAD });
}

// ---------- 自動完成：表情、背景 ----------

function autocomplete(interaction) {
  const focused = interaction.options.getFocused(true);
  const typed = String(focused.value || '').trim();
  let list = [];
  if (focused.name === '表情') {
    const id = interaction.options.getString('角色');
    const labels = expressionLabels(id);
    list = [{ name: '隨機', value: 'random' }, ...labels.map((name, i) => ({ name, value: String(i + 1) }))];
  } else if (focused.name === '背景') {
    list = [
      { name: '隨機', value: 'random' },
      ...Object.entries(BACKGROUNDS).map(([k, name]) => ({ name: `${k} ${name}`, value: k })),
    ];
  }
  if (typed) list = list.filter((o) => o.name.includes(typed) || o.value === typed);
  return interaction.respond(list.slice(0, 25));
}

// 使用者沒從清單選、自己打字時，盡量猜意思；猜不到就隨機
function resolveExpression(id, raw) {
  if (!raw || raw === 'random' || raw === '隨機') return null;
  const n = Number(raw.replace(/\D/g, ''));
  const labels = expressionLabels(id);
  const byName = labels.indexOf(raw);
  if (byName >= 0) return byName + 1;
  return Number.isInteger(n) && n >= 1 && n <= labels.length ? n : null;
}

function resolveBackground(raw) {
  if (!raw || raw === 'random' || raw === '隨機') return null;
  const key = raw.match(/\d+/)?.[0]?.padStart(2, '0');
  if (key && BACKGROUNDS[key]) return key;
  return Object.keys(BACKGROUNDS).find((k) => BACKGROUNDS[k] === raw.trim()) ?? null;
}

// ---------- 指令 ----------

async function handleSketchbook(interaction) {
  const text = cleanText(interaction.options.getString('內容') ?? '', interaction.guild);
  const attachment = interaction.options.getAttachment('圖片');
  if (!text && !attachment) {
    return interaction.reply({ content: say('……要寫字還是要畫圖？至少給吾輩一個。'), flags: EPHEMERAL });
  }
  if (attachment && !isImageAttachment(attachment)) {
    return interaction.reply({ content: say('這不是圖片，吾輩畫不出來。'), flags: EPHEMERAL });
  }
  await interaction.deferReply();
  const image = attachment ? await loadAttachment(attachment) : null;
  const { png } = await withRenderSlot(() =>
    renderSketchbook({ text, image, expression: interaction.options.getString('表情') })
  );
  await interaction.editReply({ files: [new AttachmentBuilder(png, { name: 'sketchbook.png' })] });
}

async function handleDialogue(interaction) {
  const id = interaction.options.getString('角色', true);
  if (!CHARACTERS[id]) return interaction.reply({ content: say('吾輩不認識這個人。'), flags: EPHEMERAL });
  const text = cleanText(interaction.options.getString('內容', true), interaction.guild);
  if (!text) return interaction.reply({ content: say('……台詞是空白的。'), flags: EPHEMERAL });
  const bgAttachment = interaction.options.getAttachment('自訂背景');
  if (bgAttachment && !isImageAttachment(bgAttachment)) {
    return interaction.reply({ content: say('自訂背景要是圖片才行。'), flags: EPHEMERAL });
  }
  await interaction.deferReply();
  const customBackground = bgAttachment ? await loadAttachment(bgAttachment) : null;
  const { image } = await withRenderSlot(() =>
    renderDialogue({
      character: id,
      text,
      expression: resolveExpression(id, interaction.options.getString('表情')),
      background: resolveBackground(interaction.options.getString('背景')),
      customBackground,
    })
  );
  await interaction.editReply({ files: [new AttachmentBuilder(image, { name: 'dialogue.jpg' })] });
}

async function handleContextMenu(interaction) {
  const target = interaction.targetMessage;
  const text = cleanText(target.content || '', interaction.guild);
  const attachment = [...(target.attachments?.values() ?? [])].find(isImageAttachment) ?? null;
  if (!text && !attachment) {
    return interaction.reply({ content: say('這則訊息沒有字也沒有圖……吾輩沒東西可以抄。'), flags: EPHEMERAL });
  }
  if (text.length > SKETCH_MAX) {
    return interaction.reply({ content: say(`太長了，吾輩寫不下。最多 ${SKETCH_MAX} 字。`), flags: EPHEMERAL });
  }
  await interaction.deferReply();
  const image = attachment ? await loadAttachment(attachment) : null;
  const { png } = await withRenderSlot(() => renderSketchbook({ text, image }));
  await interaction.editReply({
    content: `*（安安把 <@${target.author.id}> 說的話抄在素描本上，舉了起來。）*`,
    files: [new AttachmentBuilder(png, { name: 'sketchbook.png' })],
    allowedMentions: { parse: [] },
  });
}

async function onInteraction(interaction) {
  if (interaction.isAutocomplete()) return autocomplete(interaction);
  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === 'sketchbook') return handleSketchbook(interaction);
    if (interaction.commandName === 'dialogue') return handleDialogue(interaction);
  }
  if (interaction.isMessageContextMenuCommand() && interaction.commandName === CONTEXT_MENU_NAME) {
    return handleContextMenu(interaction);
  }
}

client.on('interactionCreate', (interaction) => {
  onInteraction(interaction).catch(async (err) => {
    if (interaction.isAutocomplete()) return; // 自動完成失敗不用回覆
    const known = err instanceof ImageError;
    if (!known) console.error('處理指令失敗：', err);
    const content = say(known ? `${err.message}。` : '……墨水用完了。再試一次。');
    try {
      if (interaction.deferred || interaction.replied) await interaction.editReply({ content, files: [] });
      else await interaction.reply({ content, flags: EPHEMERAL });
    } catch {
      /* 互動已失效就算了，不能讓程式崩潰 */
    }
  });
});

// --- 魔女聊天（只在開放的伺服器、被 @ 或被回覆時）------------------------------
client.on('messageCreate', (message) => {
  chat.handle(message);
});

client.once('clientReady', async () => {
  console.log(`夏目アンアン 已登入：${client.user.tag}`);
  applyPresence();
  await registerCommands();
});

client.on('error', (err) => console.error('Discord client 錯誤：', err));
process.on('unhandledRejection', (err) => console.error('未處理的 Promise 錯誤：', err));

if (require.main === module) {
  login(client, process.env.DISCORD_TOKEN);
}

module.exports = { client, commands, onInteraction, cleanText, resolveExpression, resolveBackground };
