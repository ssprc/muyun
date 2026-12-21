// 认领 / 入藏成功之后来这里，三种来路：
//   via=claim  在售作品点了「认领此件」：作品已为他保留，等商家确认（付款在线下完成）
//   via=card   凭档案卡的编号和认领码认领，直接入藏
//   via=order  站内购买，确认收货后自动入藏
const { createPage } = require("../../utils/page");
const go = require("../../utils/nav");

createPage({
  data: { piece: null, missing: false, via: "order" },

  onLoad(options) {
    this.id = options.id;
    this.via = options.via === "claim" || options.via === "card" ? options.via : "order";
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
