const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const statusOf = (p) => (p.owner ? "claimed" : p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "pendingClaim");
const yuan = (fen) => {
  const n = Math.round(fen);
  return n % 100 ? `${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0").replace(/0$/, "")}` : String(Math.floor(n / 100));
};

// 商品页的系列列表：在售件数、已入藏件数、价格区间都从作品里算
exports.main = async () => {
  const [series, pieces] = await Promise.all([
    db.collection("series").where({ listed: true }).orderBy("sort", "asc").limit(200).get(),
    db.collection("pieces").orderBy("no", "asc").limit(1000).get(),
  ]);
  const list = series.data.map((s) => {
    const mine = pieces.data.filter((p) => p.seriesId === s._id);
    const prices = mine.filter((p) => statusOf(p) === "sale").map((p) => p.priceFen);
    const low = prices.length ? Math.min(...prices) : 0;
    const high = prices.length ? Math.max(...prices) : 0;
    return {
      ...s,
      pieceCount: mine.length,
      onSaleCount: prices.length,
      collectedCount: mine.filter((p) => statusOf(p) === "claimed").length,
      priceText: prices.length ? (low === high ? `¥${yuan(low)}` : `¥${yuan(low)}–¥${yuan(high)}`) : "",
    };
  });
  return { ok: true, series: list };
};
