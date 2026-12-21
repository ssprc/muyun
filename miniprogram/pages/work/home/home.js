// 商家 · 工作台：进商家模式的落地页。只放「要你处理的事」和入口，不放订单列表——
// 待发货、待退款点进去是订单页的对应页签；作品的几个数字点进去是作品页（「待确认认领」落在认领中筛选上）。
// 数字都从现有的 listPieces / listOrders 算，不加云函数。
const { call } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");
const { SELL_IN_APP } = require("../../../utils/config");
const fmt = require("../../../utils/format");
const go = require("../../../utils/nav");

const ORDER_TEXT = { unpaid: "待付款", toShip: "待发货", shipped: "待收货", done: "已完成", cancelled: "已关闭", closed: "已关闭" };
const emptyCounts = () => ({ sale: 0, pendingClaim: 0, claimed: 0, total: 0 });
// 成交 = 付过款、钱留下来的单。refundDue 的那单钱要退回去，不算
const DEAL_STATES = ["toShip", "shipped", "done"];
const CHART_DAYS = 14;
const CHART_H = 96;

// 经营数字：累计成交额、成交单数、客单价、本月成交，再加最近 14 天每天的成交笔数（按本地日期分桶，当天在最后）。
// 「累计」的口径是 listOrders 拿到的那批单：云端只取最近 500 笔（含未付款、已关闭的），超过以后累计就只是最近 500 笔里的成交。
function tradeOf(orders) {
  const deals = orders.filter((o) => DEAL_STATES.includes(o.state) && !o.refundDue);
  const fen = deals.reduce((sum, o) => sum + o.amountFen, 0);
  const now = new Date();
  const dayKey = (t) => `${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`;
  // 从 13 天前到今天，一天一个桶。天数让 Date 自己减（会跨月、跨年），不按毫秒算，免得夏令时把一天算成 23 或 25 小时
  const buckets = new Map();
  for (let i = CHART_DAYS - 1; i >= 0; i--) buckets.set(dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)), 0);
  let monthCount = 0;
  let monthFen = 0;
  deals.forEach((o) => {
    // 归到付款那天，不是下单那天：跨天、跨月付款的单算到钱到账的日子。成交单一定有 paidAt，placedAt 只是兜底
    const t = new Date(o.paidAt || o.placedAt);
    const key = dayKey(t);
    if (buckets.has(key)) buckets.set(key, buckets.get(key) + 1);
    if (t.getFullYear() === now.getFullYear() && t.getMonth() === now.getMonth()) {
      monthCount += 1;
      monthFen += o.amountFen;
    }
  });
  const keys = [...buckets.keys()];
  const days = [...buckets.values()];
  const max = Math.max(...days);
  return {
    revenueText: fmt.yuan(fen),
    ordersCount: deals.length,
    avgText: deals.length ? fmt.yuan(Math.floor(fen / deals.length)) : "—",
    monthCount,
    monthRevenueText: fmt.yuan(monthFen),
    days,
    daysTotal: days.reduce((sum, n) => sum + n, 0),
    // 柱高按最大值等比，单位 px；有成交的那天至少 4px，一根都看得见
    bars: days.map((count, i) => ({ key: keys[i], h: count ? Math.max(4, Math.round((count / max) * CHART_H)) : 0, today: i === days.length - 1 })),
  };
}

createPage({
  // loaded 之前不显示数字（否则先把 0 当真事摆出来）；第一次就失败时给失败态和重试
  data: { loaded: false, netError: false, pieceCounts: emptyCounts(), counts: { toShip: 0, refund: 0 }, recent: [], trade: null },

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
        patch.trade = tradeOf(orders);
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

  // 「最近订单」的「全部」：进订单页
  goOrders() {
    go.workOrders("");
  },

  // 最近订单的一行：进这笔的订单详情
  viewOrder(e) {
    go.workOrder(e.currentTarget.dataset.id);
  },

  goPieces() {
    go.workPieces();
  },

  // 「待确认认领」：进作品页的认领中筛选
  goClaims() {
    go.workPieces("pendingClaim");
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
