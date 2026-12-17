// 入藏成功：订单确认收货（via=order）或凭档案卡认领（via=claim）之后来这里。
const { createPage } = require("../../utils/page");
const go = require("../../utils/nav");

createPage({
  data: { piece: null, missing: false, via: "order" },

  onLoad(options) {
    this.id = options.id;
    this.via = options.via === "claim" ? "claim" : "order";
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      await this.read("getPiece", { id: this.id }, ({ piece }) => this.setData({ piece, missing: false, via: this.via }));
    } catch (e) {
      // 页面上已经有这件作品就保持原样；什么都没有时才显示没找到
      if (!this.data.piece) this.setData({ piece: null, missing: true });
    }
  },

  goPavilion() {
    go.pavilion();
  },

  openArchive() {
    go.detail(this.id);
  },
});
