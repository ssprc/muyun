const { USE_MOCK, CLOUD_ENV } = require("./utils/config");
const layout = require("./utils/layout");
const theme = require("./utils/theme");
const admin = require("./utils/admin");

App({
  globalData: {
    layout: layout.get(),
    theme: "light",
    // 主理人身份的缓存值，真正的校验在云函数里（adminCheck）
    isAdmin: admin.getAdmin(),
    // 地址簿里选中的地址 id，带回给下单页用一次
    pickAddressId: "",
  },

  onLaunch() {
    this.globalData.theme = theme.getTheme();

    if (USE_MOCK) {
      console.info("物相当前使用本地演示数据，不会请求云开发");
      return;
    }
    if (!wx.cloud) {
      console.error("请使用 2.2.3 以上的基础库以使用云能力");
      return;
    }
    wx.cloud.init({
      env: CLOUD_ENV,
      traceUser: true,
    });
  },
});
