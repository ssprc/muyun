// 作品卡片：首页、系列页、展馆、收藏都用它。piece 里要有 image / no / name / status / priceText / tail。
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
