// 火山方舟（Seedream）图像接口的公共部分，run.js（风格试验）和 coaster.js（四件杯垫商品图）共用。
// 零依赖：内置 fetch。密钥只在内存里用，不打印、不落盘。
const fs = require("fs");
const os = require("os");
const path = require("path");

const ENDPOINT = "https://ark.cn-beijing.volces.com/api/v3/images/generations";
const KEY_FILE = path.join(os.homedir(), ".wuxiang", "ark-api-key");
const REQUEST_MS = 180000;

// 模型按保真优先排队；账号没开通的返回 404 ModelNotOpen，换下一个。2026-12 查的方舟「图片生成 API」：
//   5.5 size 总像素 [1280x720, 2880x2880]；5.0 系列 [1280x720, 2048x2048x1.1025]；4.0 到 4096x4096
//   output_format 4.0 不支持（只出 jpeg）；sequential_image_generation 只有 4.0 要显式关
const MODELS = [
  { id: "doubao-seedream-5-5-261028", outputFormat: "jpeg" },
  { id: "doubao-seedream-5-0-pro-260628", outputFormat: "jpeg" },
  { id: "doubao-seedream-5-0-flash-260915", outputFormat: "jpeg" },
  { id: "doubao-seedream-4-0-20260415", outputFormat: null, singleOnly: true },
];

// 读钥匙：文件不在或是空的就停下，不去别处找
function readKey() {
  if (!fs.existsSync(KEY_FILE)) {
    console.error(`找不到密钥文件 ${KEY_FILE}，停下。`);
    process.exit(2);
  }
  const key = fs.readFileSync(KEY_FILE, "utf8").trim();
  if (!key) {
    console.error("密钥文件是空的，停下。");
    process.exit(2);
  }
  return key;
}

// 模型未开通、密钥不对、欠费这类错，再试也是白花钱，整个停下
const FATAL = /未开通|not.?open|not.?enabled|unauthor|forbidden|authentication|欠费|overdue|arrears|model.*not.*(found|exist)|模型.*(不存在|未)/i;

function describeError(status, json, text) {
  const code = json && json.error && json.error.code;
  const message = json && json.error && json.error.message;
  return `HTTP ${status}${code ? ` ${code}` : ""}: ${message || text.slice(0, 300)}`;
}

// 发一次图生图：image 是参考图的 Buffer，size 是精确像素 "宽x高"。返回 { ok, durationMs, httpStatus, img, usage, apiSize, error, fatal }
async function generateImage(key, { model, prompt, image, size, outputFormat = "jpeg", singleOnly = false, requestMs = REQUEST_MS }) {
  const body = {
    model,
    prompt,
    image: `data:image/jpeg;base64,${image.toString("base64")}`,
    size,
    response_format: "b64_json",
    watermark: false, // 默认 true 会在右下角打「AI 生成」
  };
  if (outputFormat) body.output_format = outputFormat;
  if (singleOnly) body.sequential_image_generation = "disabled";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), requestMs);
  const t0 = Date.now();
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    const durationMs = Date.now() - t0;
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    const b64 = json && json.data && json.data[0] && json.data[0].b64_json;
    if (!res.ok || !b64) {
      const error = describeError(res.status, json, text);
      return { ok: false, durationMs, httpStatus: res.status, error, fatal: res.status === 401 || res.status === 403 || FATAL.test(error) };
    }
    return { ok: true, durationMs, httpStatus: res.status, img: Buffer.from(b64, "base64"), usage: json.usage || null, apiSize: json.data[0].size || "", fatal: false };
  } catch (err) {
    return {
      ok: false,
      durationMs: Date.now() - t0,
      httpStatus: 0,
      error: err.name === "AbortError" ? `超过 ${requestMs / 1000}s 没回应` : String((err && err.message) || err),
      fatal: false,
    };
  } finally {
    clearTimeout(timer);
  }
}

// 读 JPEG 的宽高：扫到 SOF 段就取
function jpegSize(buf) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i += 1;
      continue;
    }
    const m = buf[i + 1];
    if (m === 0xff) {
      i += 1;
      continue;
    }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = buf.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  throw new Error("不是 JPEG，读不出尺寸");
}

// 调用日志：一个 JSON 数组，每次调用追加一条，累计不超上限
function readLog(file) {
  try {
    const log = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(log) ? log : [];
  } catch {
    return [];
  }
}
const writeLog = (file, log) => fs.writeFileSync(file, JSON.stringify(log, null, 2));

module.exports = { ENDPOINT, KEY_FILE, REQUEST_MS, MODELS, readKey, FATAL, describeError, generateImage, jpegSize, readLog, writeLog };
