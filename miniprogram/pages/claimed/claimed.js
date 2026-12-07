// 入藏成功：订单确认收货（via=order）或凭档案卡认领（via=claim）之后来这里。
const { call } = require("../../utils/api");
const { createPage } = require("../../utils/page");
const go = require("../../utils/nav");

createPage({
  data: { piece: null, via: "order" },

  onLoad(options) {
    this.id = options.id;
    this.via = options.via === "claim" ? "claim" : "order";
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { piece } = await call("getPiece", { id: this.id });
      this.setData({ piece, via: this.via });
    } catch (e) {
      this.setData({ piece: null });
    }
  },

  goPavilion() {
    go.pavilion();
  },

  openArchive() {
    go.detail(this.id);
  },
});
