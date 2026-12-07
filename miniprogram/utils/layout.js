// 屏幕布局尺寸：自定义导航栏、底栏、标签栏都靠这些数。
// 用 getWindowInfo 和胶囊按钮的位置推算，只量一次。
let cached = null;

function measure() {
  if (cached) return cached;

  let win = {};
  try {
    win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
  } catch (e) {
    win = {};
  }

  const statusBarHeight = win.statusBarHeight || 20;
  let navHeight = 44;
  let capsuleTop = statusBarHeight + 4;
  try {
    const m = wx.getMenuButtonBoundingClientRect();
    if (m && m.height) {
      // 导航栏高度 = 胶囊上下留白对称，最少 44，和系统导航栏一致
      navHeight = Math.max(44, (m.top - statusBarHeight) * 2 + m.height);
      capsuleTop = m.top;
    }
  } catch (e) {
    // 拿不到胶囊位置时用默认值
  }

  let safeBottom = 0;
  if (win.safeArea && win.screenHeight) {
    safeBottom = Math.max(0, win.screenHeight - win.safeArea.bottom);
  }

  cached = {
    windowWidth: win.windowWidth || 390,
    statusBarHeight,
    navHeight,
    capsuleTop,
    safeBottom,
    footPad: Math.max(32, safeBottom),
    tabPad: Math.max(20, safeBottom),
  };
  cached.tabHeight = 8 + 56 + cached.tabPad;
  return cached;
}

module.exports = { get: measure };
