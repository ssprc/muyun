// 卡片和列表上要显示的文字先算好，模板里不放逻辑。
const fmt = require("./format");

const TAIL = { claimed: "已入藏", sold: "已售出", pendingClaim: "已售出" };

function decorate(list) {
  return (list || []).map((p) =>
    Object.assign({}, p, {
      priceText: p.priceFen > 0 ? fmt.yuan(p.priceFen) : "",
      tail: p.status === "sale" ? "" : TAIL[p.status] || "已售出",
      onSale: p.status === "sale",
    })
  );
}

module.exports = { decorate };
