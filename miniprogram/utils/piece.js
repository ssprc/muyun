// 卡片和列表上要显示的文字先算好，模板里不放逻辑。
const fmt = require("./format");

// 卡片角标和卡片下的小字。在售不带角标（显示价格），其余状态各有一句。
// 认领人自己看认领中的作品是「待商家确认」（myClaim 只在本人视角为真），外人看到的是「已认领」
const TAIL = { claimed: "已入藏", sold: "已售", pendingClaim: "已认领", hidden: "已下架" };

function decorate(list) {
  return (list || []).map((p) =>
    Object.assign({}, p, {
      priceText: p.priceFen > 0 ? fmt.yuan(p.priceFen) : "",
      tail: p.status === "sale" ? "" : p.status === "pendingClaim" && p.myClaim ? "待商家确认" : TAIL[p.status] || "已售",
      onSale: p.status === "sale",
    })
  );
}

module.exports = { decorate };
