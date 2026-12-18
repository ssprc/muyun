// 商家底栏：工作台 / 订单 / 作品 / 新建 / 更多。
// 它是商家几个根页共用的导航：根页之间用 redirectTo 互切，页面栈一直是 [我的, 当前根页]，不会越切越深；
// 从「我的」进来用 navigateTo，系统返回就回到买家那边。路径都在 utils/nav.js 里。
const { SELL_IN_APP } = require("../../utils/config");
const layout = require("../../utils/layout");
const go = require("../../utils/nav");

const ALL = [
  { key: "home", text: "工作台", icon: "desk" },
  { key: "orders", text: "订单", icon: "receipt" },
  { key: "pieces", text: "作品", icon: "seal" },
  // 新建档案是个子页，不是根页；放在作品和更多之间，和其它项一样等距排列
  { key: "new", text: "新建", icon: "plus" },
  { key: "more", text: "更多", icon: "more" },
];
// 展示模式不收钱，没有订单要管，这一项不出现
const tabs = SELL_IN_APP ? ALL : ALL.filter((t) => t.key !== "orders");

Component({
  properties: {
    // 当前根页的 key：home / orders / pieces / more
    current: { type: String, value: "" },
  },

  data: { tabs: tabs, tabPad: 20 },

  lifetimes: {
    attached() {
      this.setData({ tabPad: layout.get().tabPad });
    },
  },

  methods: {
    tap(e) {
      const key = e.currentTarget.dataset.key;
      if (key === "new") {
        go.workNew("");
        return;
      }
      if (key === this.data.current) return;
      go.workTab(key);
    },
  },
});
