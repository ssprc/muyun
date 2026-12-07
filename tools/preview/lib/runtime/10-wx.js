/* ════════════════════════════════════════════════════════════════════════════
 * runtime/10-wx.js — the `wx` API surface
 *
 * Every WeChat API the sources may call needs an entry in `shims`. Anything else
 * throws `wx.xxx is not shimmed in the preview` on access (a Proxy), so gaps are
 * loud in the console panel instead of silently being undefined.
 * APIs follow WeChat's convention: callbacks (success/fail/complete) are invoked
 * and a Promise is returned when no handler is supplied.
 * ════════════════════════════════════════════════════════════════════════════ */

const shims = Object.create(null);
const wx = new Proxy(shims, {
  get(t, k) {
    if (typeof k === "symbol") return undefined;
    if (k in t) return t[k];
    throw new TypeError(`wx.${String(k)} is not shimmed in the preview`);
  },
  has(t, k) {
    return k in t;
  },
  set(t, k, v) {
    t[k] = v;
    return true;
  },
});
shims.cloud = undefined; // real WeChat has no wx.cloud below base library 2.2.3
shims.env = { USER_DATA_PATH: "wxfile://usr" };

/** Invoke the success/fail/complete callbacks of an API call (no promise involved). */
function notify(opts, res, err) {
  const o = opts || {};
  const ctx = ctxStack.length ? ctxStack[ctxStack.length - 1] : null;
  const run = (fn, arg) => {
    if (typeof fn === "function") callSafe(ctx || currentTag(), fn, undefined, [arg], "wx callback");
  };
  if (!err) run(o.success, res || {});
  else run(o.fail, err);
  run(o.complete, err || res || {});
}

/**
 * Callbacks + a promise, like WeChat: `await wx.xxx()` resolves/rejects, but when the
 * caller supplied callbacks no promise is returned (so a handled failure never shows up
 * as an unhandled rejection).
 */
function settle(opts, res, err) {
  notify(opts, res, err);
  const o = opts || {};
  if (typeof o.success === "function" || typeof o.fail === "function" || typeof o.complete === "function") return undefined;
  return err ? Promise.reject(err) : Promise.resolve(res || {});
}

const failWith = (errMsg) => ({ errMsg });
const okWith = (name) => ({ errMsg: `${name}:ok` });

// ───────────────────────────── device / window ─────────────────────────────

const MENU_RECT = { width: 87, height: 32, top: 51, bottom: 83, left: 296, right: 383 };
const BASE_INFO = { SDKVersion: "3.8.0", language: "zh_CN", theme: "light", enableDebug: false, version: "8.0.0" };

/** With a native tab bar WeChat shrinks the window; with a custom one the tab bar overlays the page. */
function windowInfo() {
  const nativeTab = current && current.isTab && !CUSTOM_TAB_BAR;
  const h = nativeTab ? FRAME_H - NATIVE_TAB_TOTAL : FRAME_H;
  return {
    windowWidth: FRAME_W,
    windowHeight: h,
    statusBarHeight: STATUS_H,
    screenHeight: FRAME_H,
    screenWidth: FRAME_W,
    pixelRatio: 3,
    language: "zh_CN",
    theme: "light",
    safeArea: { top: STATUS_H, left: 0, right: FRAME_W, bottom: FRAME_H - SAFE_BOTTOM, width: FRAME_W, height: FRAME_H - SAFE_BOTTOM - STATUS_H },
  };
}

function systemInfo() {
  return Object.assign(windowInfo(), {
    platform: "ios",
    model: "iPhone 14",
    brand: "apple",
    system: "iOS 16.0",
    version: "8.0.0",
    SDKVersion: BASE_INFO.SDKVersion,
    language: "zh_CN",
    theme: "light",
    benchmarkLevel: 50,
    host: { appId: APPJSON.appId || "", language: "zh_CN", version: "8.0.0" },
  });
}

shims.getWindowInfo = () => windowInfo();
shims.getSystemInfoSync = () => systemInfo();
shims.getSystemInfo = (o) => settle(o, systemInfo());
shims.getAppBaseInfo = () => Object.assign({}, BASE_INFO, { host: { appId: APPJSON.appId || "", language: "zh_CN" } });
shims.getDeviceInfo = () => ({ brand: "apple", model: "iPhone 14", system: "iOS 16.0", platform: "ios", benchmarkLevel: 50 });
shims.getMenuButtonBoundingClientRect = () => Object.assign({}, MENU_RECT);
shims.getLaunchOptionsSync = () => launchOptions();
shims.getEnterOptionsSync = () => launchOptions();
shims.getNetworkType = (o) => settle(o, { networkType: "wifi" });
shims.onNetworkStatusChange = () => {};
shims.offNetworkStatusChange = () => {};
shims.vibrateShort = (o) => settle(o, okWith("vibrateShort"));
shims.vibrateLong = (o) => settle(o, okWith("vibrateLong"));
shims.getBatteryInfo = (o) => settle(o, { level: 100, isCharging: false });
shims.canIUse = () => false;

function launchOptions() {
  return clone(lastLaunch || { path: "", scene: 1001, query: {}, shareDate: 0, referrerInfo: {} });
}

// ───────────────────────────── navigation bar ─────────────────────────────

/** Status-bar/capsule text follows the last frontColor (WeChat: #ffffff or #000000). */
shims.setNavigationBarColor = (o) => {
  const front = String((o && o.frontColor) || "").toLowerCase();
  if (decoEl) decoEl.setAttribute("data-front", front === "#ffffff" ? "light" : "dark");
  return settle(o, okWith("setNavigationBarColor"));
};
shims.setNavigationBarTitle = (o) => settle(o, okWith("setNavigationBarTitle"));
shims.setBackgroundColor = (o) => settle(o, okWith("setBackgroundColor"));
shims.showNavigationBarLoading = (o) => settle(o, okWith("showNavigationBarLoading"));
shims.hideNavigationBarLoading = (o) => settle(o, okWith("hideNavigationBarLoading"));
shims.showShareMenu = (o) => settle(o, okWith("showShareMenu"));
shims.hideShareMenu = (o) => settle(o, okWith("hideShareMenu"));
shims.updateShareMenu = (o) => settle(o, okWith("updateShareMenu"));
shims.stopPullDownRefresh = (o) => settle(o, okWith("stopPullDownRefresh"));
shims.startPullDownRefresh = (o) => {
  const inst = current && current.inst;
  if (inst) callLifecycle(inst, inst, "onPullDownRefresh", [], "onPullDownRefresh");
  return settle(o, okWith("startPullDownRefresh"));
};
shims.pageScrollTo = (o) => {
  const opts = o || {};
  const el = current ? current.rootEl : null;
  if (el) {
    let top = Number(opts.scrollTop) || 0;
    if (opts.selector) {
      const target = el.querySelector(translateSelector(opts.selector));
      if (target) top += target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    }
    if (opts.duration && el.scrollTo) el.scrollTo({ top, left: 0, behavior: "smooth" });
    else el.scrollTop = top;
  }
  return settle(o, okWith("pageScrollTo"));
};
shims.nextTick = (fn) => {
  setTimeout(() => fn && callSafe(currentTag(), fn, undefined, [], "wx.nextTick"), 0);
};

// ───────────────────────────── navigation (see 50-router.js) ─────────────────────────────

function navApi(opts, fn, name) {
  // router functions already log failures to the console panel
  const r = fn(opts && opts.url);
  return r.ok ? settle(opts, okWith(name)) : settle(opts, null, failWith(`${name}:fail ${r.errMsg}`));
}
shims.navigateTo = (o) => navApi(o, navigateTo, "navigateTo");
shims.redirectTo = (o) => navApi(o, redirectTo, "redirectTo");
shims.reLaunch = (o) => navApi(o, reLaunch, "reLaunch");
shims.switchTab = (o) => navApi(o, switchTab, "switchTab");
shims.navigateBack = (o) => {
  const r = navigateBack(o && o.delta);
  return r.ok ? settle(o, okWith("navigateBack")) : settle(o, null, failWith(`navigateBack:fail ${r.errMsg}`));
};

// ───────────────────────────── storage (namespaced localStorage + memory) ─────────────────────────────

const STORE_NS = "wxpreview:";
const memStore = new Map();
let storageOK = true;

function storageLoad() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(STORE_NS)) continue;
      const raw = localStorage.getItem(k);
      let v = "";
      if (raw !== "") {
        try {
          v = JSON.parse(raw);
        } catch (e) {
          v = raw;
        }
      }
      memStore.set(k.slice(STORE_NS.length), v);
    }
  } catch (e) {
    storageOK = false;
    hwarn("localStorage is unavailable; storage is kept in memory for this session only");
  }
}

function storageSet(key, value) {
  const s = value === undefined ? "" : safeStringify(value);
  const v = s === "" || s === undefined ? "" : JSON.parse(s);
  memStore.set(key, v);
  if (storageOK) {
    try {
      localStorage.setItem(STORE_NS + key, s === undefined ? "" : s);
    } catch (e) {
      hwarn(`could not persist storage key "${key}": ${e.message}`);
    }
  }
}

function storageGet(key) {
  const v = memStore.get(key);
  return v === undefined ? "" : clone(v);
}

function storageAll() {
  const out = {};
  for (const [k, v] of memStore) out[k] = clone(v);
  return out;
}

shims.setStorageSync = (key, data) => storageSet(String(key), data);
shims.getStorageSync = (key) => storageGet(String(key));
shims.removeStorageSync = (key) => {
  memStore.delete(String(key));
  if (storageOK) localStorage.removeItem(STORE_NS + key);
};
shims.clearStorageSync = () => {
  for (const k of [...memStore.keys()]) memStore.delete(k);
  if (storageOK) {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(STORE_NS)) localStorage.removeItem(k);
    }
  }
};
shims.getStorageInfoSync = () => ({ keys: [...memStore.keys()], currentSize: 0, limitSize: 10240 });
shims.getStorageInfo = (o) => settle(o, shims.getStorageInfoSync());
shims.setStorage = (o) => settle(o, shims.setStorageSync(o.key, o.data) || okWith("setStorage"));
shims.getStorage = (o) => {
  const v = memStore.has(String(o.key)) ? storageGet(o.key) : undefined;
  if (v === undefined) return settle(o, null, failWith("getStorage:fail data not found"));
  return settle(o, { data: v });
};
shims.removeStorage = (o) => settle(o, shims.removeStorageSync(o.key) || okWith("removeStorage"));
shims.clearStorage = (o) => settle(o, shims.clearStorageSync() || okWith("clearStorage"));

// ───────────────────────────── media / files ─────────────────────────────

let imageCursor = 0;
function nextImage() {
  if (!IMAGES.length) return null;
  const name = IMAGES[imageCursor % IMAGES.length];
  imageCursor++;
  return "/images/" + name;
}

shims.chooseMedia = (o) => {
  const count = Math.max(1, Math.min(9, Number((o && o.count) || 1)));
  if (!IMAGES.length) return settle(o, null, failWith("chooseMedia:fail no images under miniprogram/images to pick from"));
  const tempFiles = [];
  for (let i = 0; i < count; i++) tempFiles.push({ tempFilePath: nextImage(), size: 0 });
  return settle(o, { tempFiles, type: "image" });
};
shims.chooseImage = (o) => {
  const count = Math.max(1, Math.min(9, Number((o && o.count) || 1)));
  if (!IMAGES.length) return settle(o, null, failWith("chooseImage:fail no images under miniprogram/images to pick from"));
  const paths = [];
  for (let i = 0; i < count; i++) paths.push(nextImage());
  return settle(o, { tempFilePaths: paths, tempFiles: paths.map((p) => ({ path: p, size: 0 })) });
};
shims.compressImage = (o) => settle(o, { tempFilePath: (o && o.src) || "" });
shims.previewImage = (o) => showImagePreview(o || {});
shims.getImageInfo = (o) =>
  new Promise((resolve, reject) => {
    const src = resolveSrc((o && o.src) || "", null);
    const img = new Image();
    img.onload = () => {
      const res = { width: img.naturalWidth, height: img.naturalHeight, path: src, type: "image", orientation: "up" };
      notify(o, res);
      resolve(res);
    };
    img.onerror = () => {
      const err = failWith("getImageInfo:fail image not found");
      notify(o, null, err);
      reject(err);
    };
    img.src = src;
  });
shims.saveImageToPhotosAlbum = (o) => settle(o, okWith("saveImageToPhotosAlbum"));

shims.getFileSystemManager = () => {
  const fs = {
    env: { USER_DATA_PATH: "wxfile://usr" },
    saveFile: (o) => settle(o, { savedFilePath: (o && o.tempFilePath) || "" }),
  };
  return new Proxy(fs, {
    get(t, k) {
      if (k in t) return t[k];
      throw new TypeError(`FileSystemManager.${String(k)} is not shimmed in the preview`);
    },
  });
};

// ───────────────────────────── misc ─────────────────────────────

let scanResultValue = DEFAULT_SCAN_RESULT;
shims.scanCode = (o) => settle(o, { result: scanResultValue, scanType: "QR_CODE", charSet: "UTF-8", rawData: scanResultValue });
shims.requestPayment = (o) => {
  // WeChat's payment sheet is not emulated: the payment "succeeds" after 800 ms.
  const res = okWith("requestPayment");
  return new Promise((resolve) => {
    setTimeout(() => {
      notify(o, res);
      resolve(res);
    }, 800);
  });
};
shims.setClipboardData = (o) => {
  const data = String((o && o.data) || "");
  const write = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(data).catch(() => {}) : Promise.resolve();
  return write.then(() => {
    showToast({ title: "内容已复制", icon: "none", duration: 1500 });
    return settle(o, okWith("setClipboardData"));
  });
};
shims.getClipboardData = (o) => settle(o, { data: "" });

shims.login = (o) => settle(o, { code: "preview-code-0123456789" });
shims.checkSession = (o) => settle(o, okWith("checkSession"));
shims.getUserProfile = (o) => settle(o, null, failWith("getUserProfile:fail can only be invoked by user TAP gesture."));
shims.getUserInfo = (o) => settle(o, { userInfo: { nickName: "微信用户", avatarUrl: "", gender: 0, country: "China", province: "", city: "" }, rawData: "{}" });
shims.authorize = (o) => settle(o, okWith("authorize"));
shims.getSetting = (o) => settle(o, { authSetting: {}, subscriptionsSetting: {} });
shims.openSetting = (o) => settle(o, { authSetting: {} });
shims.makePhoneCall = (o) => {
  hlog(`makePhoneCall(${(o && o.phoneNumber) || ""}) — not performed in the preview`);
  return settle(o, okWith("makePhoneCall"));
};

const NO_NETWORK = "preview runs offline: network APIs are not shimmed";
for (const name of ["request", "uploadFile", "downloadFile", "connectSocket"]) {
  shims[name] = (o) => {
    hwarn(`wx.${name} called — ${NO_NETWORK}`);
    return settle(o, null, failWith(`${name}:fail ${NO_NETWORK}`));
  };
}

/** Objects whose every method is a harmless no-op (chained calls still work). */
function noOpObject() {
  const fn = () => undefined;
  return new Proxy(
    {},
    {
      get(t, k) {
        if (typeof k === "symbol") return undefined;
        if (k === "then") return undefined;
        return fn;
      },
    },
  );
}
shims.createInnerAudioContext = () => noOpObject("InnerAudioContext");
shims.getUpdateManager = () => noOpObject("UpdateManager");
shims.createVideoContext = () => noOpObject("VideoContext");
shims.createCameraContext = () => noOpObject("CameraContext");
shims.createMapContext = () => noOpObject("MapContext");
shims.createAnimation = () => {
  const steps = [];
  const chain = new Proxy(
    { export() { return { actions: steps }; } },
    {
      get(t, k) {
        if (k in t) return t[k];
        return () => chain;
      },
    },
  );
  return chain;
};
shims.createIntersectionObserver = () => noOpObject("IntersectionObserver");
shims.createSelectorQuery = () => new SelectorQuery(current ? current.rootEl : frame, current ? current.inst : null);
shims.onMemoryWarning = () => {};
shims.onError = () => {};
shims.onUnhandledRejection = () => {};
shims.onAppShow = () => {};
shims.onAppHide = () => {};

// ───────────────────────────── overlays (see 60-overlays.js) ─────────────────────────────

shims.showToast = (o) => showToast(o || {});
shims.hideToast = () => hideToast();
shims.showLoading = (o) => showLoading(o || {});
shims.hideLoading = () => hideToast();
shims.showModal = (o) => showModal(o || {});
shims.showActionSheet = (o) => showActionSheet(o || {});
shims.hideActionSheet = (o) => settle(o, okWith("hideActionSheet"));
