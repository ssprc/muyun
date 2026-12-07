// 自定义导航栏（app.json 里 navigationStyle 为 custom，状态栏留白也要自己画）。
// back：显示返回键；没有上一页时去 home（标签页用 switchTab 打开）。
// onImage：首图压顶的页面用，只画一个浮在图上的返回键。
const layout = require("../../utils/layout");

Component({
  properties: {
    title: { type: String, value: "" },
    back: { type: Boolean, value: false },
    onImage: { type: Boolean, value: false },
    home: { type: String, value: "/pages/home/home" },
  },

  data: { statusBarHeight: 44, navHeight: 44, capsuleTop: 48 },

  lifetimes: {
    attached() {
      this.setData(layout.get());
    },
  },

  methods: {
    goBack() {
      const pages = getCurrentPages();
      if (pages.length > 1) {
        wx.navigateBack({ delta: 1 });
        return;
      }
      wx.switchTab({
        url: this.data.home,
        fail: () => wx.reLaunch({ url: this.data.home }),
      });
    },
  },
});
