// 四件龟背竹杯垫的商品图（owner 2026-12-26 定：AI 做图先不接进小程序，本地出图看效果）。两种做法并排给 owner 比：
//   甲、主体保全版（主路，本地不出网）：macOS Vision 抠出杯垫 → 按亮度把镂空缝挖开 → 原像素放到黑底上居中、温和校光。
//      上一轮已证明生成式会重画木纹，商品图要当验货依据，所以这条路是正式方案。
//   乙、生成式版（对照）：方舟 Seedream 5.0-pro，同一把钥匙、同一个接口，输入是甲路同样的紧致裁切。
// 用法：node tools/photo-style/coaster.js              全跑：抠图合成（甲）+ 8 次生成（乙）+ 对比页
//      node tools/photo-style/coaster.js --no-gen     只做甲路，不调方舟
//      node tools/photo-style/coaster.js --only 1-正面  只处理这一面（--no-gen 之外，生成的也只发这一面）
//      node tools/photo-style/coaster.js --force      甲路重做（默认已存在的跳过）
//      node tools/photo-style/coaster.js --label      只给 8 张生成版出带「AI 生成」小字的副本（件N-面-生成-标识.jpg），原图不动
//   样本 ~/Documents/物相-原片样本/杯垫/四件-正面.jpg / 四件-反面.jpg；输出到同级 输出/：
//   件N-正面-保全.jpg、件N-正面-生成.jpg、件N-反面-*.jpg、件N-*-原片.jpg、对比.html、调用日志.json；中间产物在 输出/工作区/。
//   都不进 git。密钥从 ~/.wuxiang/ark-api-key 读（ark.js），不打印。cutout.swift / label.swift 第一次跑会用 swiftc 编到临时目录。
//   出好的图进小程序用 publish.js（第二步，等 owner 确认）。
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { readKey, generateImage, jpegSize, readLog, writeLog } = require("./ark.js");

// ───────── 配置 ─────────
const SRC_DIR = path.join(os.homedir(), "Documents", "物相-原片样本", "杯垫");
const PHOTOS = { 正面: path.join(SRC_DIR, "四件-正面.jpg"), 反面: path.join(SRC_DIR, "四件-反面.jpg") };
const OUT_DIR = path.join(SRC_DIR, "输出");
const WORK_DIR = path.join(OUT_DIR, "工作区");
const LOG_FILE = path.join(OUT_DIR, "调用日志.json");
const HTML_FILE = path.join(OUT_DIR, "对比.html");
const STATS_FILE = path.join(WORK_DIR, "抠图统计.json");

const MODEL = "doubao-seedream-5-0-pro-260628"; // 5.5 开通当天一半 404，这轮不碰
const GEN_SIZE = "1536x1536";
const MAX_CALLS = 12;
const LONG_EDGE = 1080;
const SIZE = 1080;
const FILL = 0.7;
const BG_LEVEL = 10; // #0a0a0a
const GRAY_REF = [40, 40, 260, 260]; // 原片左上角的灰色地面，白平衡参照
const WB_STRENGTH = 0.75; // 只校正 75%，留一点阳光的暖
const WB_CLAMP = [0.9, 1.1];

// 镂空挖缝的参数（cutout carve）：核亮度、开运算半径、最小面积、最大高度占比、生长亮度上限、Sobel 边缘屏障
const CARVE = [65, 4, 150, 0.45, 100, 40];
// AI 标识小字：文字、1080 下的字高、透明度（label.swift）
const LABEL_TEXT = "AI 生成";
const LABEL_HEIGHT = 22;
const LABEL_ALPHA = 0.6;

// 件按正面位置读序编号：左上=1、右上=2、左下=3、右下=4。反面也按同样位置配——owner 2026-12-26 定「不需要匹配正反面，
// 上传时由商家保证正反面是同一件」，所以不做木色镜像配对。box 是原片（2000×2000）里的紧致方框 [x, y, 宽, 高]；
// erase 是 Vision 圈进来的托盘块 / 背光侧的影子，按多边形擦（rgba 图坐标，[[x, y], …]，用 cutout grid 量），没有就空。
const PIECES = [
  {
    id: 1,
    正面: { box: [495, 345, 560, 580] },
    反面: {
      box: [545, 345, 580, 550],
      erase: [
        // 右下方 Vision 把托盘和影子整个圈进来了；内边贴叶子右下缘外侧（含薄侧壁），按原片描的
        [[513, 283], [513, 513], [370, 513], [369, 483], [389, 453], [424, 413], [454, 383], [489, 333]],
      ],
    },
  },
  {
    id: 2,
    正面: { box: [1065, 435, 600, 610], erase: [[[315, 0], [353, 0], [353, 78], [315, 78]]] }, // 叶柄右侧凹口里的托盘
    反面: { box: [1095, 475, 620, 620] },
  },
  {
    id: 3,
    正面: {
      box: [295, 925, 640, 640],
      erase: [
        [[580, 235], [618, 235], [618, 480], [517, 480], [552, 400], [567, 340], [578, 290]], // 右缘外：太阳下的托盘 + 影子，内边留 20px 侧壁
        [[545, 495], [565, 480], [618, 480], [618, 600], [540, 600]], // 右下托盘边
        [[0, 0], [206, 0], [206, 46], [165, 90], [118, 110], [82, 150], [80, 185], [56, 235], [30, 272], [20, 300], [12, 345], [0, 360]], // 左上角 + 左缘外托盘，内边贴叶子左缘
      ],
    },
    反面: {
      box: [265, 865, 690, 690],
      erase: [
        // 右缘外侧的影子 + 托盘，多边形贴着叶子右缘的弧线（看 grid 图量的）
        [[556, 100], [566, 150], [568, 200], [556, 250], [550, 300], [548, 350], [540, 400], [530, 450], [518, 500], [500, 550], [488, 600], [478, 629], [622, 629], [622, 100]],
        // 左上缘外的托盘，内边贴叶子左上缘（这条边看不见侧壁）
        [[0, 0], [150, 0], [150, 10], [135, 40], [112, 75], [88, 140], [68, 215], [52, 290], [38, 355], [0, 375]],
      ],
    },
  },
  {
    id: 4,
    正面: {
      box: [945, 1025, 660, 710],
      erase: [
        [[0, 0], [160, 0], [160, 38], [105, 95], [50, 160], [28, 240], [15, 300], [30, 400], [60, 500], [90, 550], [150, 600], [150, 668], [0, 668]], // 左侧托盘 + 影子
        [[290, 0], [610, 0], [610, 60], [500, 60], [460, 40], [290, 38]], // 叶柄右上凹口
        [[500, 60], [610, 60], [610, 668], [400, 668], [400, 600], [460, 550], [490, 500], [520, 400], [540, 300], [545, 200]], // 右侧托盘 + 影子
        [[0, 668], [610, 668], [610, 688], [0, 688]], // 底部托盘（叶子下面还有个短柄，别切）
      ],
    },
    反面: {
      box: [885, 1055, 690, 710],
      erase: [
        [[0, 0], [120, 0], [120, 20], [60, 80], [30, 150], [10, 250], [10, 350], [30, 450], [60, 540], [100, 600], [160, 640], [200, 653], [0, 653]], // 左侧托盘
        [[380, 0], [653, 0], [653, 520], [520, 500], [560, 470], [590, 420], [585, 350], [560, 290], [555, 220], [520, 170], [450, 120], [410, 70]], // 右侧托盘 + 影子
        [[500, 480], [653, 480], [653, 653], [445, 653], [468, 625], [488, 605], [498, 580], [492, 520]], // 右下叶柄右侧贴边
      ],
    },
  },
];
const FACES = ["正面", "反面"];

// 乙路指令：只换背景和光源，构图不动（输入已经是紧致裁切）
const PROMPT =
  "图里叶子形的木制杯垫是唯一主体。只把背景换成纯黑，改成单一顶部光源，光线均匀柔和，去掉托盘和影子，不要旋转、不要重新构图。" +
  "杯垫的木纹走向、双色分界、雕刻刀痕、边缘、磨损、颜色、光泽、表面细节完全保留原片的样子，不要美化、不要增减细节、不要补全被挡住的部分。" +
  "保持真实照片的质感，不要插画或 3D 渲染感。";

// ───────── 工具 ─────────
const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8" }).trim();
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] || "" : "";
};
const has = (name) => process.argv.includes(name);

// swift 工具（cutout.swift 抠图、label.swift 加标识）编一次放到临时目录；源码比二进制新就重编
function swiftBin(name) {
  const src = path.join(__dirname, `${name}.swift`);
  const bin = path.join(os.tmpdir(), "wuxiang-photo-style", name);
  if (!fs.existsSync(bin) || fs.statSync(bin).mtimeMs < fs.statSync(src).mtimeMs) {
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    execFileSync("swiftc", ["-O", src, "-o", bin], { stdio: ["ignore", "ignore", "inherit"] });
  }
  return bin;
}

const cropJpeg = (file, box, out) => {
  execFileSync("sips", ["-c", String(box[3]), String(box[2]), "--cropOffset", String(box[1]), String(box[0]), file, "--out", out], { stdio: "ignore" });
  shrink(out);
};
function shrink(file) {
  const { w, h } = jpegSize(fs.readFileSync(file));
  if (Math.max(w, h) > LONG_EDGE) execFileSync("sips", ["-Z", String(LONG_EDGE), "-s", "format", "jpeg", "-s", "formatOptions", "92", file], { stdio: "ignore" });
}

// 白平衡增益：拿原片里灰色地面的平均色，往中性拉 WB_STRENGTH，夹在 WB_CLAMP 里
function whiteBalance(bin, photo) {
  const [r, g, b] = run(bin, ["gray", photo, ...GRAY_REF.map(String)]).split(/\s+/).map(Number);
  const gray = (r + g + b) / 3;
  const gain = (c) => Math.max(WB_CLAMP[0], Math.min(WB_CLAMP[1], 1 + (WB_STRENGTH * (gray / c - 1))));
  return { gains: [gain(r), gain(g), gain(b)], mean: [r, g, b] };
}

// ───────── 甲路：主体保全 ─────────
function preserve(bin, piece, face, wb) {
  const tag = `件${piece.id}-${face}`;
  const cfg = piece[face];
  const out = path.join(OUT_DIR, `${tag}-保全.jpg`);
  const orig = path.join(OUT_DIR, `${tag}-原片.jpg`);
  const prefix = path.join(WORK_DIR, tag);
  if (!has("--force") && fs.existsSync(out) && fs.existsSync(orig)) {
    console.log(`跳过 ${tag} 甲路（已有）`);
    return JSON.parse(fs.readFileSync(`${prefix}-stats.json`, "utf8"));
  }
  // 紧致裁切（对照 + 乙路输入）
  cropJpeg(PHOTOS[face], cfg.box, orig);
  // Vision 抠外轮廓
  const mask = JSON.parse(run(bin, ["mask", PHOTOS[face], ...cfg.box.map(String), prefix]));
  let rgba = `${prefix}-rgba.png`;
  // 擦掉圈进来的托盘块 / 影子
  if (cfg.erase && cfg.erase.length) {
    rgba = `${prefix}-rgba-e.png`;
    run(bin, ["erase", `${prefix}-rgba.png`, rgba, ...cfg.erase.map((poly) => poly.map((p) => p.join(",")).join(" "))]);
  }
  // 挖镂空缝
  const carved = JSON.parse(run(bin, ["carve", rgba, `${prefix}-cut.png`, "-", ...CARVE.map(String)]));
  // 合成
  run(bin, ["compose", `${prefix}-cut.png`, out, String(SIZE), String(FILL), ...wb.gains.map((g) => g.toFixed(3)), String(BG_LEVEL)]);
  const stats = { piece: piece.id, face, box: cfg.box, maskBox: mask.maskBox, fgPixels: mask.fgPixels, visionHolePixels: mask.holePixels, visionBigHoles: mask.bigHoleCount, carvedPixels: carved.carved, carvedCores: carved.cores, erase: cfg.erase || [], grayMean: wb.mean, gains: wb.gains.map((g) => +g.toFixed(3)) };
  fs.writeFileSync(`${prefix}-stats.json`, JSON.stringify(stats));
  console.log(`✓ ${tag} 保全：Vision 缝 ${mask.holePixels}px（实心=${mask.holePixels < 200 ? "是" : "否"}），挖出 ${carved.carved}px / ${carved.cores} 块`);
  return stats;
}

// ───────── 乙路：生成式 ─────────
async function generate(key, piece, face, log) {
  const tag = `件${piece.id}-${face}`;
  const file = `${tag}-生成.jpg`;
  if (log.some((e) => e.file === file && e.status === "ok") && fs.existsSync(path.join(OUT_DIR, file))) {
    console.log(`跳过 ${tag} 生成（已有）`);
    return;
  }
  if (log.length >= MAX_CALLS) {
    console.log(`调用到 ${MAX_CALLS} 次，${tag} 生成不再发。`);
    return;
  }
  const input = fs.readFileSync(path.join(OUT_DIR, `${tag}-原片.jpg`));
  console.log(`→ ${file}  ${MODEL}  请求中…`);
  const r = await generateImage(key, { model: MODEL, prompt: PROMPT, image: input, size: GEN_SIZE, outputFormat: "jpeg" });
  const entry = { at: new Date().toISOString(), piece: piece.id, face, file, model: MODEL, requestSize: GEN_SIZE, status: r.ok ? "ok" : "error", httpStatus: r.httpStatus, durationMs: r.durationMs, outputBytes: r.ok ? r.img.length : 0, apiSize: r.apiSize || "", usage: r.usage || null, error: r.ok ? "" : r.error };
  if (r.ok) {
    const out = path.join(OUT_DIR, file);
    fs.writeFileSync(out, r.img);
    shrink(out);
    const { w, h } = jpegSize(fs.readFileSync(out));
    entry.finalSize = `${w}x${h}`;
    entry.finalBytes = fs.statSync(out).size;
    console.log(`  ✓ ${entry.finalSize}，${(r.durationMs / 1000).toFixed(1)}s，${(entry.finalBytes / 1024).toFixed(0)}KB`);
  } else {
    console.log(`  ✗ ${r.error}`);
  }
  log.push(entry);
  writeLog(LOG_FILE, log);
  return { fatal: !!r.fatal };
}

// ───────── AI 标识副本 ─────────
// owner 2026-12-27 定用生成版做小程序商品图。公开发布的 AI 生成图按《人工智能生成合成内容标识办法》要带标识，
// 先给 8 张生成版各出一份右下角带「AI 生成」小字的副本备着（-标识.jpg），原图不动；加不加 owner 定了再用对应版本。
function labelCopies() {
  const bin = swiftBin("label");
  let made = 0;
  for (const p of PIECES) {
    for (const face of FACES) {
      const src = path.join(OUT_DIR, `件${p.id}-${face}-生成.jpg`);
      const out = path.join(OUT_DIR, `件${p.id}-${face}-生成-标识.jpg`);
      if (!fs.existsSync(src)) {
        console.log(`跳过 件${p.id}-${face} 标识（没有生成图）`);
        continue;
      }
      if (fs.existsSync(out) && fs.statSync(out).mtimeMs > fs.statSync(src).mtimeMs && !has("--force")) {
        console.log(`跳过 件${p.id}-${face} 标识（已有）`);
        continue;
      }
      console.log(run(bin, [src, out, LABEL_TEXT, String(LABEL_HEIGHT), String(LABEL_ALPHA)]));
      made += 1;
    }
  }
  console.log(`标识副本：新出 ${made} 张，在 ${OUT_DIR}`);
}

// ───────── 对比页 ─────────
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
  if (!rel || !fs.existsSync(path.join(OUT_DIR, rel))) return `<div class="col"><h3>${title}</h3><div class="miss">没有出图</div></div>`;
  const { w, h } = jpegSize(fs.readFileSync(path.join(OUT_DIR, rel)));
  const kb = (fs.statSync(path.join(OUT_DIR, rel)).size / 1024).toFixed(0);
  return `<div class="col"><h3>${title}</h3><div class="full"><img src="${encodeURI(rel)}" alt="${title}" loading="lazy"></div><div class="zoom" style="${cropStyle(rel, crop)}"></div><div class="cap">${w}×${h} · ${kb}KB${note ? " · " + note : ""}</div></div>`;
}
function writeHtml(log, stats) {
  const okCalls = log.filter((e) => e.status === "ok").length;
  const sections = PIECES.map((p) => {
    const rows = FACES.map((face) => {
      const tag = `件${p.id}-${face}`;
      const st = stats.find((s) => s.piece === p.id && s.face === face) || {};
      const g = log.find((e) => e.file === `${tag}-生成.jpg` && e.status === "ok");
      const genNote = g ? `${(g.durationMs / 1000).toFixed(0)}s` : "";
      return `<div class="grid">${column("原片裁切", `${tag}-原片.jpg`, [0.12, 0.12, 0.76, 0.76], "")}${column(
        "甲 · 主体保全（本地）",
        `${tag}-保全.jpg`,
        [0.1, 0.1, 0.8, 0.8],
        st.carvedPixels ? `缝挖出 ${st.carvedPixels}px` : "",
      )}${column("乙 · 生成式（Seedream 5.0-pro）", `${tag}-生成.jpg`, [0.1, 0.1, 0.8, 0.8], genNote)}</div><div class="face">${face}</div>`;
    }).join("\n");
    return `<section class="piece"><h2>件${p.id}</h2>${rows}</section>`;
  }).join("\n");
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>四件杯垫 · 正反面商品图对比</title>
<style>
body{margin:0;padding:24px;background:#111;color:#ddd;font:14px/1.5 -apple-system,"PingFang SC","Helvetica Neue",sans-serif}
h1{font-size:20px;font-weight:600;margin:0 0 4px}
.meta{color:#888;margin-bottom:24px}
.piece{margin-bottom:48px}
.piece h2{font-size:17px;font-weight:600;margin:0 0 12px;border-left:3px solid #c9a27e;padding-left:10px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.face{font-size:12px;color:#777;text-align:right;margin:4px 0 14px}
.col{background:#1a1a1a;border-radius:8px;padding:12px}
.col h3{font-size:13px;font-weight:600;margin:0 0 8px;color:#bbb}
.full{height:400px;display:flex;align-items:center;justify-content:center;background:#000;border-radius:4px;overflow:hidden}
.full img{max-width:100%;max-height:100%;object-fit:contain}
.miss{height:400px;display:flex;align-items:center;justify-content:center;color:#666;background:#000;border-radius:4px}
.zoom{width:100%;aspect-ratio:1/1;margin-top:12px;border-radius:4px;background-repeat:no-repeat;background-color:#000}
.cap{font-size:12px;color:#777;margin-top:6px}
details{margin-top:32px;color:#aaa}pre{white-space:pre-wrap;font-size:12px;color:#999;background:#1a1a1a;padding:10px;border-radius:6px}
</style></head><body>
<h1>四件龟背竹杯垫 · 正反面商品图（主体保全 vs 生成式）</h1>
<div class="meta">甲路本地 Vision 抠图 + 挖缝 + 黑底合成，像素不动；乙路 ${MODEL}，调用 ${log.length} 次（成功 ${okCalls}）。件按位置编号，正反面按位置配（owner 定不需要匹配）。每格下面是主体放大。${new Date().toLocaleString("zh-CN")}</div>
${sections}
<details><summary>乙路发给模型的指令</summary><pre>${PROMPT}</pre></details>
</body></html>`;
  fs.writeFileSync(HTML_FILE, html);
  console.log(`对比页：${HTML_FILE}`);
}

// ───────── 主流程 ─────────
async function main() {
  fs.mkdirSync(WORK_DIR, { recursive: true });
  // --label 只出 AI 标识副本，不碰原图、不调方舟
  if (has("--label")) return labelCopies();
  for (const f of FACES) if (!fs.existsSync(PHOTOS[f])) {
    console.error(`找不到 ${PHOTOS[f]}，停下。`);
    process.exit(2);
  }
  const bin = swiftBin("cutout");
  const only = arg("--only");
  // --only 认三种写法：3 / 件3（这一件两面）、3-正面 / 件3-正面（只这一面）
  const want = (p, face) => !only || [String(p.id), `件${p.id}`, `${p.id}-${face}`, `件${p.id}-${face}`].includes(only);
  const noGen = has("--no-gen");
  const key = noGen || only ? null : readKey();

  // 白平衡按张算（两张照片光照一样）
  const wb = {};
  for (const f of FACES) wb[f] = whiteBalance(bin, PHOTOS[f]);
  console.log(`白平衡参照（灰色地面）：正面 ${wb.正面.mean.join("/")} → ${wb.正面.gains.map((g) => g.toFixed(3)).join(" ")}；反面 ${wb.反面.mean.join("/")} → ${wb.反面.gains.map((g) => g.toFixed(3)).join(" ")}`);

  // 甲路
  let stats = [];
  if (fs.existsSync(STATS_FILE)) stats = JSON.parse(fs.readFileSync(STATS_FILE, "utf8"));
  for (const p of PIECES) {
    for (const face of FACES) {
      if (!want(p, face)) continue;
      const st = preserve(bin, p, face, wb[face]);
      stats = stats.filter((s) => !(s.piece === p.id && s.face === face)).concat(st);
    }
  }
  fs.writeFileSync(STATS_FILE, JSON.stringify(stats, null, 2));

  // 乙路
  const log = readLog(LOG_FILE);
  let fatal = false;
  if (!noGen && key) {
    const failed = [];
    for (const p of PIECES) {
      for (const face of FACES) {
        if (!want(p, face)) continue;
        if (fatal) break;
        const r = await generate(key, p, face, log);
        if (r && !r.fatal) failed.push([p, face]);
        if (r && r.fatal) fatal = true;
      }
    }
    if (!fatal) {
      for (const [p, face] of failed) {
        if (log.length >= MAX_CALLS) break;
        console.log(`重试 件${p.id}-${face}`);
        const r = await generate(key, p, face, log);
        if (r && r.fatal) break;
      }
    }
  }
  writeHtml(log, stats);
  const okCalls = log.filter((e) => e.status === "ok").length;
  console.log(`完成：甲路 ${stats.length} 面；乙路调用 ${log.length} 次，成功 ${okCalls} 次。`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
