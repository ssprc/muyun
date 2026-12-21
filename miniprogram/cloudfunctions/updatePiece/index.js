const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];
const TEXT_FIELDS = ["name", "seriesId", "material", "size", "weight", "craft", "highlight", "story"];
const statusOf = (p) => (p.owner ? "claimed" : p.claimer ? "pendingClaim" : p.soldAt || p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "hidden");
const fail = (code, msg) => ({ ok: false, code, msg });
const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
// 生产日期的写法和入档日期一样：2026.12.15
const MADE_ON = /^\d{4}\.\d{2}\.\d{2}$/;
// 溯源码：品类码-材质码-年月日-当天第几件，各段是字母或数字。手填的也按这个格式查
const TRACE = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
// 溯源码最后一段是数字的话，它就是当天的序号
const seqOf = (code) => {
  const m = /-(\d+)$/.exec(code || "");
  return m ? Number(m[1]) : 0;
};

// 编辑档案：仅主理人可调。已售出、已认领或已入藏的作品不能改上架和价格。
// 材质从材质库里选（materialId），名称同步写到 material 上；生产日期（madeOn）和溯源码（traceCode）也在这里改。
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
    if (!series) return fail("INVALID", "请选择商品");
  }
  if (d.materialId) {
    const { data: material } = await db.collection("materials").doc(d.materialId).get().catch(() => ({ data: null }));
    if (!material) return fail("INVALID", "请选择材质");
    patch.materialId = material._id;
    patch.material = material.name;
  }
  if (d.madeOn !== undefined) {
    if (!MADE_ON.test(d.madeOn)) return fail("INVALID", "生产日期的格式不对");
    patch.madeOn = d.madeOn;
  }
  // 溯源码可以清空，也可以手填；手填的查格式，并查有没有被别的作品用了
  if (d.traceCode !== undefined) {
    const code = text(d.traceCode, 32);
    if (code) {
      if (!TRACE.test(code) || code.length < 4) return fail("INVALID", "溯源码只能是字母、数字和短横线，4 到 32 位");
      const used = await db.collection("pieces").where({ traceCode: code, _id: db.command.neq(p._id) }).limit(1).get();
      if (used.data.length) return fail("INVALID", `这个溯源码已经被 No. ${used.data[0].no} 用了`);
    }
    patch.traceCode = code;
    patch.seqOfDay = seqOf(code);
  }
  if (d.featured) {
    await db.collection("pieces").where({ featured: true, _id: db.command.neq(p._id) }).update({ data: { featured: false } });
  }
  if (d.featured !== undefined) patch.featured = !!d.featured;
  const free = statusOf(p) === "sale" || statusOf(p) === "hidden";
  if (free && d.onSale !== undefined) patch.onSale = !!d.onSale;
  if (free && d.priceFen !== undefined) patch.priceFen = Math.round(Number(d.priceFen) || 0);
  const next = Object.assign({}, p, patch);
  if (next.onSale && next.priceFen <= 0) return fail("INVALID", "上架出售的作品请填写价格");

  await db.collection("pieces").doc(p._id).update({ data: patch });
  const { data: series } = await db.collection("series").doc(next.seriesId).field({ name: true }).get().catch(() => ({ data: null }));
  return { ok: true, piece: { ...next, image: (next.images && next.images[0]) || "", seriesName: series ? series.name : "", status: statusOf(next) } };
};
