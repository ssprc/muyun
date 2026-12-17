// 商家 · 订单管理：待发货 / 待收货 / 已完成 / 待退款，发货和填单号在这里。商家模式的一个根页，底栏是 workbar 组件。
const { call } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");
const fmt = require("../../../utils/format");

const TABS = [
  { key: "toShip", label: "待发货" },
  { key: "shipped", label: "待收货" },
  { key: "done", label: "已完成" },
  // 钱收了但作品没锁上（payCallback 关的单，refundDue 为真），要人工退款
  { key: "refund", label: "待退款" },
];
// "待退款"不是一个订单状态，是 closed 加上 refundDue
const inTab = (o, key) => (key === "refund" ? !!o.refundDue : o.state === key);

createPage({
  data: {
    tabs: TABS,
    filter: "toShip",
    list: [],
    sheetVisible: false,
    leaving: false,
    saving: false,
    shipId: "",
    form: { carrier: "顺丰速运", trackingNo: "" },
  },

  // 工作台的待办卡片带 ?state= 进来，直接落在那个页签
  onLoad(query) {
    const state = query && query.state;
    if (TABS.some((t) => t.key === state)) this.setData({ filter: state });
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { orders } = await call("listOrders");
      this.all = orders.map((o) =>
        Object.assign({}, o, { amountText: fmt.yuan(o.amountFen), noShort: o.no.slice(-6), placedText: fmt.dateTime(o.placedAt) })
      );
      this.applyFilter(this.data.filter);
    } catch (e) {
      toast((e && e.message) || "订单加载失败");
    }
  },

  applyFilter(filter) {
    const all = this.all || [];
    this.setData({
      filter,
      tabs: TABS.map((t) => Object.assign({}, t, { count: all.filter((o) => inTab(o, t.key)).length })),
      list: all.filter((o) => inTab(o, filter)),
    });
  },

  setFilter(e) {
    this.applyFilter(e.currentTarget.dataset.key);
  },

  openShip(e) {
    const order = (this.all || []).find((o) => o._id === e.currentTarget.dataset.id);
    if (!order) return;
    this.setData({
      shipId: order._id,
      form: { carrier: (order.ship && order.ship.carrier) || "顺丰速运", trackingNo: (order.ship && order.ship.no) || "" },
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
      await call("shipOrder", { orderId: this.data.shipId, carrier: carrier.trim(), trackingNo: trackingNo.trim() });
      this.setData({ saving: false, sheetVisible: false, leaving: false });
      toast("已发货");
      this.load();
    } catch (e) {
      this.setData({ saving: false });
      toast((e && e.message) || "发货没有保存");
    }
  },

  // 已完成的订单看收货信息；待退款的看该退哪一单
  view(e) {
    const o = (this.all || []).find((x) => x._id === e.currentTarget.dataset.id);
    if (!o) return;
    const lines = [`${o.piece.name}　¥${o.amountText}`, `${o.placedText} 下单`];
    if (o.refundDue) {
      lines.push("付款时这件作品已经售出。请在微信支付商户平台按订单号退款。");
    } else {
      lines.push(`${o.address.name}，${o.address.phone}`, `${o.address.region} ${o.address.detail}`);
    }
    wx.showModal({
      title: `订单 ${o.no}`,
      content: lines.join("\n"),
      showCancel: false,
    });
  },
});
