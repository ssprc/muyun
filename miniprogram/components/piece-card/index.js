// 作品卡片：首页、商品详情页、展馆、收藏、作品详情页都用它。piece 里要有 image / no / name / status / priceText / tail。
Component({
  properties: {
    piece: { type: Object, value: null },
  },

  methods: {
    open() {
      const p = this.data.piece;
      if (p && p._id) this.triggerEvent("open", { id: p._id });
    },
  },
});
