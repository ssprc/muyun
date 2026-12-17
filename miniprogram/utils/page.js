const theme = require("./theme");
const layout = require("./layout");
const api = require("./api");
const { SELL_IN_APP } = require("./config");

/**
 * 页面工厂：把风格、布局尺寸和站内交易的开关（sellInApp）写进 data，每次 onShow 刷新（切了风格回到页面就生效），
 * 并设置状态栏文字颜色。opts.onImage 为 true 时，每次进页面状态栏先设成白字（首图压顶的页面用）；
 * 首页的首图会滑走，它在自己的 onShow 里按滚动位置再调 theme.applyBar 换色。
 * 用法：createPage({ data, onLoad, ... }, { onImage: true })
 */
function createPage(config, opts = {}) {
  const scope = () => Object.assign({ theme: theme.getTheme(), sellInApp: SELL_IN_APP }, layout.get());
  config.data = Object.assign(scope(), config.data || {});

  // 页面读数据都走它：先出缓存、后台刷新，数据没变不重画。见 utils/api.js 的 read
  config.read = function (name, data, render) {
    return api.read(this, name, data, render);
  };

  // 页面关掉以后，后台刷新回来就不再往页面上写
  const onUnload = config.onUnload;
  config.onUnload = function () {
    this.gone = true;
    if (onUnload) onUnload.call(this);
  };

  const onShow = config.onShow;
  config.onShow = function () {
    const next = scope();
    let changed = false;
    Object.keys(next).forEach((k) => {
      if (this.data[k] !== next[k]) changed = true;
    });
    if (changed) this.setData(next);
    theme.applyBar(this.data.theme, !!opts.onImage);
    if (onShow) onShow.call(this);
  };

  return Page(config);
}

function toast(title) {
  wx.showToast({ title: String(title || ""), icon: "none" });
}

/** 统一的报错提示：e.message 没有时用 fallback。 */
function fail(fallback) {
  return (e) => toast((e && e.message) || fallback || "操作失败，请重试");
}

module.exports = { createPage, toast, fail };
