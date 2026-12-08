// 订单详情：按状态显示表头、物流和底部操作。
const { call } = require("../../utils/api");
const { USE_MOCK } = require("../../utils/config");
const { createPage, toast } = require("../../utils/page");
const fmt = require("../../utils/format");
const go = require("../../utils/nav");
const { pay: payOrder } = require("../../utils/pay");

const HEAD = {
  unpaid: ["等待付款", "超时未付款，订单会自动关闭，作品回到展厅。"],
  toShip: ["等待发货", "付款后 48 小时内发出。发货后这里会显示物流。"],
  shipped: ["已发货", "签收后请确认收货，作品会随之入藏。"],
  done: ["已入藏", "已确认收货，作品在你的展馆里。"],
  cancelled: ["订单已关闭", "超时未付款，作品已回到展厅。"],
  // 付款成功的那一刻作品被别人占了：钱已经收了，等商家原路退回
  closed: ["订单已关闭", "付款时这件作品刚刚售出。"],
};
// 没列到的状态（以后新增、或者数据还没更新完）：给一句话，不让整页报错
const HEAD_FALLBACK = ["订单处理中", "订单状态还在更新，请稍后再看。"];
// 买家自己取消的和超时关闭的都是 cancelled：在到期之前关掉的，是自己取消的
const headOf = (order) =>
  order.state === "cancelled" && order.closedAt && order.expireAt && order.closedAt < order.expireAt
    ? ["订单已取消", "你取消了这笔订单，作品已回到展厅。"]
    : HEAD[order.state] || HEAD_FALLBACK;
const PAY_TEXT = { unpaid: "未支付", cancelled: "未支付", closed: "已支付，待退款" };

createPage({
  data: {
    order: null,
    missing: "",
    head: { title: "", text: "" },
    amountText: "",
    placedText: "",
    payText: "",
    logistics: null,
    demo: USE_MOCK,
    sheetVisible: false,
    leaving: false,
    paying: false,
  },

  onLoad(options) {
    this.id = options.id;
    this.autoPay = options.pay === "1";
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { order, logistics } = await call("getOrder", { orderId: this.id });
      const [title, text] = headOf(order);
      const patch = {
        order,
        missing: "",
        head: { title, text },
        amountText: fmt.yuan(order.amountFen),
        placedText: fmt.dateTime(order.placedAt),
        payText: PAY_TEXT[order.state] || "微信支付",
        logistics: logistics || null,
      };
      // 从订单列表的"继续支付"进来：直接弹支付
      if (order.state === "unpaid" && this.autoPay) {
        this.autoPay = false;
        patch.sheetVisible = true;
        patch.leaving = false;
      }
      this.setData(patch);
    } catch (e) {
      this.setData({ order: null, missing: (e && e.message) || "没有找到这笔订单" });
    }
  },

  openDetail() {
    go.detail(this.data.order.pieceId);
  },

  openSheet() {
    this.setData({ sheetVisible: true, leaving: false });
  },

  closeSheet() {
    if (this.data.paying) return;
    this.setData({ leaving: true });
    setTimeout(() => this.setData({ sheetVisible: false, leaving: false }), 240);
  },

  noop() {},

  async pay() {
    if (this.data.paying) return;
    this.setData({ paying: true });
    try {
      const order = await payOrder(this.id);
      this.setData({ paying: false, sheetVisible: false, leaving: false });
      // 钱付了但作品没锁上：订单已经被关掉，如实告诉买家，不说"支付成功"
      toast(order && order.state === "closed" ? "这件作品刚刚售出，款项会退回" : "支付成功");
      this.load();
    } catch (e) {
      this.setData({ paying: false, sheetVisible: false, leaving: false });
      toast((e && e.message) || "支付没有完成");
      this.load();
    }
  },

  cancelOrder() {
    wx.showModal({
      title: "取消订单",
      content: "取消后这件作品会回到展厅，确定取消吗？",
      confirmText: "取消订单",
      confirmColor: "#B3261E",
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await call("cancelOrder", { orderId: this.id });
          toast("订单已关闭，作品回到了展厅");
          this.load();
        } catch (e) {
          toast((e && e.message) || "取消失败");
        }
      },
    });
  },

  showLogistics() {
    const o = this.data.order;
    const l = this.data.logistics;
    wx.showModal({
      title: "物流",
      content: `${o.ship.carrier}　${o.ship.no}\n${l && l.latest ? l.latest : "暂时没有更多物流详情"}`,
      showCancel: false,
    });
  },

  confirm() {
    wx.showModal({
      title: "确认收货",
      content: "确认已经收到作品？确认后它会收入你的展馆。",
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await call("confirmReceipt", { orderId: this.id });
          wx.redirectTo({ url: `/pages/claimed/claimed?id=${this.data.order.pieceId}&via=order` });
        } catch (e) {
          toast((e && e.message) || "确认收货失败");
        }
      },
    });
  },

  goPavilion() {
    go.pavilion();
  },

  goOrders() {
    go.orders();
  },
});
