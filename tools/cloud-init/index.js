// 一次性的初始化：建 10 个集合、把演示图片传到云存储、写入演示数据。内容和本地演示是同一批。
// 由 tools/cloud-init/build.js 打包，用开发者工具的命令行部署；跑过之后可以在云开发控制台里删掉。
// 口令不对就什么都不做：小程序端也能调到这个函数，不能让它成为往数据库里写东西的入口。
const cloud = require("wx-server-sdk");
const fs = require("fs");
const path = require("path");
const token = require("./token");
const seed = require("./seed");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const COLLECTIONS = ["families", "materials", "series", "pieces", "banners", "users", "addresses", "favorites", "orders", "counters"];
const pad = (n) => String(n).padStart(2, "0");

async function ensureCollections(report) {
  for (const name of COLLECTIONS) {
    try {
      await db.createCollection(name);
      report.collections[name] = "新建";
    } catch (err) {
      // 集合已经存在时也会报错。再读一次：读得到说明集合在，读不到才是真的没建成
      await db.collection(name).limit(1).get();
      report.collections[name] = "已有";
    }
  }
}

const exists = async (name, id) => {
  const { data } = await db.collection(name).doc(id).get().catch(() => ({ data: null }));
  return !!data;
};

async function upload(cloudPath, file) {
  const fileContent = fs.readFileSync(path.join(__dirname, "images", file));
  const { fileID } = await cloud.uploadFile({ cloudPath, fileContent });
  return fileID;
}

// 每一步都可以重跑：集合和文档已经在了就跳过，图片只在新建文档时才传。
// 云函数有可能在传图中途超时，重跑会接着做完
exports.main = async (event = {}) => {
  if (!token.VALUE || event.token !== token.VALUE) return { ok: false, msg: "口令不对" };
  const report = { collections: {}, families: 0, materials: 0, series: 0, pieces: [], banners: [], uploaded: 0 };
  await ensureCollections(report);

  // 系列和材质写在商品前面：商品的 familyId、材质码要对应得上
  for (const f of seed.families) {
    if (await exists("families", f._id)) continue;
    await db.collection("families").doc(f._id).set({ data: f.doc });
    report.families += 1;
  }

  for (const m of seed.materials) {
    if (await exists("materials", m._id)) continue;
    await db.collection("materials").doc(m._id).set({ data: m.doc });
    report.materials += 1;
  }

  for (const s of seed.series) {
    if (await exists("series", s._id)) continue;
    await db.collection("series").doc(s._id).set({ data: s.doc });
    report.series += 1;
  }

  for (const p of seed.pieces) {
    if (await exists("pieces", p._id)) {
      report.pieces.push(`${p.doc.no} 已有`);
      continue;
    }
    const images = await Promise.all(p.images.map((file, i) => upload(`pieces/${p._id}/${pad(i + 1)}.jpg`, file)));
    report.uploaded += images.length;
    await db.collection("pieces").doc(p._id).set({ data: { ...p.doc, images } });
    report.pieces.push(`${p.doc.no} 新建`);
  }

  for (const b of seed.banners) {
    if (await exists("banners", b._id)) continue;
    const image = await upload(`banners/${b._id}.jpg`, b.image);
    report.uploaded += 1;
    await db.collection("banners").doc(b._id).set({ data: { ...b.doc, image } });
    report.banners.push(b.doc.title);
  }
  return { ok: true, ...report };
};
