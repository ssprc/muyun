const { USE_MOCK } = require("./config");
const { callMock, uploadMock } = require("./mock");

/**
 * 统一的数据访问层：页面只调这里，不直接碰数据库。
 * 本地模式走 utils/mock.js；云端模式所有读写都经过云函数。
 * 出错时 reject 的 Error 带 message（可直接给用户看）和 code（页面据此决定提示放哪里）。
 */
function call(name, data = {}) {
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

module.exports = { call, uploadImage };
