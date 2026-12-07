// 系列：器型的介绍 + 这个系列下的所有单件。
const { call } = require("../../utils/api");
const { createPage } = require("../../utils/page");
const go = require("../../utils/nav");
const { decorate } = require("../../utils/piece");

createPage({
  data: { series: null, pieces: [], notFound: false },

  onLoad(options) {
    this.id = options.id;
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { series, pieces } = await call("getSeriesDetail", { id: this.id });
      this.setData({ series, pieces: decorate(pieces), notFound: false });
    } catch (e) {
      this.setData({ notFound: true });
    }
  },

  openDetail(e) {
    go.detail(e.detail.id);
  },

  goShop() {
    go.shop();
  },

  onShareAppMessage() {
    const s = this.data.series;
    return {
      title: s ? `物相 · ${s.name}` : "物相 · 一物一相",
      path: `/pages/series/series?id=${this.id}`,
      imageUrl: s ? s.cover : "",
    };
  },
});
