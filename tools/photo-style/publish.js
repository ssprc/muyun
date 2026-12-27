// 把出好的杯垫商品图发进小程序（第二步，等协调者发话再真跑）：8 张图传云存储、建 4 件作品、删旧示例作品。
// 走微信开发者工具的自动化端口（cli auto），连上后在模拟器的小程序上下文里调 wx.cloud —— 开发者工具登录的是
// 主理人的号，openid 在各云函数的 ADMIN_OPENIDS 里，商家接口权限能过。
// 用法：node tools/photo-style/publish.js --dry-run                       只验链路：写临时文件 → 传一张 pieces/_probe.jpg → 删掉，不碰数据库
//      node tools/photo-style/publish.js --yes                            上传 8 张到 pieces/件N-正面|反面.jpg + createPiece 建 4 件（不上架）
//      node tools/photo-style/publish.js --yes --remove-old 0001,0003 --force   上传建新之后，再删这些编号的旧作品（删前 listPieces 记现状）
//      node tools/photo-style/publish.js --yes --only-remove --remove-old 0001,0003 --force   只删旧作品，不传不建（上一步核对无误后单独跑）
//      node tools/photo-style/publish.js --check                          只读：listPieces、getSeriesDetail(s-guibeizhu)、买家端 getSeries，核对用
//      node tools/photo-style/publish.js --reupload [0009,0010,0011,0012]   重传换成纯 ASCII 路径 pieces/<时间戳>-<随机>.jpg，updatePiece 只换 images，验过再删旧图
//      node tools/photo-style/publish.js --shot [文件名]             进买家端系列页截一张图到 输出/
//      加 --labeled 用带「AI 生成」标识的副本（件N-面-生成-标识.jpg）；默认用原始生成版（owner 2026-12-27 定不加标识）
//      不带 --dry-run / --yes / --check 只打印计划。每次运行追加到 输出/发布日志.json，第二步汇报用。
// 前置：miniprogram-automator 装在仓库外（README「发布」一节），开发者工具已登录、设置里服务端口已开。
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..", "..");
const MINIPROGRAM = path.join(ROOT, "miniprogram");
const CLI = "/Applications/wechatwebdevtools.app/Contents/MacOS/cli";
const PORT = 9420;
const OUT_DIR = path.join(os.homedir(), "Documents", "物相-原片样本", "杯垫", "输出");
const LOG_FILE = path.join(OUT_DIR, "发布日志.json");
// automator 的包在仓库外：优先 ~/.wuxiang/automator（重启不丢），没有再用 /tmp/wx-automator
const AUTOMATOR_DIRS = [path.join(os.homedir(), ".wuxiang", "automator"), "/tmp/wx-automator"];

const SERIES_ID = "s-guibeizhu";
const SERIES_NAME = "龟背竹杯垫";
// 件按正面照位置编号：左上 1、右上 2、左下 3、右下 4；名称是 owner 定的
const PIECES = [
  { id: 1, name: "龟背竹杯垫 · 单色红" },
  { id: 2, name: "龟背竹杯垫 · 双色黄红" },
  { id: 3, name: "龟背竹杯垫 · 双色红黄" },
  { id: 4, name: "龟背竹杯垫 · 单色橙" },
];
const FACES = ["正面", "反面"];
// createPiece 必填 highlight；story 不填就沿用 highlight。owner 之后在编辑页补
const HIGHLIGHT = "龟背竹杯垫，这一件的正反面各一张图。";
const MATERIAL_FALLBACK = "大红酸枝";

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] || "" : "";
};
const has = (name) => process.argv.includes(name);
const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────── 连开发者工具 ─────────
function loadAutomator() {
  for (const dir of AUTOMATOR_DIRS) {
    const p = path.join(dir, "node_modules", "miniprogram-automator");
    if (fs.existsSync(path.join(p, "package.json"))) return require(p);
  }
  console.error(`找不到 miniprogram-automator。装法（仓库外）：
  mkdir -p ~/.wuxiang/automator && cd ~/.wuxiang/automator && npm init -y && npm i miniprogram-automator`);
  process.exit(2);
}

async function connect() {
  const automator = loadAutomator();
  const tryConnect = () => automator.connect({ wsEndpoint: `ws://127.0.0.1:${PORT}` });
  let mp = null;
  try {
    mp = await Promise.race([tryConnect(), sleep(3000).then(() => null)]);
  } catch {
    mp = null;
  }
  if (!mp) {
    if (!fs.existsSync(CLI)) {
      console.error(`找不到开发者工具 CLI ${CLI}，停下。`);
      process.exit(2);
    }
    log(`开发者工具没在自动化端口上，用 cli auto 打开项目（端口 ${PORT}）…`);
    const child = spawn(CLI, ["auto", "--project", MINIPROGRAM, "--auto-port", String(PORT)], { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    const t0 = Date.now();
    while (!mp && Date.now() - t0 < 90000) {
      await sleep(3000);
      try {
        mp = await Promise.race([tryConnect(), sleep(2500).then(() => null)]);
      } catch {
        mp = null;
      }
    }
    if (!mp) {
      child.kill();
      console.error(`90s 内连不上开发者工具。cli 的输出：\n${stderr.slice(0, 500)}`);
      process.exit(2);
    }
  }
  // 等 app onLaunch 里的 cloud.init 和首页起来
  await sleep(4000);
  return { mp, automator };
}

// 调云函数：和小程序端 utils/api.js 一样，ok 为真给数据，否则抛带 code 的错
async function call(mp, name, data = {}) {
  const res = await mp.evaluate((n, d) => wx.cloud.callFunction({ name: n, data: d }), name, data);
  if (!res) throw new Error(`${name}：模拟器里没返回（evaluate 返回 undefined，检查函数源码是不是 => 后面换了行）`);
  const r = res.result || {};
  if (r.ok) return r;
  const e = new Error(r.msg || `${name} 失败`);
  e.code = r.code || "";
  e.result = r;
  throw e;
}

// ───────── 上传 ─────────
// 在小程序里跑的函数：base64 分块写进 USER_DATA_PATH（每块 4 的倍数长，base64 可以独立解码），再 uploadFile，完了删临时文件。
// 注意写法：开发者工具的 evaluate 只按函数源码的第一行解析，`=>` 后面直接换行就只剩 `(a, b) =>`、返回 undefined——
// 所以函数体用花括号、`{` 和 `=>` 写在同一行，别用 `=>\n  new Promise` 的写法。
const uploadInApp = (tempName, b64, cloudPath, chunk) => {
  return new Promise((resolve, reject) => {
    const fsm = wx.getFileSystemManager();
    const filePath = wx.env.USER_DATA_PATH + "/" + tempName;
    let i = 0;
    const fail = (what) => (e) => reject(new Error(what + ": " + JSON.stringify(e)));
    const done = (out) => fsm.unlink({ filePath: filePath, complete: () => resolve(out) });
    const next = () => {
      i += chunk;
      if (i < b64.length) {
        fsm.appendFile({ filePath: filePath, data: b64.slice(i, i + chunk), encoding: "base64", success: next, fail: fail("appendFile") });
        return;
      }
      fsm.getFileInfo({
        filePath: filePath,
        success: (info) => {
          wx.cloud.uploadFile({ cloudPath: cloudPath, filePath: filePath, success: (r) => done({ fileID: r.fileID, bytes: info.size }), fail: fail("uploadFile") });
        },
        fail: fail("getFileInfo"),
      });
    };
    fsm.writeFile({ filePath: filePath, data: b64.slice(0, chunk), encoding: "base64", success: next, fail: fail("writeFile") });
  });
};
const CHUNK = 200000;

async function upload(mp, file, cloudPath) {
  const b64 = fs.readFileSync(file).toString("base64");
  const r = await mp.evaluate(uploadInApp, `publish-${path.basename(cloudPath)}`, b64, cloudPath, CHUNK);
  if (!r || !r.fileID) throw new Error(`上传 ${cloudPath} 没拿到 fileID（evaluate 返回 ${JSON.stringify(r)}）`);
  return r;
}

// 每传完一张就 onProgress(key, fileID)，中途失败时日志里留着已传的
async function uploadAll(mp, labeled, onProgress) {
  const ids = {};
  for (const p of PIECES) {
    for (const face of FACES) {
      const src = path.join(OUT_DIR, `件${p.id}-${face}-生成${labeled ? "-标识" : ""}.jpg`);
      if (!fs.existsSync(src)) throw new Error(`找不到 ${src}，先跑 coaster.js`);
      const cloudPath = `pieces/件${p.id}-${face}.jpg`;
      const r = await upload(mp, src, cloudPath);
      ids[`${p.id}-${face}`] = r.fileID;
      log(`  ✓ ${cloudPath} ← ${path.basename(src)}（${(fs.statSync(src).size / 1024).toFixed(0)}KB，云端 ${r.bytes} 字节）→ ${r.fileID}`);
      onProgress(`${p.id}-${face}`, r.fileID);
    }
  }
  return ids;
}

// ───────── 建作品 ─────────
// 材质沿用这个系列现有作品的填法：先看系列里已有的作品用哪个 materialId / material，没有再从材质库里按名称找，再没有就只传名称
async function materialOf(mp) {
  const { pieces } = await call(mp, "listPieces");
  const sibling = pieces.find((p) => p.seriesId === SERIES_ID && (p.materialId || p.material));
  if (sibling) return sibling.materialId ? { materialId: sibling.materialId } : { material: sibling.material };
  try {
    const { materials } = await call(mp, "catalog", { action: "list" });
    const m = (materials || []).find((x) => x.name === MATERIAL_FALLBACK);
    if (m) return { materialId: m._id };
  } catch (e) {
    log(`  （材质库没读到：${e.message}，按名称传）`);
  }
  return { material: MATERIAL_FALLBACK };
}

// 每建一件就 onProgress(row)
async function createPieces(mp, fileIds, onProgress) {
  const material = await materialOf(mp);
  log(`  材质：${JSON.stringify(material)}`);
  const created = [];
  for (const p of PIECES) {
    const r = await call(mp, "createPiece", {
      name: p.name,
      seriesId: SERIES_ID,
      ...material,
      highlight: HIGHLIGHT,
      images: [fileIds[`${p.id}-正面`], fileIds[`${p.id}-反面`]],
      onSale: false,
    });
    const row = { id: p.id, no: r.piece.no, _id: r.piece._id, name: r.piece.name, status: r.piece.status, images: r.piece.images.length, material: r.piece.material, traceCode: r.piece.traceCode };
    created.push(row);
    onProgress(row);
    log(`  ✓ 件${p.id} → No. ${r.piece.no}（${r.piece._id}）${r.piece.status}，${r.piece.images.length} 张图，材质 ${r.piece.material}`);
  }
  return created;
}

// ───────── 删旧作品 ─────────
// 删前把每件现状记下来；每删一件就 onProgress(row)
async function removeOld(mp, nos, force, onProgress) {
  const { pieces } = await call(mp, "listPieces");
  const removed = [];
  for (const no of nos) {
    const p = pieces.find((x) => x.no === no);
    if (!p) {
      log(`  · No. ${no} 不存在，跳过`);
      const row = { no, skipped: "不存在" };
      removed.push(row);
      onProgress(row);
      continue;
    }
    const before = { no: p.no, _id: p._id, name: p.name, status: p.status, owner: !!p.owner, claimer: !!p.claimer, orderId: !!p.orderId, soldAt: !!p.soldAt, claimerName: p.claimerName || "" };
    log(`  现状 No. ${no}（${p._id}）「${p.name}」${p.status}，主人 ${before.owner ? "有" : "无"}、认领 ${before.claimer ? "有" : "无"}${before.claimerName ? `（${before.claimerName}）` : ""}、订单 ${before.orderId ? "有" : "无"}、已售 ${before.soldAt ? "有" : "无"}`);
    const r = await call(mp, "claimAdmin", { action: "remove", id: p._id, force: force || undefined });
    const row = { ...before, had: r.had, reasons: r.reasons, forced: !!force };
    removed.push(row);
    onProgress(row);
    log(`  ✓ 删了 No. ${no}：had ${JSON.stringify(r.had)}${force ? "（force）" : ""}`);
  }
  return removed;
}

// ───────── dry-run ─────────
async function dryRun(mp) {
  // 一张 64px 的小图当探针
  const probe = path.join(os.tmpdir(), "wuxiang-probe.jpg");
  execFileSync("sips", ["-z", "64", "64", "-s", "format", "jpeg", path.join(OUT_DIR, "件1-正面-生成.jpg"), "--out", probe], { stdio: "ignore" });
  const out = { at: new Date().toISOString(), probe: {}, ok: false };
  try {
    out.probe.upload = await upload(mp, probe, "pieces/_probe.jpg");
    log(`  ✓ 上传 _probe.jpg → ${out.probe.upload.fileID}（${out.probe.upload.bytes} 字节）`);
  } catch (e) {
    out.probe.uploadError = e.message;
    log(`  ✗ 上传失败：${e.message}`);
  }
  if (out.probe.upload) {
    const res = await mp.evaluate((fileID) => wx.cloud.deleteFile({ fileList: [fileID] }), out.probe.upload.fileID);
    const st = (res && res.fileList && res.fileList[0]) || res;
    out.probe.delete = st;
    out.ok = !!(st && st.status === 0);
    log(`  ${out.ok ? "✓" : "✗"} 删除 _probe.jpg → ${JSON.stringify(st)}`);
  }
  return out;
}

// ───────── 重传：换成纯 ASCII 路径 ─────────
// 2026-12-27 真机上四张卡是黑块：云存储路径里带中文（pieces/件1-正面.jpg），<image> 加载失败，文件本身是好的
// （getTempFileURL 后编码下载是正常 JPEG）。小程序自己的上传（utils/api.js uploadImage）永远生成
// pieces/<时间戳>-<四位随机数>.<ext>，从没出过事。这里按同一规则重传 8 张，updatePiece 只换 images，
// 验证新 fileID 都能用后再删旧的，别的字段（价格、上架、亮点）不碰。
const rand4 = () => String(Math.floor(Math.random() * 10000)).padStart(4, "0");
async function reupload(mp, nos, out) {
  const { pieces } = await call(mp, "listPieces");
  const targets = nos.map((no) => {
    const p = pieces.find((x) => x.no === no);
    if (!p) throw new Error(`No. ${no} 不存在`);
    return p;
  });
  if (targets.length !== PIECES.length) throw new Error(`要重传的是 ${PIECES.length} 件，按编号找到 ${targets.length} 件`);
  Object.assign(out, { before: targets.map((p) => ({ no: p.no, _id: p._id, images: p.images, priceFen: p.priceFen, onSale: p.onSale, highlight: p.highlight })), uploaded: [], updated: [], deleted: null, tempUrls: null });
  // 1. 重传：件 1–4 按 no 的顺序对应
  const newIds = {};
  for (let i = 0; i < PIECES.length; i++) {
    for (const face of FACES) {
      const src = path.join(OUT_DIR, `件${PIECES[i].id}-${face}-生成.jpg`);
      const cloudPath = `pieces/${Date.now()}-${rand4()}.jpg`;
      const r = await upload(mp, src, cloudPath);
      newIds[`${targets[i].no}-${face}`] = r.fileID;
      out.uploaded.push({ no: targets[i].no, face, fileID: r.fileID, bytes: r.bytes });
      log(`  ✓ No. ${targets[i].no} ${face} ← ${path.basename(src)} → ${cloudPath}（${r.bytes} 字节）`);
    }
  }
  // 2. 换图：只动 images
  for (const p of targets) {
    const images = [newIds[`${p.no}-正面`], newIds[`${p.no}-反面`]];
    log(`  No. ${p.no} 旧图：${p.images.join(" , ")}`);
    const r = await call(mp, "updatePiece", { id: p._id, patch: { images } });
    const same = r.piece.priceFen === p.priceFen && r.piece.onSale === p.onSale && r.piece.highlight === p.highlight;
    if (!same) throw new Error(`No. ${p.no} 换图后价格 / 上架 / 亮点变了，停下检查`);
    out.updated.push({ no: p.no, _id: p._id, images: r.piece.images, priceFen: r.piece.priceFen, onSale: r.piece.onSale, status: r.piece.status });
    log(`  ✓ No. ${p.no} images 换成 ${r.piece.images.join(" , ")}（¥${r.piece.priceFen / 100} ${r.piece.status} 没变）`);
  }
  // 3. 验证：系列详情里的 images 都是新的，临时链接都能换到
  const { pieces: inSeries } = await call(mp, "getSeriesDetail", { id: SERIES_ID });
  const fresh = Object.values(newIds);
  const mismatch = inSeries.filter((p) => targets.some((t) => t._id === p._id) && !(p.images || []).every((f) => fresh.includes(f)));
  if (mismatch.length) throw new Error(`系列详情里还有旧图：${mismatch.map((p) => p.no).join("、")}`);
  const urls = await mp.evaluate((ids) => { return wx.cloud.getTempFileURL({ fileList: ids }).then((r) => r.fileList.map((f) => ({ fileID: f.fileID, status: f.status }))); }, fresh);
  out.tempUrls = urls;
  const bad = urls.filter((u) => u.status !== 0);
  if (bad.length) throw new Error(`新 fileID 换不到链接：${JSON.stringify(bad)}`);
  log(`  ✓ 系列详情 4 件的 images 都是新的，${fresh.length} 个 fileID 都能换到临时链接`);
  // 4. 删旧的 8 个
  const oldIds = targets.flatMap((p) => p.images || []);
  const del = await mp.evaluate((ids) => { return wx.cloud.deleteFile({ fileList: ids }).then((r) => r.fileList.map((f) => ({ fileID: f.fileID, status: f.status }))); }, oldIds);
  out.deleted = del;
  del.forEach((d) => log(`  ${d.status === 0 ? "✓ 删了" : "· 不在"} ${d.fileID.split("/").pop()}（status ${d.status}）`));
  return out;
}

// ───────── 核对（只读） ─────────
async function checkState(mp) {
  const out = {};
  const { pieces } = await call(mp, "listPieces");
  out.pieces = pieces.map((p) => ({ no: p.no, _id: p._id, name: p.name, seriesId: p.seriesId, status: p.status, images: (p.images || []).length, owner: !!p.owner, claimer: !!p.claimer, orderId: !!p.orderId, soldAt: !!p.soldAt }));
  const { series, pieces: inSeries } = await call(mp, "getSeriesDetail", { id: SERIES_ID });
  out.seriesDetail = { name: series.name, onSaleCount: series.onSaleCount, pieces: inSeries.map((p) => [p.no, p.status, (p.images || []).length]) };
  try {
    const { series: buyerSeries } = await call(mp, "getSeries");
    const s = (buyerSeries || []).find((x) => x._id === SERIES_ID);
    out.buyerSeries = s ? { name: s.name, pieceCount: s.pieceCount, onSaleCount: s.onSaleCount, priceText: s.priceText } : null;
  } catch (e) {
    out.buyerSeries = `读不到：${e.message}`;
  }
  return out;
}

// ───────── 截图：买家端系列页 ─────────
const SERIES_PAGE = "/pages/series/series?id=" + SERIES_ID;
async function shot(mp, file) {
  await mp.navigateTo(SERIES_PAGE); // automator 的 navigateTo 直接收字符串
  await sleep(5000); // 等图片加载、淡入
  await mp.screenshot({ path: file });
  await mp.navigateBack().catch(() => {});
  log(`  截图：${file}`);
  return file;
}

// ───────── 主流程 ─────────
// 顺序：上传 → 建件 → 删旧。删旧放在最后，中间可以停下核对；--only-remove 单独跑删除那一步
async function main() {
  const dry = has("--dry-run");
  const check = has("--check");
  const yes = has("--yes");
  const onlyRemove = has("--only-remove");
  const reuploadNos = has("--reupload") ? (arg("--reupload") || "0009,0010,0011,0012").split(",").map((s) => s.trim()).filter(Boolean) : [];
  const shotFile = has("--shot") ? path.join(OUT_DIR, arg("--shot") || "系列页.png") : "";
  const labeled = has("--labeled");
  const nos = arg("--remove-old").split(",").map((s) => s.trim()).filter(Boolean);
  const force = has("--force");
  if (onlyRemove && (!yes || !nos.length)) {
    console.error("--only-remove 要和 --yes --remove-old <编号> 一起用。");
    process.exit(2);
  }
  if (!dry && !yes && !check && !reuploadNos.length && !shotFile) {
    log(`计划（不带 --yes 不执行）：
  1. 上传 8 张 ${labeled ? "带标识副本" : "原始生成版"}到 pieces/件N-正面|反面.jpg
  2. createPiece 建 4 件（${SERIES_NAME} ${SERIES_ID}，不上架）
${nos.length ? `  3. 删旧作品 ${nos.join("、")}${force ? "（force）" : "（有主人 / 认领 / 订单 / 已售的会被拒）"}\n` : ""}  加 --dry-run 只验链路，--check 只读核对，--reupload [编号] 重传换 ASCII 路径，--shot [文件名] 截系列页。`);
    return;
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { mp } = await connect();
  const out = { at: new Date().toISOString(), mode: dry ? "dry-run" : check ? "check" : reuploadNos.length ? "reupload" : onlyRemove ? "remove" : shotFile ? "shot" : "publish", labeled };
  try {
    if (dry) {
      out.dryRun = await dryRun(mp);
    } else if (check) {
      Object.assign(out, await checkState(mp));
      out.ok = true;
      log(JSON.stringify(out, null, 2));
    } else if (reuploadNos.length) {
      out.reupload = {};
      await reupload(mp, reuploadNos, out.reupload);
      out.shot = await shot(mp, shotFile || path.join(OUT_DIR, "重传后-系列页.png"));
      out.ok = true;
    } else if (shotFile) {
      out.shot = await shot(mp, shotFile);
      out.ok = true;
    } else {
      if (!onlyRemove) {
        log("上传：");
        out.fileIds = {};
        await uploadAll(mp, labeled, (key, fileID) => (out.fileIds[key] = fileID));
        log("建作品：");
        out.created = [];
        await createPieces(mp, out.fileIds, (row) => out.created.push(row));
      }
      if (nos.length) {
        log(`删旧作品 ${nos.join("、")}${force ? "（force）" : ""}：`);
        out.removed = [];
        await removeOld(mp, nos, force, (row) => out.removed.push(row));
      }
      out.ok = true;
    }
  } catch (e) {
    out.ok = false;
    out.error = `${e.code || ""} ${e.message}`.trim();
    console.error(`  ✗ ${out.error}`);
    process.exitCode = 1;
  } finally {
    // 每次运行追加进去（第一次跑时文件可能是 dry-run 留下的单个对象）
    let runs = [];
    try {
      const prev = JSON.parse(fs.readFileSync(LOG_FILE, "utf8"));
      runs = Array.isArray(prev) ? prev : [prev];
    } catch {
      runs = [];
    }
    runs.push(out);
    fs.writeFileSync(LOG_FILE, JSON.stringify(runs, null, 2));
    log(`日志：${LOG_FILE}（第 ${runs.length} 次运行）`);
    await mp.disconnect().catch(() => {});
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
