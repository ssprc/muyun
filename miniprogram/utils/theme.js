// 界面风格：浅色美术馆（默认）或 暗厅。存本地，换手机不跟着走。
// 暗厅只换颜色值不换名字，见 app.wxss 里的 .theme-dark。
const KEY = "wuxiang.theme";
const PALETTE = {
  light: { frontColor: "#000000", backgroundColor: "#F4F1EA" },
  dark: { frontColor: "#ffffff", backgroundColor: "#100D0A" },
};

function getTheme() {
  try {
    return wx.getStorageSync(KEY) === "dark" ? "dark" : "light";
  } catch (e) {
    return "light";
  }
}

function setTheme(name) {
  const theme = name === "dark" ? "dark" : "light";
  try {
    wx.setStorageSync(KEY, theme);
  } catch (e) {
    // 存不进去时只在本次运行内生效
  }
  const app = getApp();
  if (app) app.globalData.theme = theme;
  // 状态栏文字颜色当场就换，不用等下次进页面
  applyBar(theme, false);
  return theme;
}

/** 状态栏文字颜色跟着风格走；onImage 的页面首图压顶，固定用白字。 */
function applyBar(theme, onImage) {
  const p = onImage ? PALETTE.dark : PALETTE[theme] || PALETTE.light;
  try {
    wx.setNavigationBarColor({ frontColor: p.frontColor, backgroundColor: p.backgroundColor });
  } catch (e) {
    // 个别环境不支持时不影响页面
  }
  try {
    wx.setBackgroundColor({
      backgroundColor: p.backgroundColor,
      backgroundColorTop: p.backgroundColor,
      backgroundColorBottom: p.backgroundColor,
    });
  } catch (e) {
    // 同上
  }
}

module.exports = { getTheme, setTheme, applyBar, KEY };
