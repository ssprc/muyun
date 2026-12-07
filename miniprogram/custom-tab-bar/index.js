// 自定义标签栏：首页 / 商品 / 展馆 / 我的。每个标签页各有一个实例，切页时按当前路由高亮。
// 风格和底部留白每次显示时重新读，换了风格回到页面就生效。
const layout = require("../utils/layout");
const theme = require("../utils/theme");

Component({
  data: {
    current: "",
    theme: "light",
    tabPad: 20,
    tabs: [
      { path: "pages/home/home", text: "首页", icon: "home" },
      { path: "pages/shop/shop", text: "商品", icon: "grid" },
      { path: "pages/pavilion/pavilion", text: "展馆", icon: "gallery" },
      { path: "pages/profile/profile", text: "我的", icon: "user" },
    ],
  },

  lifetimes: {
    attached() {
      this.refresh();
    },
  },

  pageLifetimes: {
    show() {
      this.refresh();
    },
  },

  methods: {
    refresh() {
      const pages = getCurrentPages();
      const next = {
        current: pages.length ? pages[pages.length - 1].route : "",
        theme: theme.getTheme(),
        tabPad: layout.get().tabPad,
      };
      const d = this.data;
      if (next.current !== d.current || next.theme !== d.theme || next.tabPad !== d.tabPad) this.setData(next);
    },

    switchTab(e) {
      const path = e.currentTarget.dataset.path;
      if (path !== this.data.current) wx.switchTab({ url: "/" + path });
    },
  },
});
