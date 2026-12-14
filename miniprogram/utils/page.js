const theme = require("./theme");
const layout = require("./layout");
const { SELL_IN_APP } = require("./config");

/**
 * 页面工厂：把风格、布局尺寸和站内交易的开关（sellInApp）写进 data，每次 onShow 刷新（切了风格回到页面就生效），
 * 并设置状态栏文字颜色。opts.onImage 为 true 时状态栏固定白字。
 * 用法：createPage({ data, onLoad, ... }, { onImage: true })
 */
function createPage(config, opts = {}) {
  const scope = () => Object.assign({ theme: theme.getTheme(), sellInApp: SELL_IN_APP }, layout.get());
  config.data = Object.assign(scope(), config.data || {});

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
