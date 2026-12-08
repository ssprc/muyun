// 我的订单：按状态筛。state 参数可以带 unpaid / toShip / shipped / done，从「我的」页的四个状态点进来。
const { call } = require("../../utils/api");
const { createPage, toast } = require("../../utils/page");
const fmt = require("../../utils/format");
const go = require("../../utils/nav");

const TABS = [
  { key: "", label: "全部" },
  { key: "unpaid", label: "待付款" },
  { key: "toShip", label: "待发货" },
  { key: "shipped", label: "待收货" },
  { key: "done", label: "已完成" },
];
// closed：钱收了但作品没锁上，订单关掉等商家退款
const STATE_TEXT = { unpaid: "等待付款", toShip: "等待发货", shipped: "待收货", done: "已完成", cancelled: "已关闭", closed: "已关闭，待退款" };

createPage({
  data: { tabs: TABS, filter: "", orders: [], counts: {}, loaded: false },

  onLoad(options) {
    this.filter = options.state || "";
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { orders } = await call("getOrders");
      this.all = orders.map((o) =>
        Object.assign({}, o, { stateText: STATE_TEXT[o.state] || o.state, amountText: fmt.yuan(o.amountFen) })
      );
      this.applyFilter(this.filter);
    } catch (e) {
      toast((e && e.message) || "订单加载失败");
    }
  },

  applyFilter(filter) {
    const all = this.all || [];
    const counts = {};
    TABS.forEach((t) => {
      counts[t.key] = t.key ? all.filter((o) => o.state === t.key).length : all.length;
    });
    this.filter = filter;
    this.setData({
      filter,
      counts,
      loaded: true,
      tabs: TABS.map((t) => Object.assign({}, t, { count: counts[t.key] })),
      orders: filter ? all.filter((o) => o.state === filter) : all,
    });
  },

  setFilter(e) {
    this.applyFilter(e.currentTarget.dataset.key);
  },

  openOrder(e) {
    go.order(e.currentTarget.dataset.id);
  },

  continuePay(e) {
    go.order(e.currentTarget.dataset.id, "pay=1");
  },

  openArchive(e) {
    go.detail(e.currentTarget.dataset.piece);
  },

  cancelOrder(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: "取消订单",
      content: "取消后这件作品会回到在售，确定取消吗？",
      confirmText: "取消订单",
      confirmColor: "#B3261E",
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await call("cancelOrder", { orderId: id });
          toast("订单已关闭，作品回到了在售");
          this.load();
        } catch (err) {
          toast((err && err.message) || "取消失败");
        }
      },
    });
  },

  goShop() {
    go.shop();
  },
});
