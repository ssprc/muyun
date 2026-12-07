// 个人资料：换头像、改昵称、绑定手机号。
// 头像和手机号用微信的开放能力按钮；预览器等不支持的环境退回到相册选图和直接记下号码。
const { call, uploadImage } = require("../../utils/api");
const { createPage, toast } = require("../../utils/page");

const maskPhone = (p) => (/^\d{11}$/.test(p || "") ? `${p.slice(0, 3)}****${p.slice(7)}` : p || "");
const canUse = (what) => {
  try {
    return !!wx.canIUse(what);
  } catch (e) {
    return false;
  }
};

createPage({
  data: { user: { nickName: "", avatarUrl: "", phone: "" }, phoneText: "", uploading: false },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { user } = await call("getUser");
      this.setData({ user, phoneText: maskPhone(user.phone) });
    } catch (e) {
      toast((e && e.message) || "资料加载失败");
    }
  },

  // 真机上按钮会弹出微信的头像选择，这里不做事；不支持的环境从相册选
  onAvatarTap() {
    if (canUse("button.open-type.chooseAvatar")) return;
    Promise.resolve()
      .then(() => wx.chooseMedia({ count: 1, mediaType: ["image"], sourceType: ["album", "camera"], sizeType: ["compressed"] }))
      .then((res) => this.uploadAvatar(res.tempFiles[0].tempFilePath))
      .catch((err) => {
        if (err && err.message) toast(err.message);
      });
  },

  onAvatar(e) {
    const url = e.detail && e.detail.avatarUrl;
    if (url) this.uploadAvatar(url);
  },

  async uploadAvatar(path) {
    this.setData({ uploading: true });
    try {
      const avatarUrl = await uploadImage(path, "avatars");
      const { user } = await call("updateProfile", { avatarUrl });
      this.setData({ user, uploading: false });
    } catch (e) {
      this.setData({ uploading: false });
      if (e && e.message) toast(e.message);
    }
  },

  async onNick(e) {
    const name = (e.detail.value || "").trim();
    if (!name) {
      toast("昵称不能为空");
      return;
    }
    if (name === (this.data.user && this.data.user.nickName)) return;
    try {
      const { user } = await call("updateProfile", { nickName: name });
      this.setData({ user });
      toast("昵称已更新");
    } catch (err) {
      toast((err && err.message) || "昵称没有保存");
    }
  },

  // 真机上按钮会弹出微信的手机号授权；不支持的环境直接记一个演示号码
  onPhoneTap() {
    if (canUse("button.open-type.getPhoneNumber")) return;
    this.bindPhone("");
  },

  onPhone(e) {
    const d = e.detail || {};
    // 用户拒绝时没有 code，不提示
    if (!d.code) return;
    this.bindPhone(d.code);
  },

  async bindPhone(code) {
    try {
      const { user } = await call("bindPhone", { code });
      this.setData({ user, phoneText: maskPhone(user.phone) });
      toast("手机号已绑定");
    } catch (e) {
      toast((e && e.message) || "绑定没有成功");
    }
  },
});
