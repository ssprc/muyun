// 我的展馆（标签页）：已入藏的作品。
const { call } = require("../../utils/api");
const { createPage, toast } = require("../../utils/page");
const go = require("../../utils/nav");
const { decorate } = require("../../utils/piece");

createPage({
  data: { loading: true, pieces: [] },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { pieces } = await call("getGallery");
      this.setData({ loading: false, pieces: decorate(pieces) });
    } catch (e) {
      this.setData({ loading: false });
      toast((e && e.message) || "展馆加载失败");
    }
  },

  openDetail(e) {
    go.detail(e.detail.id);
  },

  goClaim() {
    go.claim();
  },

  goHome() {
    go.home();
  },

  onShareAppMessage() {
    const first = this.data.pieces[0];
    return {
      title: "物相 · 一物一相，一件一档",
      path: "/pages/home/home",
      imageUrl: first ? first.image : "",
    };
  },
});
