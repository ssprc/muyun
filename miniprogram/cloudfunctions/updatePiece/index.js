const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];
const TEXT_FIELDS = ["name", "seriesId", "material", "size", "weight", "craft", "highlight", "story"];
const statusOf = (p) => (p.owner ? "claimed" : p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "pendingClaim");
const fail = (code, msg) => ({ ok: false, code, msg });

// 编辑档案：仅主理人可调。已售出或已入藏的作品不能改上架和价格。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!ADMIN_OPENIDS.includes(OPENID)) {
    return fail("NO_AUTH", "此微信账号无商家权限");
  }
  const { data: p } = await db.collection("pieces").doc(event.id).get().catch(() => ({ data: null }));
  if (!p) return fail("NOT_FOUND", "没有找到这份档案");

  const d = event.patch || {};
  const patch = {};
  TEXT_FIELDS.forEach((k) => {
    if (d[k] !== undefined) patch[k] = d[k];
  });
  if (Array.isArray(d.images)) {
    const images = d.images.filter(Boolean);
    if (!images.length) return fail("INVALID", "请至少保留一张作品图");
    patch.images = images;
  }
  if (d.seriesId) {
    const { data: series } = await db.collection("series").doc(d.seriesId).get().catch(() => ({ data: null }));
    if (!series) return fail("INVALID", "请选择系列");
  }
  if (d.featured) {
    await db.collection("pieces").where({ featured: true, _id: db.command.neq(p._id) }).update({ data: { featured: false } });
  }
  if (d.featured !== undefined) patch.featured = !!d.featured;
  const free = statusOf(p) === "sale" || statusOf(p) === "pendingClaim";
  if (free && d.onSale !== undefined) patch.onSale = !!d.onSale;
  if (free && d.priceFen !== undefined) patch.priceFen = Math.round(Number(d.priceFen) || 0);
  const next = Object.assign({}, p, patch);
  if (next.onSale && next.priceFen <= 0) return fail("INVALID", "上架出售的作品请填写价格");

  await db.collection("pieces").doc(p._id).update({ data: patch });
  const { data: series } = await db.collection("series").doc(next.seriesId).field({ name: true }).get().catch(() => ({ data: null }));
  return { ok: true, piece: { ...next, image: (next.images && next.images[0]) || "", seriesName: series ? series.name : "", status: statusOf(next) } };
};
