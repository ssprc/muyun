const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const statusOf = (p) => (p.owner ? "claimed" : p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "pendingClaim");
const fail = (code, msg) => ({ ok: false, code, msg });

// 系列详情：系列介绍 + 这个系列下的所有单件。在售的排前面，其余按编号。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const { data: s } = await db.collection("series").doc(event.id).get().catch(() => ({ data: null }));
  if (!s) return fail("NOT_FOUND", "没有找到这个系列");

  const { data } = await db.collection("pieces").where({ seriesId: s._id }).orderBy("no", "asc").limit(500).get();
  const order = { sale: 0, pendingClaim: 1, sold: 2, claimed: 3 };
  const pieces = data
    .map((p) => {
      const { claimCode, owner, orderId, ...pub } = p;
      return { ...pub, image: (p.images && p.images[0]) || "", seriesName: s.name, status: statusOf(p), mine: owner === OPENID };
    })
    .sort((a, b) => order[a.status] - order[b.status] || a.no.localeCompare(b.no));
  return { ok: true, series: s, pieces };
};
