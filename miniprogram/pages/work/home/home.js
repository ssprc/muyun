// 商家 · 工作台：进商家模式的落地页。只放「要你处理的事」和入口，不放订单列表——
// 待发货、待退款点进去是订单页的对应页签；作品的几个数字点进去是作品页。数字都从现有的 listPieces / listOrders 算，不加云函数。
const { call } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");
const { SELL_IN_APP } = require("../../../utils/config");
const fmt = require("../../../utils/format");
const go = require("../../../utils/nav");

const ORDER_TEXT = { unpaid: "待付款", toShip: "待发货", shipped: "待收货", done: "已完成", cancelled: "已关闭", closed: "已关闭" };
const emptyCounts = () => ({ sale: 0, pendingClaim: 0, claimed: 0, total: 0 });

createPage({
  // loaded 之前不显示数字（否则先把 0 当真事摆出来）；第一次就失败时给失败态和重试
  data: { loaded: false, netError: false, pieceCounts: emptyCounts(), counts: { toShip: 0, refund: 0 }, recent: [] },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const jobs = [call("listPieces")];
      if (SELL_IN_APP) jobs.push(call("listOrders"));
      const [piecesRes, ordersRes] = await Promise.all(jobs);
      const pieces = piecesRes.pieces || [];
      const count = (key) => pieces.filter((p) => p.status === key).length;
      const patch = { loaded: true, netError: false, pieceCounts: { sale: count("sale"), pendingClaim: count("pendingClaim"), claimed: count("claimed"), total: pieces.length } };
      if (SELL_IN_APP) {
        const orders = (ordersRes.orders || []).slice().sort((a, b) => b.placedAt - a.placedAt);
        patch.counts = { toShip: orders.filter((o) => o.state === "toShip").length, refund: orders.filter((o) => !!o.refundDue).length };
        patch.recent = orders.slice(0, 3).map((o) =>
          Object.assign({}, o, { amountText: fmt.yuan(o.amountFen), noShort: o.no.slice(-6), stateText: ORDER_TEXT[o.state] || o.state })
        );
      }
      this.setData(patch);
    } catch (e) {
      // 已经显示过数字的话，刷新失败就留着旧数字，只提示
      this.setData({ netError: !this.data.loaded });
      toast((e && e.message) || "工作台加载失败");
    }
  },

  // 待办卡片：落到订单页对应的页签
  goTodo(e) {
    go.workOrders(e.currentTarget.dataset.state);
  },

  goOrders() {
    go.workOrders("");
  },

  goPieces() {
    go.workPieces();
  },

  goNew() {
    go.workNew("");
  },

  goProducts() {
    go.workProducts();
  },

  goFamilies() {
    go.workFamilies();
  },

  goMaterials() {
    go.workMaterials();
  },
});
