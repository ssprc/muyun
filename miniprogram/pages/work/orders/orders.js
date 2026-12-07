// 商家 · 订单管理：待发货 / 待收货 / 已完成，发货和填单号在这里。
const { call } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");
const fmt = require("../../../utils/format");
const go = require("../../../utils/nav");

const TABS = [
  { key: "toShip", label: "待发货" },
  { key: "shipped", label: "待收货" },
  { key: "done", label: "已完成" },
];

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
      tabs: TABS.map((t) => Object.assign({}, t, { count: all.filter((o) => o.state === t.key).length })),
      list: all.filter((o) => o.state === filter),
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

  // 已完成的订单：看一眼收货信息
  view(e) {
    const o = (this.all || []).find((x) => x._id === e.currentTarget.dataset.id);
    if (!o) return;
    wx.showModal({
      title: `订单 ${o.no}`,
      content: `${o.piece.name}　¥${o.amountText}\n${o.placedText} 下单\n${o.address.name}，${o.address.phone}\n${o.address.region} ${o.address.detail}`,
      showCancel: false,
    });
  },

  goPieces() {
    go.workPieces();
  },
});
