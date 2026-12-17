// 主理人身份：adminCheck 第一次查到就记在本地，之后再进「我的」或商家模式不用等云函数回来才显示入口。
// 这只是显示用的缓存，商家接口的权限校验都在云函数里按 openid 做，不靠它。
const KEY = "wuxiang.admin";

function getAdmin() {
  try {
    return wx.getStorageSync(KEY) === "1";
  } catch (e) {
    return false;
  }
}

function setAdmin(isAdmin) {
  try {
    if (isAdmin) wx.setStorageSync(KEY, "1");
    else wx.removeStorageSync(KEY);
  } catch (e) {
    // 存不进去时只是下次进来要等云函数，不影响权限
  }
  const app = getApp();
  if (app) app.globalData.isAdmin = !!isAdmin;
  return !!isAdmin;
}

module.exports = { getAdmin, setAdmin, KEY };
