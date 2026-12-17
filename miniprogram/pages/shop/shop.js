// 商品：顶上按系列切换，下面是商品（器型）的列表。点一个商品进去看它下面的所有单件。
const { createPage, toast } = require("../../utils/page");
const go = require("../../utils/nav");

const ALL = "全部商品";

createPage({
  data: { loading: true, families: [], familyId: "", familyName: ALL, all: [], series: [] },

  onShow() {
    this.load();
  },

  async load() {
    try {
      await this.read("getSeries", {}, (r) => this.render(r));
    } catch (e) {
      this.setData({ loading: false });
      toast((e && e.message) || "商品加载失败");
    }
  },

  render({ families, series }) {
    this.setData({ loading: false, families, all: series });
    this.applyFilter(this.data.familyId);
  },

  // 选了哪个系列，下面就只显示这个系列下的商品。没选、或者这个系列已经没有了，就显示全部
  applyFilter(id) {
    const family = this.data.families.find((f) => f._id === id);
    const familyId = family ? id : "";
    this.setData({
      familyId,
      familyName: family ? family.name : ALL,
      series: family ? this.data.all.filter((s) => s.familyId === id) : this.data.all,
    });
  },

  setFamily(e) {
    this.applyFilter(e.currentTarget.dataset.id);
  },

  openSeries(e) {
    go.series(e.currentTarget.dataset.id);
  },
});
