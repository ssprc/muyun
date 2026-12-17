// 打包一次性的初始化云函数 initDemo，把一个空的云环境变成可以联调的状态。
// 它做的事：建 10 个集合、把演示图片传到云存储、写入演示数据。内容和本地演示是同一批：
// 文字来自 cloud/seed/，图片来自 utils/mock-data.js 里每件作品、每张轮播图用的 images/。
// 写进去的演示数据都带 demo: true，以后在控制台里按这个字段就能把它们找出来。
//
// 用法：node tools/cloud-init/build.js
// 它把函数整理到一个临时目录，生成口令，并打印部署命令。部署之后在小程序里调一次（要带口令）：
//   wx.cloud.callFunction({ name: "initDemo", data: { token: "口令" } }).then((r) => console.log(r.result))
// 跑过之后这个函数可以在云开发控制台里删掉；口令不对它什么都不做。
//
// 这个函数建不了索引，也改不了集合权限：索引按《数据库设计.md》第三节在控制台里建，
// 权限要逐个集合改成「所有用户不可读写」。
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..", "miniprogram");
const readJsonl = (file) => fs.readFileSync(path.join(ROOT, "cloud", "seed", file), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
// _id 走 doc(id) 指定，不放进写入的内容里
const rest = (obj, drop) => {
  const copy = { ...obj };
  delete copy[drop];
  return copy;
};

function build(outDir) {
  const mock = require(path.join(ROOT, "utils", "mock-data.js"));
  const images = new Set();
  const local = (src) => {
    const file = path.basename(src);
    if (!fs.existsSync(path.join(ROOT, "images", file))) throw new Error(`演示图片不存在：${src}`);
    images.add(file);
    return file;
  };

  const catalog = (file) => readJsonl(file).map((x) => ({ _id: x._id, doc: { ...rest(x, "_id"), demo: true } }));
  const families = catalog("families.json");
  const materials = catalog("materials.json");
  const series = catalog("series.json");

  const mockPieces = new Map(mock.pieces.map((p) => [p.no, p]));
  const pieces = readJsonl("pieces.json").map((p) => {
    const m = mockPieces.get(p.no);
    if (!m || !m.images.length) throw new Error(`utils/mock-data.js 里没有 No. ${p.no} 的图片`);
    if (m.name !== p.name) throw new Error(`No. ${p.no} 的名字在两份种子数据里不一样`);
    return { _id: `p-${p.no}`, doc: { ...p, images: [], demo: true }, images: m.images.map(local) };
  });

  const mockBanners = new Map(mock.banners.map((b) => [b.sort, b]));
  const banners = readJsonl("banners.json").map((b) => {
    const m = mockBanners.get(b.sort);
    if (!m || m.linkType !== b.linkType || m.title !== b.title) throw new Error(`第 ${b.sort} 张轮播图在两份种子数据里对不上`);
    // 种子文件里的 linkId 是占位符，这里换成这条初始化实际写进去的 id
    const linkId = b.linkType === "piece" ? `p-${String(m.linkId).replace(/^local-/, "")}` : m.linkId;
    return { _id: `b-${b.sort}`, doc: { ...b, linkId, image: "", demo: true }, image: local(m.image) };
  });

  const dir = path.join(outDir, "initDemo");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "images"), { recursive: true });
  images.forEach((file) => fs.copyFileSync(path.join(ROOT, "images", file), path.join(dir, "images", file)));
  fs.copyFileSync(path.join(__dirname, "index.js"), path.join(dir, "index.js"));
  fs.writeFileSync(path.join(dir, "seed.js"), `module.exports = ${JSON.stringify({ families, materials, series, pieces, banners }, null, 2)};\n`);
  // 口令只在打包时生成，不进仓库
  const token = crypto.randomBytes(16).toString("hex");
  fs.writeFileSync(path.join(dir, "token.js"), `module.exports = { VALUE: "${token}" };\n`);
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "initDemo", version: "1.0.0", main: "index.js", dependencies: { "wx-server-sdk": "~2.6.3" } }, null, 2) + "\n");
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ timeout: 60 }, null, 2) + "\n");
  return { dir, file: path.join(dir, "index.js"), token, images: images.size, families: families.length, materials: materials.length, pieces: pieces.length, banners: banners.length };
}

module.exports = { build };

if (require.main === module) {
  const project = JSON.parse(fs.readFileSync(path.join(ROOT, "project.config.json"), "utf8"));
  const { CLOUD_ENV } = require(path.join(ROOT, "utils", "config.js"));
  const cli = process.platform === "darwin" ? "/Applications/wechatwebdevtools.app/Contents/MacOS/cli" : "cli";
  const out = build(path.join(os.tmpdir(), "wx-cloud-init-init"));
  console.log(`函数目录：${out.dir}`);
  console.log(`口令：${out.token}`);
  console.log(`演示数据：${out.families} 个系列、${out.materials} 种材质、${out.pieces} 件作品、${out.banners} 张轮播图，图片 ${out.images} 个`);
  console.log(`部署：${cli} cloud functions deploy --env ${CLOUD_ENV} --paths ${out.dir} --appid ${project.appid} --remote-npm-install`);
}
