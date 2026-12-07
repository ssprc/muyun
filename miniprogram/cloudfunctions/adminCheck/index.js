const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

// 主理人微信 openid 白名单：在云函数日志或 adminCheck 返回中可查看自己的 openid
const ADMIN_OPENIDS = ["在此填入主理人的openid"];

exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  return {
    ok: true,
    isAdmin: ADMIN_OPENIDS.includes(OPENID),
    // 首次配置时可临时打开下一行，登录商家通道后在控制台日志查看自己的 openid
    // openid: OPENID,
  };
};
