// 页面之间的跳转都从这里走，路径只写一处。
const detail = (id) => wx.navigateTo({ url: `/pages/detail/detail?id=${id}` });
const order = (id, query) =>
  wx.navigateTo({ url: `/pages/order/order?id=${id}${query ? `&${query}` : ""}` });
const to = (url) => wx.navigateTo({ url });
const tab = (url) => wx.switchTab({ url });

module.exports = {
  detail,
  order,
  to,
  tab,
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
  workOrders: () => to("/pages/work/orders/orders"),
  workPieces: () => to("/pages/work/pieces/pieces"),
  workNew: (id) => to(`/pages/work/new/new${id ? `?id=${id}` : ""}`),
  // 商家的目录管理：系列、材质、商品
  workFamilies: () => to("/pages/work/families/families"),
  workMaterials: () => to("/pages/work/materials/materials"),
  workProducts: () => to("/pages/work/products/products"),
  workProduct: (id) => to(`/pages/work/product/product${id ? `?id=${id}` : ""}`),
};
