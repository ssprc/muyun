// 商品收藏：收藏过的单件。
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
      const { pieces } = await call("getFavorites");
      this.setData({ loading: false, pieces: decorate(pieces) });
    } catch (e) {
      this.setData({ loading: false });
      toast((e && e.message) || "收藏加载失败");
    }
  },

  openDetail(e) {
    go.detail(e.detail.id);
  },

  goShop() {
    go.shop();
  },
});
