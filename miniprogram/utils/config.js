// 本地演示模式：true 时所有数据走 utils/mock.js，不请求云开发；云端部署完成后改为 false。
const USE_MOCK = false;
const CLOUD_ENV = "cloud1-d1g7bd63p65724412";
// 站内交易：true 时作品详情页可以购买，「我的」里有订单和收货地址，商家工作台先进订单。
// 现在交易在站外完成，小程序只负责展示、认领（锁单）和入藏，所以关着。支付和订单的页面、云函数都留着，打开开关就能用。
const SELL_IN_APP = false;
// 凭档案卡输编号和认领码的认领入口：false 时「我的」页没有「认领藏品」、展馆页没有档案卡引导。
// 流程已经做完，只是暂不推广印卡；页面和云函数都留着，打开开关就能用。
const SHOW_CODE_CLAIM = false;

module.exports = { USE_MOCK, CLOUD_ENV, SELL_IN_APP, SHOW_CODE_CLAIM };
