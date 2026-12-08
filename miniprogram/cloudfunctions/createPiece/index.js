const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];
const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, ".");
const fail = (code, msg) => ({ ok: false, code, msg });
const code4 = () => String(Math.floor(1000 + Math.random() * 9000));

// 新建档案：编号自增、认领码随机，仅主理人可调。images 是云存储 fileID 数组，第 1 张是主图。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!ADMIN_OPENIDS.includes(OPENID)) {
    return fail("NO_AUTH", "此微信账号无商家权限");
  }
  for (const key of ["name", "seriesId", "material", "highlight"]) {
    if (!event[key]) return fail("INVALID", `缺少必填字段 ${key}`);
  }
  const images = Array.isArray(event.images) ? event.images.filter(Boolean) : [];
  if (!images.length) return fail("INVALID", "请至少上传一张作品图");
  const { data: series } = await db.collection("series").doc(event.seriesId).get().catch(() => ({ data: null }));
  if (!series) return fail("INVALID", "请选择系列");

  const onSale = !!event.onSale;
  const priceFen = onSale ? Math.round(Number(event.priceFen) || 0) : 0;
  if (onSale && priceFen <= 0) return fail("INVALID", "上架出售的作品请填写价格");

  const latest = await db.collection("pieces").orderBy("no", "desc").limit(1).get();
  const maxNo = latest.data.length ? parseInt(latest.data[0].no, 10) || 0 : 0;

  // 首页首位同一时间只有一件
  if (event.featured) {
    await db.collection("pieces").where({ featured: true }).update({ data: { featured: false } });
  }

  const piece = {
    no: String(maxNo + 1).padStart(4, "0"),
    seriesId: event.seriesId,
    name: event.name,
    material: event.material,
    size: event.size || "—",
    weight: event.weight || "—",
    craft: event.craft || "手工制作",
    highlight: event.highlight,
    story: event.story || event.highlight,
    images,
    featured: !!event.featured,
    onSale,
    priceFen,
    archivedAt: today(),
    claimCode: code4(),
    owner: "",
    claimedAt: "",
    orderId: "",
  };

  const { _id } = await db.collection("pieces").add({ data: piece });
  return { ok: true, piece: { _id, ...piece, image: images[0], seriesName: series.name, status: onSale ? "sale" : "pendingClaim" } };
};
