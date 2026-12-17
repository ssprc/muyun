// 商家 · AI 写简介：把作品图和已经填的信息交给豆包（火山方舟），拿回「一句亮点」和「物语」的草稿，商家改完再保存。
//
// 配置都在这个云函数的环境变量里，不写进仓库：
//   ARK_API_KEY   火山方舟的 API Key
//   ARK_MODEL     模型 ID 或推理接入点 ID，要在方舟控制台先开通，要有看图的能力
//   ARK_BASE_URL  接口地址，默认 https://ark.cn-beijing.volces.com/api/v3，不填就是它
// 云函数默认 3 秒超时，模型要十几秒，部署后要在控制台把这个函数的超时时间调到 60 秒。
const cloud = require("wx-server-sdk");
const https = require("https");
const { URL } = require("url");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];
const API_KEY = process.env.ARK_API_KEY || "";
const MODEL = process.env.ARK_MODEL || "";
const BASE_URL = (process.env.ARK_BASE_URL || "https://ark.cn-beijing.volces.com/api/v3").replace(/\/+$/, "");
const MAX_IMAGES = 3; // 最多看几张图
const MAX_IMAGE_BYTES = 6 * 1024 * 1024; // 单张图的上限
const REQUEST_MS = 45000; // 等模型的最长时间，要比云函数的超时时间短
const HIGHLIGHT_MAX = 40; // 和表单里的字数上限一致
const STORY_MAX = 300;

const fail = (code, msg) => ({ ok: false, code, msg });

const SYSTEM = [
  "你是独立木器品牌「物相」的档案编辑。每件作品都是独一份的木制小件，你要为它写简介。",
  "只写图片里看得见的，和商家给出的信息。看不出、没给的不要编：不写产地、年代、认证、获奖。",
  "语气克制、具体，像在展签旁轻声介绍。不用「最」「第一」「绝无仅有」这类说法，不用感叹号，不堆形容词。",
].join("\n");

// 给模型看的信息：只带商家填了的，没填的不提
function ask(input) {
  const facts = [
    input.name && `名称：${input.name}`,
    input.seriesName && `商品：${input.seriesName}`,
    input.material && `材质：${input.material}`,
    input.craft && `工艺：${input.craft}`,
  ].filter(Boolean);
  return [
    "请为图片里的这件作品写两段文字。只输出一个 JSON 对象，不要加任何说明。",
    // 商家每件拍正面、反面两张；第三张起是旧档案留下的补充图
    "图片的顺序：第一张是作品的正面，第二张是反面（如果有）。正反面的纹理可能不同，写的时候以正面为主，反面作为补充。",
    facts.length ? `商家给出的信息（以此为准）：\n${facts.join("\n")}` : "",
    '{"highlight": "一句亮点，不超过 30 字，写它最值得注意的一处", "story": "物语，120 到 220 字，讲用料、形制、手作的痕迹和使用时的感受，不分段"}',
  ]
    .filter(Boolean)
    .join("\n");
}

const cut = (s, max) => {
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max).join("") : s;
};
const oneLine = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().replace(/^["「']+|["」']+$/g, "");

// 模型有时把 JSON 包在代码围栏里，或者前后带一句客套话：取第一个 { 到最后一个 } 之间的内容
function parseDraft(text) {
  const raw = String(text || "");
  const from = raw.indexOf("{");
  const to = raw.lastIndexOf("}");
  if (from < 0 || to <= from) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw.slice(from, to + 1));
  } catch (e) {
    return null;
  }
  const highlight = cut(oneLine(parsed.highlight), HIGHLIGHT_MAX);
  const story = cut(oneLine(parsed.story), STORY_MAX);
  if (!highlight && !story) return null;
  // 只写出来一段时不留空栏：亮点取物语的第一句，物语用亮点那一句
  return { highlight: highlight || cut(story.split(/[。！？!?]/)[0], HIGHLIGHT_MAX), story: story || highlight };
}

// 回复的 content 一般是一段文字；有的模型给的是分段数组
function messageText(reply) {
  const content = reply.choices && reply.choices[0] && reply.choices[0].message && reply.choices[0].message.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((part) => (typeof part === "string" ? part : (part && part.text) || "")).join("");
  return "";
}

// 按文件头判断图片格式，判断不出来按 JPEG 算（小程序端压缩后传上来的一般是 JPEG）
function mimeOf(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.length > 12 && buf.slice(0, 4).toString("latin1") === "RIFF" && buf.slice(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return "image/jpeg";
}

// 云函数的运行环境是 Node 16，没有内置的 fetch，直接用 https 发一个 JSON 请求
function postJson(endpoint, headers, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint);
    const payload = JSON.stringify(body);
    const req = https.request(
      {
        hostname: url.hostname,
        port: url.port || 443,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: Object.assign({ "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }, headers),
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString("utf8") }));
      },
    );
    req.setTimeout(REQUEST_MS, () => req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!ADMIN_OPENIDS.includes(OPENID)) return fail("NO_AUTH", "此微信账号无商家权限");
  if (!API_KEY || !MODEL) {
    console.error("[writeIntro] 这个云函数没有配置 ARK_API_KEY 或 ARK_MODEL");
    return fail("AI_OFF", "AI 写简介还没有配置");
  }

  const input = event || {};
  const images = (Array.isArray(input.images) ? input.images : []).filter((f) => typeof f === "string" && /^cloud:\/\//.test(f)).slice(0, MAX_IMAGES);
  if (!images.length) return fail("INVALID", "请先添加作品图");

  // 从云存储取图，转成模型能直接读的 data URL
  const content = [];
  for (const fileID of images) {
    let buffer;
    try {
      ({ fileContent: buffer } = await cloud.downloadFile({ fileID }));
    } catch (err) {
      console.error("[writeIntro] 取作品图失败", fileID, err);
      return fail("AI_IMAGE", "有一张作品图取不到，请重新上传后再试");
    }
    if (!buffer || !buffer.length) return fail("AI_IMAGE", "有一张作品图是空的，请重新上传后再试");
    if (buffer.length > MAX_IMAGE_BYTES) return fail("AI_IMAGE", "有一张作品图太大了，请压缩后再试");
    content.push({ type: "image_url", image_url: { url: `data:${mimeOf(buffer)};base64,${buffer.toString("base64")}` } });
  }
  content.push({
    type: "text",
    text: ask({
      name: oneLine(input.name).slice(0, 40),
      seriesName: oneLine(input.seriesName).slice(0, 30),
      material: oneLine(input.material).slice(0, 20),
      craft: oneLine(input.craft).slice(0, 60),
    }),
  });

  let res;
  try {
    res = await postJson(`${BASE_URL}/chat/completions`, { Authorization: `Bearer ${API_KEY}` }, {
      model: MODEL,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content },
      ],
      temperature: 0.7,
    });
  } catch (err) {
    const timedOut = !!err && err.code === "ETIMEDOUT";
    console.error("[writeIntro] 请求豆包失败", (err && (err.code || err.message)) || err);
    return timedOut ? fail("AI_TIMEOUT", "AI 想得有点久，再试一次") : fail("AI_ERROR", "AI 这会儿没有回应，稍后再试");
  }
  if (res.status !== 200) {
    console.error(`[writeIntro] 豆包返回 ${res.status}`, res.text.slice(0, 500));
    return fail("AI_ERROR", "AI 这会儿没有回应，稍后再试");
  }

  let reply;
  try {
    reply = JSON.parse(res.text);
  } catch (e) {
    console.error("[writeIntro] 豆包返回的不是 JSON", res.text.slice(0, 500));
    return fail("AI_ERROR", "AI 这会儿没有回应，稍后再试");
  }
  if (!reply || reply.error || !reply.choices || !reply.choices.length) {
    console.error("[writeIntro] 豆包没有给出内容", res.text.slice(0, 500));
    return fail("AI_ERROR", "AI 这会儿没有回应，稍后再试");
  }

  const draft = parseDraft(messageText(reply));
  if (!draft) {
    console.error("[writeIntro] 没读懂豆包写的内容", JSON.stringify(reply.choices[0]).slice(0, 800));
    return fail("AI_SHAPE", "AI 写的内容没读懂，再试一次");
  }
  return { ok: true, highlight: draft.highlight, story: draft.story };
};
