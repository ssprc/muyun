const { USE_MOCK } = require("./config");
const { callMock, uploadMock } = require("./mock");

/**
 * 统一的数据访问层：页面只调这里，不直接碰数据库。
 * 本地模式走 utils/mock.js；云端模式所有读写都经过云函数。
 * 出错时 reject 的 Error 带 message（可直接给用户看）和 code（页面据此决定提示放哪里）。
 */

// ---------- 读取的缓存 ----------
// 这些是读接口，可以缓存。store：公开的目录数据，存到本地，下次启动先用它渲染；true：只留在内存里。
// 不在表里的接口都当写入看：成功后把缓存清掉，下一次读取重新拿。
const READS = {
  getHome: "store",
  getSeries: "store",
  getSeriesDetail: "store",
  getPiece: true,
  getGallery: true,
  getFavorites: true,
  getUser: true,
  getOrders: true,
  getOrder: true,
  getAddresses: true,
  listPieces: true,
  listOrders: true,
  adminCheck: true,
};
const STORE_PREFIX = "wuxiang.cache.v1:";
const STORE_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 本地那份超过 7 天就不用了
const STORE_MAX_SIZE = 300 * 1000; // 太长的（微信单个键上限 1MB）不往本地存
const memory = {}; // key -> 结果的 JSON 字符串
let version = 0; // 每清一次缓存加一：清缓存之前发出去的请求，回来也不存

const keyOf = (name, data) => name + ":" + JSON.stringify(data || {});

// 有缓存就返回结果的 JSON 字符串，没有返回 null。本地那份第一次用到才读进来
function peek(name, data) {
  const key = keyOf(name, data);
  if (memory[key]) return memory[key];
  if (READS[name] !== "store") return null;
  try {
    const saved = wx.getStorageSync(STORE_PREFIX + key);
    if (saved && saved.raw && Date.now() - saved.at < STORE_MAX_AGE) return (memory[key] = saved.raw);
  } catch (e) {
    // 本地读不出来就当没有缓存
  }
  return null;
}

function keep(name, data, raw, started) {
  if (started !== version) return; // 请求发出去之后有过写入，结果可能旧了，不留
  const key = keyOf(name, data);
  memory[key] = raw;
  if (READS[name] === "store" && raw.length < STORE_MAX_SIZE) {
    try {
      wx.setStorageSync(STORE_PREFIX + key, { raw, at: Date.now() });
    } catch (e) {
      // 存不进去（满了或不让存）就只在内存里留着
    }
  }
}

// 清掉全部缓存。写入成功之后调；演示数据重置的时候也调
function clearCache() {
  version += 1;
  Object.keys(memory).forEach((k) => delete memory[k]);
  try {
    wx.getStorageInfoSync()
      .keys.filter((k) => k.indexOf(STORE_PREFIX) === 0)
      .forEach((k) => wx.removeStorageSync(k));
  } catch (e) {
    // 清不掉也不影响：到期的本地缓存自己会失效
  }
}

function request(name, data) {
  if (USE_MOCK) return callMock(name, data);

  return new Promise((resolve, reject) => {
    wx.cloud.callFunction({
      name,
      data,
      success: (res) => {
        const result = res.result || {};
        if (result.ok) {
          resolve(result);
        } else {
          const err = new Error(result.msg || "操作失败，请重试");
          err.code = result.code || "";
          reject(err);
        }
      },
      fail: (err) => {
        console.error(`云函数 ${name} 调用失败`, err);
        reject(new Error("网络异常，请检查网络后重试"));
      },
    });
  });
}

function call(name, data = {}) {
  const started = version;
  return request(name, data).then((result) => {
    if (READS[name]) keep(name, data, JSON.stringify(result), started);
    else clearCache();
    return result;
  });
}

/**
 * 页面读数据走这里（页面里是 this.read）：有缓存就先用缓存渲染，不等网络，再在后台刷新一遍；
 * 刷新回来的数据和缓存一样就不再渲染。没有缓存就等网络。
 * 失败时，手上有缓存就保持现状、不报错；没有缓存才 reject，由页面显示失败状态。
 */
function read(page, name, data, render) {
  const key = keyOf(name, data);
  const started = version;
  const cached = peek(name, data);
  const show = (raw) => {
    // 页面已经关了，或者这份数据已经在页面上：不渲染，轮播、筛选和滚动位置都保持原样
    if (page.gone || (page.shown && page.shown[key] === raw)) return;
    (page.shown = page.shown || {})[key] = raw;
    render(JSON.parse(raw));
  };
  if (cached) show(cached);
  else if (page.shown) delete page.shown[key]; // 这次要从网络拿：回来一定渲染
  return request(name, data).then(
    (result) => {
      const raw = JSON.stringify(result);
      keep(name, data, raw, started);
      show(raw);
    },
    (e) => {
      if (!cached) throw e;
    }
  );
}

/** 保存照片到云存储：本地模式存成本地文件；云端模式按目录上传（pieces / avatars / series / banners），返回 fileID。 */
function uploadImage(filePath, folder = "pieces") {
  if (USE_MOCK) return uploadMock(filePath);

  const ext = (filePath.match(/\.(\w+)$/) || [null, "jpg"])[1];
  const cloudPath = `${folder}/${Date.now()}-${Math.floor(Math.random() * 10000)}.${ext}`;
  return new Promise((resolve, reject) => {
    wx.cloud.uploadFile({
      cloudPath,
      filePath,
      success: (res) => resolve(res.fileID),
      fail: () => reject(new Error("照片上传失败，请重试")),
    });
  });
}

module.exports = { call, read, uploadImage, clearCache };
