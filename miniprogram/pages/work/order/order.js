// 商家 · 订单详情：订单号（长按复制）、状态、作品快照、金额、收货信息、物流；待发货 / 待收货在这里发货和填单号。
// 待退款的订单不显示收货信息，只告诉商家去商户平台按订单号退款。
const { call } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");
const fmt = require("../../../utils/format");
const go = require("../../../utils/nav");

const HEAD = {
  unpaid: ["待付款", "买家还没有付款；超时未付款的订单会自动关闭。"],
  toShip: ["待发货", "已付款，等发货。"],
  shipped: ["待收货", "已经发出，等买家确认收货；发货后 10 天自动确认收货并入藏。"],
  done: ["已完成", "买家已确认收货，作品已入藏。"],
  cancelled: ["已关闭", "没有付款，订单已关闭。"],
  closed: ["已关闭", "订单已关闭。"],
};
// 没列到的状态（以后新增、或者数据还没更新完）：给一句话，不让整页报错
const HEAD_FALLBACK = ["处理中", "订单状态还在更新，请稍后再看。"];
// 待退款不是一个状态，是 closed 加上 refundDue：钱收了、作品没锁上，要人工退
const REFUND_HEAD = ["待退款", "付款时这件作品已经售出，钱已经收了。请到微信支付商户平台按订单号退款。"];
const headOf = (o) => (o.refundDue ? REFUND_HEAD : HEAD[o.state] || HEAD_FALLBACK);

createPage({
  data: {
    order: null,
    missing: "",
    head: { title: "", text: "" },
    amountText: "",
    freightText: "",
    placedText: "",
    shipText: "",
    showAddress: false,
    canShip: false,
    shipLabel: "",
    sheetVisible: false,
    leaving: false,
    saving: false,
    form: { carrier: "顺丰速运", trackingNo: "" },
  },

  onLoad(options) {
    this.id = options.id;
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { order } = await call("getOrder", { orderId: this.id });
      const [title, text] = headOf(order);
      this.setData({
        order,
        missing: "",
        head: { title, text },
        amountText: fmt.yuan(order.amountFen),
        freightText: order.freightFen > 0 ? fmt.yuan(order.freightFen) : "",
        placedText: fmt.dateTime(order.placedAt),
        shipText: order.ship ? `${order.ship.carrier}　${order.ship.no}` : "",
        // 待退款的订单不给收货信息：退款用不上，和订单列表一致
        showAddress: !!order.address && !order.refundDue,
        canShip: order.state === "toShip" || order.state === "shipped",
        shipLabel: order.state === "toShip" ? "发货" : "填单号",
      });
    } catch (e) {
      this.setData({ order: null, missing: (e && e.message) || "没有找到这笔订单" });
    }
  },

  // 订单号同时是微信支付商户订单号，退款时要照着填。微信自己会提示「内容已复制」
  copyNo() {
    const o = this.data.order;
    if (o && o.no) wx.setClipboardData({ data: o.no });
  },

  openShip() {
    const o = this.data.order;
    if (!o) return;
    this.setData({
      form: { carrier: (o.ship && o.ship.carrier) || "顺丰速运", trackingNo: (o.ship && o.ship.no) || "" },
      sheetVisible: true,
      leaving: false,
    });
  },

  onField(e) {
    this.setData({ [`form.${e.currentTarget.dataset.key}`]: e.detail.value });
  },

  closeSheet() {
    if (this.data.saving) return;
    this.setData({ leaving: true });
    setTimeout(() => this.setData({ sheetVisible: false, leaving: false }), 240);
  },

  noop() {},

  async saveShip() {
    if (this.data.saving) return;
    const { carrier, trackingNo } = this.data.form;
    if (!carrier.trim() || !trackingNo.trim()) {
      toast("请填写快递公司和单号");
      return;
    }
    this.setData({ saving: true });
    try {
      await call("shipOrder", { orderId: this.id, carrier: carrier.trim(), trackingNo: trackingNo.trim() });
      this.setData({ saving: false, sheetVisible: false, leaving: false });
      toast("已发货");
      this.load();
    } catch (e) {
      this.setData({ saving: false });
      toast((e && e.message) || "发货没有保存");
    }
  },

  // 没找到订单时的「回订单列表」：上面就是订单页时直接返回
  back() {
    if (getCurrentPages().length > 1) wx.navigateBack({ delta: 1 });
    else go.workOrders("");
  },
});
