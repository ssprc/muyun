// 商品图风格试验：拿 4 张场景照试火山方舟 Seedream 的生成式编辑，看木纹和颜色能不能保住、能统一到什么程度。
// 每张样本出两版：A 最保真（只换背景和光线，构图不动）、B 最统一（45° 俯拍、居中、占 70%、正方形）。
// 用法：node tools/photo-style/run.js                       跑全部 4 张 × 2 版
//      node tools/photo-style/run.js --only 01-A             只跑这一张这一版
//      node tools/photo-style/run.js --model <模型ID> --only 01-A  用这个模型试一发
//      node tools/photo-style/run.js --gap 150            两次调用之间隔 150 秒（5.5 刚开通时连发会偶发 ModelNotOpen）
//   不给 --model 就用日志里最近一次成功的那个模型，日志里没有就用 MODELS 里的第一个。
//   密钥从 ~/.wuxiang/ark-api-key 读（一行），样本从 ~/Documents/物相-原片样本/样本-0n.jpg 读，
//   结果写到同级 输出/：样本-0n-A.jpg、样本-0n-B.jpg、对比.html、调用日志.json。这些都不进 git。
//   已经成功出过的（文件在、日志里有 ok）会跳过，重跑只补缺的和重试失败的；总调用累计不超过 16 次。
//   长边压到 1080 以内用的是 macOS 自带的 sips。
//   接口、模型排队、读钥匙、日志都在同目录的 ark.js 里。
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { MODELS, readKey, generateImage, jpegSize, readLog, writeLog } = require("./ark.js");

const SAMPLE_DIR = path.join(os.homedir(), "Documents", "物相-原片样本");
const OUT_DIR = path.join(SAMPLE_DIR, "输出");
const LOG_FILE = path.join(OUT_DIR, "调用日志.json");
const HTML_FILE = path.join(OUT_DIR, "对比.html");

const MAX_CALLS = 16;
const LONG_EDGE = 1080;

// 原片都是 1500×2000。crop 是杯垫在原片里的正方形区域 [x, y, 边长]，对比页用它做主体放大。
// cropA 是 A 版出图里杯垫的区域，按宽高的比例 [x, y, 宽, 高]，按实际出图手量的：模型会把主体放大、上移，沿用原片的裁切会切掉。
const SAMPLES = [
  { id: "01", crop: [265, 755, 900], cropA: [0.18, 0.385, 0.6, 0.45], note: "" },
  { id: "02", crop: [290, 805, 850], cropA: [0.065, 0.18, 0.85, 0.64], note: "只取玩偶正下方那一片杯垫，右上角的几片不要。" },
  { id: "03", crop: [300, 785, 900], cropA: [0.075, 0.17, 0.85, 0.64], note: "" },
  { id: "04", crop: [410, 725, 760], cropA: [0.245, 0.345, 0.55, 0.41], note: "画面里有两片杯垫，只取中间那一片完整的深色杯垫，左边被裁掉的那一片不要。" },
];
// 对照图里和正式 A 版构图差得多的，单独给裁切
const COMPARE_CROP = {
  "样本-01-A-5.5.jpg": [0.06, 0.19, 0.88, 0.66],
};

const VERSIONS = {
  A: {
    label: "A 版 · 最保真",
    size: "1152x1536",
    framing: "保持原片的拍摄视角、朝向，以及杯垫在画面里的位置和大小，不旋转、不移动、不缩放、不重新构图。竖幅 3:4 画面。",
    crop: null, // 和原片同一比例，沿用原片的裁切
  },
  B: {
    label: "B 版 · 最统一",
    size: "1536x1536",
    framing: "重新构图：45 度俯拍，杯垫居中，占画面约 70%，正方形画面。",
    crop: [0.1, 0.1, 0.8, 0.8], // 主体居中，裁中间 80%
  },
};

const KEEP = "杯垫的木纹走向、双色分界（如有）、雕刻刀痕、边缘、磨损、颜色、光泽、表面细节完全保留原片的样子，不要美化、不要增减细节、不要补全原片里被挡住的部分。保持真实照片的质感，不要插画或 3D 渲染感。";

function promptOf(version, note) {
  return [
    `图里叶子形的木制杯垫是唯一主体。把它从原场景里单独拿出来，放到纯黑背景上，改用单一顶部光源照明，光线均匀柔和，背景只剩纯黑。${note}`,
    VERSIONS[version].framing,
    KEEP,
    "去掉桌面、饮料、纸巾、玩偶等其他所有物品。",
  ].join("");
}

// 发一次：参考图是原片，指令按版本拼
async function generate(key, model, sample, version) {
  const source = fs.readFileSync(path.join(SAMPLE_DIR, `样本-${sample.id}.jpg`));
  return generateImage(key, {
    model: model.id,
    prompt: promptOf(version, sample.note),
    image: source,
    size: VERSIONS[version].size,
    outputFormat: model.outputFormat,
    singleOnly: model.singleOnly,
  });
}

function saveImage(img, file) {
  fs.writeFileSync(file, img);
  const before = jpegSize(img);
  if (Math.max(before.w, before.h) > LONG_EDGE) {
    try {
      execFileSync("sips", ["-Z", String(LONG_EDGE), "-s", "format", "jpeg", "-s", "formatOptions", "92", file], { stdio: "ignore" });
    } catch (err) {
      console.warn(`  sips 缩图失败，保留原尺寸：${err.message}`);
    }
  }
  return { before, after: jpegSize(fs.readFileSync(file)) };
}

async function runJob(key, model, log, sample, version) {
  const file = `样本-${sample.id}-${version}.jpg`;
  console.log(`→ ${file}  ${model.id}  请求中…`);
  const r = await generate(key, model, sample, version);
  const entry = {
    at: new Date().toISOString(),
    sample: `样本-${sample.id}`,
    version,
    file,
    model: model.id,
    requestSize: VERSIONS[version].size,
    status: r.ok ? "ok" : "error",
    httpStatus: r.httpStatus,
    durationMs: r.durationMs,
    outputBytes: r.ok ? r.img.length : 0,
    apiSize: r.apiSize || "",
    usage: r.usage || null,
    error: r.ok ? "" : r.error,
  };
  if (r.ok) {
    const { before, after } = saveImage(r.img, path.join(OUT_DIR, file));
    entry.apiSize = `${before.w}x${before.h}`;
    entry.finalSize = `${after.w}x${after.h}`;
    entry.finalBytes = fs.statSync(path.join(OUT_DIR, file)).size;
    console.log(`  ✓ ${entry.finalSize}，${(r.durationMs / 1000).toFixed(1)}s，${(entry.finalBytes / 1024).toFixed(0)}KB`);
  } else {
    console.log(`  ✗ ${r.error}`);
  }
  log.push(entry);
  writeLog(LOG_FILE, log);
  return { ok: r.ok, fatal: !!r.fatal };
}

// 放大裁切：用背景图定位。crop 是相对宽高的比例 [x, y, w, h]
function cropStyle(rel, crop) {
  const { w, h } = jpegSize(fs.readFileSync(path.join(OUT_DIR, rel)));
  const bw = crop[2] * w;
  const bh = crop[3] * h;
  const size = `${(w / bw) * 100}% ${(h / bh) * 100}%`;
  const px = w > bw ? `${((crop[0] * w) / (w - bw)) * 100}%` : "0%";
  const py = h > bh ? `${((crop[1] * h) / (h - bh)) * 100}%` : "0%";
  return `background-image:url('${encodeURI(rel)}');background-size:${size};background-position:${px} ${py}`;
}

function column(title, rel, crop, note) {
  const full = path.join(OUT_DIR, rel);
  if (!rel || !fs.existsSync(full)) {
    return `<div class="col"><h3>${title}</h3><div class="miss">没有出图</div>${note}</div>`;
  }
  const { w, h } = jpegSize(fs.readFileSync(full));
  const kb = (fs.statSync(full).size / 1024).toFixed(0);
  return `<div class="col"><h3>${title}</h3><div class="full"><img src="${encodeURI(rel)}" alt="${title}"></div><div class="zoom" style="${cropStyle(rel, crop)}"></div><div class="cap">${w}×${h} · ${kb}KB</div>${note}</div>`;
}

// 原片的裁切换成比例
const origCropOf = (s) => [s.crop[0] / 1500, s.crop[1] / 2000, s.crop[2] / 1500, s.crop[2] / 2000];

// 对照行：日志里 compare 为 true 的（换模型之前出的），按模型一行，A、B 各对齐在自己的列下
function compareRows(s, log) {
  const entries = log.filter((e) => e.compare && e.status === "ok" && e.sample === `样本-${s.id}`);
  if (!entries.length) return "";
  return [...new Set(entries.map((e) => e.model))]
    .map((model) => {
      const file = (v) => {
        const e = entries.find((x) => x.model === model && x.version === v);
        return e ? e.file : "";
      };
      const a = file("A");
      return `<div class="grid compare"><div class="col head"><h3>对照 · ${model}</h3><div class="cap">换模型之前出的，留着比对，不算正式结果</div></div>${column(
        `A 版 · ${model}`,
        a,
        COMPARE_CROP[a] || s.cropA,
        "",
      )}${column(`B 版 · ${model}`, file("B"), VERSIONS.B.crop, "")}</div>`;
    })
    .join("\n");
}

function writeHtml(log) {
  const okCalls = log.filter((e) => e.status === "ok").length;
  const errCalls = log.length - okCalls;
  const used = [...new Set(log.filter((e) => e.status === "ok").map((e) => e.model))];
  const models = used.length ? used.join("、") : "（还没有成功出图）";
  const sections = SAMPLES.map((s) => {
    const origCrop = origCropOf(s);
    const errs = log.filter((e) => e.sample === `样本-${s.id}` && e.status === "error");
    const errNote = errs.length ? `<div class="cap err">失败 ${errs.length} 次：${errs.map((e) => e.error).join("；")}</div>` : "";
    return `<section class="sample"><h2>样本-${s.id}</h2><div class="grid">${column("原片", `../样本-${s.id}.jpg`, origCrop, "")}${column(
      VERSIONS.A.label,
      `样本-${s.id}-A.jpg`,
      s.cropA,
      "",
    )}${column(VERSIONS.B.label, `样本-${s.id}-B.jpg`, VERSIONS.B.crop, "")}</div>${compareRows(s, log)}${errNote}</section>`;
  }).join("\n");
  const prompts = Object.keys(VERSIONS)
    .map((v) => `<p><b>${VERSIONS[v].label}</b>（size ${VERSIONS[v].size}）</p><pre>${promptOf(v, "{样本备注}")}</pre>`)
    .join("\n");
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>商品图风格试验 · 对比</title>
<style>
body{margin:0;padding:24px;background:#111;color:#ddd;font:14px/1.5 -apple-system,"PingFang SC","Helvetica Neue",sans-serif}
h1{font-size:20px;font-weight:600;margin:0 0 4px}
.meta{color:#888;margin-bottom:20px}
.sample{margin-bottom:40px}
.sample h2{font-size:16px;font-weight:600;margin:0 0 12px;border-left:3px solid #c9a27e;padding-left:10px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.col{background:#1a1a1a;border-radius:8px;padding:12px}
.col h3{font-size:13px;font-weight:600;margin:0 0 8px;color:#bbb}
.full{height:420px;display:flex;align-items:center;justify-content:center;background:#000;border-radius:4px;overflow:hidden}
.full img{max-width:100%;max-height:100%;object-fit:contain}
.miss{height:420px;display:flex;align-items:center;justify-content:center;color:#666;background:#000;border-radius:4px}
.zoom{width:100%;aspect-ratio:1/1;margin-top:12px;border-radius:4px;background-repeat:no-repeat;background-color:#000}
.cap{font-size:12px;color:#777;margin-top:6px}
.cap.err{color:#d08c5a;margin-top:8px}
.compare{margin-top:12px}
.col.head{display:flex;flex-direction:column;justify-content:center;background:#151515}
details{margin-top:32px;color:#aaa}pre{white-space:pre-wrap;font-size:12px;color:#999;background:#1a1a1a;padding:10px;border-radius:6px}
</style></head><body>
<h1>商品图统一风格 · Seedream 生成式编辑试验</h1>
<div class="meta">模型 ${models} · 调用 ${log.length} 次（成功 ${okCalls}，失败 ${errCalls}）· 每张下面是主体放大裁切 · ${new Date().toLocaleString("zh-CN")}</div>
${sections}
<details><summary>发给模型的指令</summary>${prompts}</details>
</body></html>`;
  fs.writeFileSync(HTML_FILE, html);
  console.log(`对比页：${HTML_FILE}`);
}

async function main() {
  const key = readKey();
  for (const s of SAMPLES) {
    if (!fs.existsSync(path.join(SAMPLE_DIR, `样本-${s.id}.jpg`))) {
      console.error(`找不到样本 样本-${s.id}.jpg，停下。`);
      process.exit(2);
    }
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const log = readLog(LOG_FILE);
  if (log.length) console.log(`日志里已有 ${log.length} 次调用，上限 ${MAX_CALLS}。`);
  const arg = (name) => {
    const i = process.argv.indexOf(name);
    return i > -1 ? process.argv[i + 1] || "" : "";
  };
  const only = arg("--only");
  const modelArg = arg("--model");
  const gap = Number(arg("--gap")) || 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const jobs = [];
  for (const s of SAMPLES) for (const v of Object.keys(VERSIONS)) jobs.push({ s, v });
  const queue = only ? jobs.filter((j) => `样本-${j.s.id}-${j.v}` === only || `${j.s.id}-${j.v}` === only) : jobs;
  if (only && !queue.length) {
    console.error(`--only ${only} 没有对应的任务，像这样写：01-A、04-B。`);
    process.exit(2);
  }
  // 模型：--model 优先；不然用日志里最近一次成功的正式图的；再不然用排队第一个
  const lastOk = [...log].reverse().find((e) => e.status === "ok" && !e.compare);
  const modelId = modelArg || (lastOk && lastOk.model) || MODELS[0].id;
  const model = MODELS.find((m) => m.id === modelId) || { id: modelId, outputFormat: "jpeg" };
  console.log(`模型：${model.id}`);

  // 正式图：不带 compare 标记的成功记录才算
  const isDone = (job) => {
    const file = `样本-${job.s.id}-${job.v}.jpg`;
    return fs.existsSync(path.join(OUT_DIR, file)) && log.some((e) => e.file === file && e.status === "ok" && !e.compare);
  };
  const failed = [];
  let fatal = false;

  let calls = 0;
  for (const job of queue) {
    if (isDone(job)) {
      console.log(`跳过 样本-${job.s.id}-${job.v}.jpg（已有）`);
      continue;
    }
    if (log.length >= MAX_CALLS) {
      console.log(`调用次数到 ${MAX_CALLS}，停。`);
      fatal = true;
      break;
    }
    if (gap && calls) {
      console.log(`等 ${gap}s 再发…`);
      await sleep(gap * 1000);
    }
    calls += 1;
    const r = await runJob(key, model, log, job.s, job.v);
    if (!r.ok) failed.push(job);
    if (r.fatal) {
      fatal = true;
      console.error("这是模型未开通 / 密钥 / 欠费一类的问题，重试没意义，整个停下。");
      break;
    }
  }
  if (!fatal) {
    for (const job of failed) {
      if (log.length >= MAX_CALLS) {
        console.log(`调用次数到 ${MAX_CALLS}，不再重试。`);
        break;
      }
      console.log(`重试 样本-${job.s.id}-${job.v}`);
      if (gap) await sleep(gap * 1000);
      await runJob(key, model, log, job.s, job.v);
    }
  }

  writeHtml(log);
  const okCalls = log.filter((e) => e.status === "ok").length;
  console.log(`完成：调用 ${log.length} 次，成功 ${okCalls} 次。`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
