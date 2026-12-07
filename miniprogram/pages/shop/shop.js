// 商品：系列（器型）列表。点一个系列进去看这个系列下的所有单件。
const { call } = require("../../utils/api");
const { createPage, toast } = require("../../utils/page");
const go = require("../../utils/nav");

createPage({
  data: { loading: true, series: [] },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { series } = await call("getSeries");
      this.setData({ loading: false, series });
    } catch (e) {
      this.setData({ loading: false });
      toast((e && e.message) || "商品加载失败");
    }
  },

  openSeries(e) {
    go.series(e.currentTarget.dataset.id);
  },
});
