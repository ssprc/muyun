const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const statusOf = (p) => (p.owner ? "claimed" : p.claimer ? "pendingClaim" : p.soldAt || p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "hidden");
const fail = (code, msg) => ({ ok: false, code, msg });
const bySort = (a, b) => (a.sort || 0) - (b.sort || 0);
const yuan = (fen) => {
  const n = Math.round(fen);
  return n % 100 ? `${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0").replace(/0$/, "")}` : String(Math.floor(n / 100));
};

// 系列详情：系列介绍 + 这个系列下的所有作品。在售的排前面，其余按编号。
// 另带两样给筛选和展示用：materials 是各材质有多少件，可定制的材质名挂在 series 上。
// 界面上的叫法：买家端叫「系列」，商家端叫器型（数据里的 series）；families 是它上面的分类（商家端叫系列）。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const [{ data: s }, { data }, { data: families }, { data: materials }] = await Promise.all([
    db.collection("series").doc(event.id).get().catch(() => ({ data: null })),
    // 没有这个系列时不去查作品
    db.collection("pieces").where({ seriesId: event.id }).orderBy("no", "asc").limit(500).get().catch(() => ({ data: [] })),
    // families、materials 是后加的集合，还没建时按空的算
    db.collection("families").limit(200).get().catch(() => ({ data: [] })),
    db.collection("materials").limit(200).get().catch(() => ({ data: [] })),
  ]);
  if (!s) return fail("NOT_FOUND", "没有找到这个系列");

  // 下架的作品不摆出来。列表、材质计数、件数都按这个算，不然材质页签显示的数和点进去的对不上
  const visible = data.filter((p) => statusOf(p) !== "hidden");
  const sale = visible.filter((p) => statusOf(p) === "sale");
  const prices = sale.map((p) => p.priceFen);
  const low = prices.length ? Math.min(...prices) : 0;
  const high = prices.length ? Math.max(...prices) : 0;
  const family = families.find((f) => f._id === s.familyId);

  const order = { sale: 0, pendingClaim: 1, sold: 2, claimed: 3 };
  // 在售的排前面，其余按编号
  const pieces = visible
    .map((p) => {
      const { claimCode, owner, orderId, claimer, claimAt, ...pub } = p;
      return { ...pub, image: (p.images && p.images[0]) || "", seriesName: s.name, status: statusOf(p), mine: owner === OPENID };
    })
    .sort((a, b) => order[a.status] - order[b.status] || a.no.localeCompare(b.no));

  // 各材质有多少件。材质库里的排前面，对不上材质库的旧作品排在后面
  const count = new Map();
  visible.forEach((p) => {
    const key = p.materialId || p.material || "";
    const item = count.get(key) || { _id: p.materialId || "", name: p.material || "", sort: 1e9, count: 0 };
    const m = materials.find((x) => x._id === p.materialId);
    if (m) {
      item.name = m.name;
      item.sort = m.sort;
    }
    item.count += 1;
    count.set(key, item);
  });
  const materialCounts = Array.from(count.values()).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));

  return {
    ok: true,
    series: {
      ...s,
      familyName: family ? family.name : "",
      customMaterials: (s.customMaterialIds || []).map((id) => (materials.find((m) => m._id === id) || {}).name).filter(Boolean),
      pieceCount: visible.length,
      onSaleCount: sale.length,
      collectedCount: visible.filter((p) => statusOf(p) === "claimed").length,
      priceText: prices.length ? (low === high ? `¥${yuan(low)}` : `¥${yuan(low)}–¥${yuan(high)}`) : "",
    },
    pieces,
    materials: materialCounts,
  };
};
