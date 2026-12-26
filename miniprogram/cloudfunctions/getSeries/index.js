const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const statusOf = (p) => (p.owner ? "claimed" : p.claimer ? "pendingClaim" : p.soldAt || p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "hidden");
const bySort = (a, b) => (a.sort || 0) - (b.sort || 0);
const yuan = (fen) => {
  const n = Math.round(fen);
  return n % 100 ? `${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0").replace(/0$/, "")}` : String(Math.floor(n / 100));
};

// 系列页要两样：顶部的分类切换（families），和每个分类下的系列。件数、已入藏件数、价格区间、可定制的材质名都现算。
// 件数不含下架的，和系列详情页摆出来的列表对得上；catalog 和 mock 里算件数也是这个口径。
// 界面上的叫法：买家端把数据里的 series 叫「系列」（商家端叫器型），families 是最外层的分类（商家端叫系列）。
// families、materials 是后加的集合，还没建时按空的算。
exports.main = async () => {
  const [series, pieces, families, materials] = await Promise.all([
    db.collection("series").where({ listed: true }).orderBy("sort", "asc").limit(200).get(),
    db.collection("pieces").orderBy("no", "asc").limit(1000).get(),
    db.collection("families").limit(200).get().catch(() => ({ data: [] })),
    db.collection("materials").limit(200).get().catch(() => ({ data: [] })),
  ]);
  const list = series.data.map((s) => {
    const mine = pieces.data.filter((p) => p.seriesId === s._id);
    const prices = mine.filter((p) => statusOf(p) === "sale").map((p) => p.priceFen);
    const low = prices.length ? Math.min(...prices) : 0;
    const high = prices.length ? Math.max(...prices) : 0;
    const family = families.data.find((f) => f._id === s.familyId);
    return {
      ...s,
      familyName: family ? family.name : "",
      customMaterials: (s.customMaterialIds || []).map((id) => (materials.data.find((m) => m._id === id) || {}).name).filter(Boolean),
      pieceCount: mine.filter((p) => statusOf(p) !== "hidden").length,
      onSaleCount: prices.length,
      collectedCount: mine.filter((p) => statusOf(p) === "claimed").length,
      priceText: prices.length ? (low === high ? `¥${yuan(low)}` : `¥${yuan(low)}–¥${yuan(high)}`) : "",
    };
  });
  const familyList = families.data.slice().sort(bySort).map((f) => ({ ...f, productCount: series.data.filter((s) => s.familyId === f._id).length }));
  return { ok: true, families: familyList, series: list };
};
