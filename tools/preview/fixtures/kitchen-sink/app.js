const util = require("./utils/util");

App({
  globalData: { launched: 0, util },
  onLaunch(options) {
    this.globalData.launched = 1;
    this.globalData.scene = options.scene;
    console.log("app launched", options.scene);
  },
  onShow() {
    this.globalData.shown = (this.globalData.shown || 0) + 1;
  },
});
