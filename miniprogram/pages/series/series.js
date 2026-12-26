// 系列详情：系列的介绍 + 这个系列下的所有单件，可以按材质筛。
// 系列在数据里叫 series（商家端叫器型），families 是它上面的分类（商家端叫系列）。
const { createPage } = require("../../utils/page");
const go = require("../../utils/nav");
const { decorate } = require("../../utils/piece");

createPage({
  data: { series: null, pieces: [], materials: [], material: "", visible: [], notFound: false },

  onLoad(options) {
    this.id = options.id;
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      await this.read("getSeriesDetail", { id: this.id }, (r) => this.render(r));
    } catch (e) {
      // 页面上已经有内容（刷新没成功）就保持原样，只有什么都没有时才显示没找到
      if (!this.data.series) this.setData({ notFound: true });
    }
  },

  render({ series, pieces, materials }) {
    this.setData({ series: Object.assign({}, series, { customText: (series.customMaterials || []).join("、") }), pieces: decorate(pieces), materials, notFound: false });
    this.applyFilter(this.data.material);
  },

  // 选了哪种材质，下面就只显示这种材质的单件。这种材质已经没有了就回到全部
  applyFilter(name) {
    const material = this.data.materials.some((m) => m.name === name) ? name : "";
    this.setData({ material, visible: material ? this.data.pieces.filter((p) => p.material === material) : this.data.pieces });
  },

  setMaterial(e) {
    this.applyFilter(e.currentTarget.dataset.name);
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
