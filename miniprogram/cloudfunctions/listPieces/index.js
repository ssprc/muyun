const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];
const statusOf = (p) => (p.owner ? "claimed" : p.claimer ? "pendingClaim" : p.soldAt || p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "hidden");

// 商家作品列表：全量字段（含认领码）加推算出的状态、系列名，仅主理人可调。
// 认领中的作品带上认领人的昵称和头像；买家没设昵称时昵称留空，页面上显示「未设昵称 · openid 后 4 位」
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  if (!ADMIN_OPENIDS.includes(OPENID)) {
    return { ok: false, code: "NO_AUTH", msg: "此微信账号无商家权限" };
  }
  const [{ data }, { data: series }] = await Promise.all([
    db.collection("pieces").orderBy("no", "asc").limit(1000).get(),
    db.collection("series").field({ name: true }).limit(200).get(),
  ]);
  const names = {};
  series.forEach((s) => {
    names[s._id] = s.name;
  });
  // 认领人的资料：users 的 _id 就是 openid。没有档案的认领人（从没填过资料）查不到，按没设昵称处理
  const openids = [...new Set(data.map((p) => p.claimer).filter(Boolean))];
  const { data: users } = openids.length
    ? await db.collection("users").where({ _id: _.in(openids) }).limit(1000).get().catch(() => ({ data: [] }))
    : { data: [] };
  const byOpenid = {};
  users.forEach((u) => {
    byOpenid[u._id] = u;
  });
  return {
    ok: true,
    pieces: data.map((p) => {
      const u = p.claimer ? byOpenid[p.claimer] : null;
      return {
        ...p,
        image: (p.images && p.images[0]) || "",
        seriesName: names[p.seriesId] || "",
        status: statusOf(p),
        claimerName: p.claimer ? (u && u.nickName) || "" : "",
        claimerAvatar: p.claimer ? (u && u.avatarUrl) || "" : "",
      };
    }),
  };
};
