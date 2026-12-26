// 商家 · 更多：目录管理的入口（系列、器型、材质、轮播图）、界面风格、切回买家模式。商家模式的一个根页。
const { createPage } = require("../../../utils/page");
const go = require("../../../utils/nav");
const { setTheme } = require("../../../utils/theme");

createPage({
  goFamilies() {
    go.workFamilies();
  },

  goProducts() {
    go.workProducts();
  },

  goMaterials() {
    go.workMaterials();
  },

  goBanners() {
    go.workBanners();
  },

  // 浅色美术馆 / 暗厅 两套风格
  pickTheme() {
    wx.showActionSheet({
      itemList: ["浅色美术馆", "暗厅"],
      success: (res) => {
        const theme = setTheme(res.tapIndex === 1 ? "dark" : "light");
        this.setData({ theme });
      },
    });
  },

  // 回到买家这边的标签页；商家页会被 switchTab 关掉
  leave() {
    go.home();
  },
});
