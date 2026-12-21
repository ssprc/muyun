// 页面之间的跳转都从这里走，路径只写一处。
const detail = (id) => wx.navigateTo({ url: `/pages/detail/detail?id=${id}` });
const order = (id, query) =>
  wx.navigateTo({ url: `/pages/order/order?id=${id}${query ? `&${query}` : ""}` });
const to = (url) => wx.navigateTo({ url });
const tab = (url) => wx.switchTab({ url });
const replace = (url) => wx.redirectTo({ url });

// 商家模式：从「我的」进去用 navigateTo（系统返回就回到买家这边）；
// 几个根页（工作台 / 订单 / 作品 / 更多）之间用 redirectTo 互切，栈一直是 [我的, 当前根页]。
const WORK_ROOTS = {
  home: "/pages/work/home/home",
  orders: "/pages/work/orders/orders",
  pieces: "/pages/work/pieces/pieces",
  more: "/pages/work/more/more",
};
// 商家底栏按 key 切根页；不是根页的 key 不动
const workTab = (key) => {
  if (WORK_ROOTS[key]) wx.redirectTo({ url: WORK_ROOTS[key] });
};
module.exports = {
  detail,
  order,
  to,
  tab,
  workTab,
  series: (id) => to(`/pages/series/series?id=${id}`),
  claim: () => to("/pages/claim/claim"),
  // state：unpaid / toShip / shipped / done，不带就是全部
  orders: (state) => to(`/pages/orders/orders${state ? `?state=${state}` : ""}`),
  checkout: (id) => to(`/pages/checkout/checkout?id=${id}`),
  favorites: () => to("/pages/favorites/favorites"),
  // select=1 时点一条地址就返回，给下单页用
  addresses: (select) => to(`/pages/address/list/list${select ? "?select=1" : ""}`),
  addressEdit: (id) => to(`/pages/address/edit/edit${id ? `?id=${id}` : ""}`),
  profile: () => to("/pages/settings/profile"),
  pavilion: () => tab("/pages/pavilion/pavilion"),
  home: () => tab("/pages/home/home"),
  shop: () => tab("/pages/shop/shop"),
  workHome: () => to(WORK_ROOTS.home),
  // state：toShip / shipped / done / refund，不带就是待发货
  workOrders: (state) => replace(`${WORK_ROOTS.orders}${state ? `?state=${state}` : ""}`),
  // filter：sale / pendingClaim / sold / claimed，不带就是全部
  workPieces: (filter) => replace(`${WORK_ROOTS.pieces}${filter ? `?filter=${filter}` : ""}`),
  workMore: () => replace(WORK_ROOTS.more),
  // 商家订单详情是订单列表底下的子页，用 navigateTo；买家的 order(id, query) 指向 pages/order/order
  workOrder: (id) => to(`/pages/work/order/order?id=${id}`),
  workNew: (id) => to(`/pages/work/new/new${id ? `?id=${id}` : ""}`),
  // 商家的目录管理：系列、材质、商品、首页轮播图
  workFamilies: () => to("/pages/work/families/families"),
  workMaterials: () => to("/pages/work/materials/materials"),
  workProducts: () => to("/pages/work/products/products"),
  workProduct: (id) => to(`/pages/work/product/product${id ? `?id=${id}` : ""}`),
  workBanners: () => to("/pages/work/banners/banners"),
};
