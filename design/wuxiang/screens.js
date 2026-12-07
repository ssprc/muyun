/* 物相 页面模板。每个函数返回一个 390×844 屏幕的内部 HTML，无限画布和可交互原型共用。
   data-go / data-act 是给可交互原型用的导航和动作标记，在画布里不生效。 */
const WX = (function () {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  /* 1.6px 单线图标，随文字颜色 */
  const ICONS = {
    gallery: '<rect x="3.8" y="4.8" width="16.4" height="14.4"/><path d="M7.4 15.4l3.3-4.2 2.5 2.8 1.9-2.1 2.5 3.5"/>',
    grid: '<rect x="4" y="4" width="6.6" height="6.6"/><rect x="13.4" y="4" width="6.6" height="6.6"/><rect x="4" y="13.4" width="6.6" height="6.6"/><rect x="13.4" y="13.4" width="6.6" height="6.6"/>',
    user: '<circle cx="12" cy="8.4" r="3.4"/><path d="M5 19.6c1.3-3.6 4-5.4 7-5.4s5.7 1.8 7 5.4"/>',
    back: '<path d="M14.6 5.4 8 12l6.6 6.6"/>',
    chevron: '<path d="m9.4 6 6 6-6 6"/>',
    share: '<path d="M12 14.6V4.6"/><path d="M8 8.2 12 4.4l4 3.8"/><path d="M5.4 13v6.6h13.2V13"/>',
    seal: '<rect x="4.6" y="4.6" width="14.8" height="14.8"/><path d="M9 8.6h6M12 8.6v6.8M9.2 12.2h5.6"/>',
    alert: '<circle cx="12" cy="12" r="8.2"/><path d="M12 8v4.6"/><path d="M12 15.6v.4"/>',
    refresh: '<path d="M19.4 12a7.4 7.4 0 1 1-2.2-5.2"/><path d="M19.6 4.6v4.6H15"/>',
    scan: '<path d="M4.6 8.4V4.6h3.8M15.6 4.6h3.8v3.8M19.4 15.6v3.8h-3.8M8.4 19.4H4.6v-3.8"/><path d="M7.6 12h8.8"/>',
    plus: '<path d="M12 5.4v13.2M5.4 12h13.2"/>',
    truck: '<path d="M3.6 6.6h10.2v9.6H3.6z"/><path d="M13.8 10h3.8l3 3.2v3h-6.8"/><circle cx="7.6" cy="17.4" r="1.6"/><circle cx="17" cy="17.4" r="1.6"/>',
    check: '<circle cx="12" cy="12" r="8.2"/><path d="m8.4 12.2 2.4 2.4 4.8-5"/>',
    signal: '<rect x="0" y="7" width="3" height="4" rx=".6" fill="currentColor" stroke="none"/><rect x="4.6" y="4.8" width="3" height="6.2" rx=".6" fill="currentColor" stroke="none"/><rect x="9.2" y="2.4" width="3" height="8.6" rx=".6" fill="currentColor" stroke="none"/><rect x="13.8" y="0" width="3" height="11" rx=".6" fill="currentColor" stroke="none"/>',
    wifi: '<path d="M1.4 4a9.4 9.4 0 0 1 13.2 0"/><path d="M4 6.8a5.6 5.6 0 0 1 8 0"/><circle cx="8" cy="9.8" r="1.1" fill="currentColor" stroke="none"/>',
    battery: '<rect x=".5" y=".5" width="21" height="10" rx="2.6"/><rect x="2" y="2" width="17" height="7" rx="1.2" fill="currentColor" stroke="none"/><path d="M23 3.8v3.4" stroke-width="1.4"/>',
  };
  const ic = (name) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || "") + '</svg>';
  const sicons = '<span class="wx-sicons" aria-hidden="true">' + ic("signal") + ic("wifi") + ic("battery") + '</span>';
  const capsule = '<div class="wx-capsule" aria-hidden="true"><i class="dots">•••</i><i class="split"></i><i class="target"></i></div>';
  const yuan = (n) => "¥" + n;

  /* 状态栏 + 胶囊 + 导航。onImage 时全部浮在首图上。 */
  function chrome(o = {}) {
    const status = '<div class="wx-status"><time>9:41</time>' + sicons + '</div>' + capsule;
    if (o.onImage) return status + '<div class="wx-float-nav"><a class="wx-back" href="' + (o.back || "#home") + '" data-go="back" aria-label="返回">' + ic("back") + '</a></div>';
    const nav = (o.back || o.title)
      ? '<div class="wx-nav">' + (o.back ? '<a class="wx-back" href="' + o.back + '" data-go="back" aria-label="返回">' + ic("back") + '</a>' : "")
        + (o.title ? '<' + (o.titleHeading === false ? "span" : "h1") + ' class="wx-h2' + (o.titleHeading === false ? " wx-nav-title" : "") + '" id="wx-title">' + o.title + "</" + (o.titleHeading === false ? "span" : "h1") + ">" : "") + "</div>"
      : "";
    return status + nav;
  }

  function tabbar(active) {
    const cur = (k) => 'href="#' + k + '" data-go="' + k + '" aria-current="' + (active === k ? "page" : "false") + '"';
    return '<nav class="wx-tabbar" data-full-bleed aria-label="主导航">'
      + '<a class="wx-tab" ' + cur("home") + '>' + ic("gallery") + '<span>展厅</span></a>'
      + '<a class="wx-tab" ' + cur("pavilion") + '>' + ic("grid") + '<span>我的展馆</span></a>'
      + '<a class="wx-tab" ' + cur("profile") + '>' + ic("user") + '<span>我的</span></a>'
      + '</nav><div class="wx-homebar" aria-hidden="true"></div>';
  }

  const pieceOf = (S, id) => S.pieces.find((p) => p.id === id);
  const isMine = (S, id) => S.pavilion.indexOf(id) !== -1;
  const detailHref = (id) => 'href="#detail/' + id + '" data-go="detail" data-id="' + id + '"';

  const CARD_TAIL = { pendingClaim: "等待认领" };
  function card(S, p) {
    const mine = isMine(S, p.id);
    const tail = p.status === "sale"
      ? '<span class="wx-price wx-num">' + yuan(p.price) + '</span>'
      : '<span class="wx-caption">' + (p.status === "claimed" ? (mine ? "已入藏" : "已被收藏") : CARD_TAIL[p.status]) + '</span>';
    return '<a class="wx-card" ' + detailHref(p.id) + '><span class="wx-img"><img src="' + p.img + '" alt="" width="148" height="148"></span>'
      + '<span class="wx-card-l"><span class="wx-no">No. ' + p.id + '</span><span class="wx-small">' + p.name + '</span>' + tail + '</span></a>';
  }

  /* ---------- 首页 ---------- */
  function home(S) {
    if (S.flags.netError) return failScreen(S);
    if (S.flags.loading) return homeLoading();
    const featured = S.pieces.find((p) => p.featured && p.status === "sale") || S.pieces.find((p) => p.status === "sale");
    const sale = S.pieces.filter((p) => p.status === "sale" && p.id !== featured.id);
    const claimed = S.pieces.filter((p) => p.status === "claimed");
    const waiting = S.pieces.filter((p) => p.status === "pendingClaim");
    const section = (id, label, list) => '<section class="wx-sec" aria-labelledby="h-' + id + '"><h2 class="wx-sec-h"><span class="wx-label" id="h-' + id + '">' + label + '</span><span class="wx-caption wx-num">' + list.length + ' 件</span></h2>'
      + '<div class="wx-grid">' + list.map((p) => card(S, p)).join("") + '</div></section>';
    return '<div class="wx">' + chrome()
      + '<header class="wx-mast"><span class="wx-seal" aria-hidden="true">物相</span><h1 class="wx-wordmark">' + S.brand + '</h1></header>'
      + '<p class="wx-motto wx-caption">' + S.motto + '</p>'
      + '<main class="wx-body" id="wx-main">'
      + '<section class="wx-sec first" aria-labelledby="h-featured"><h2 class="wx-sec-h"><span class="wx-label" id="h-featured">镇馆之作</span></h2>'
      + '<a class="wx-hero" ' + detailHref(featured.id) + '>'
      + '<span class="wx-img"><img src="' + featured.img + '" alt="' + featured.name + '" width="350" height="280"></span>'
      + '<span class="wx-hero-l"><span class="wx-no">No. ' + featured.id + '</span><span class="wx-h2">' + featured.name + '</span>'
      + '<span class="wx-state sale quiet">在售</span><span class="wx-lead">' + featured.highlight + '</span>'
      + '<span class="wx-hero-foot"><span class="wx-price">' + yuan(featured.price) + '</span><span class="wx-more">看详情' + ic("chevron") + '</span></span></span></a></section>'
      + section("sale", "在售精选", sale)
      + (claimed.length ? section("claimed", "已入藏", claimed) : "")
      + (waiting.length ? section("waiting", "线下已售，等待认领", waiting) : "")
      + '</main>' + tabbar("home") + '</div>';
  }

  function homeLoading() {
    const block = (w) => '<div class="wx-skel wx-skel-line ' + w + '"></div>';
    return '<div class="wx">' + chrome()
      + '<header class="wx-mast"><h1 class="wx-vh">物相</h1><span class="wx-skel wx-seal"></span><span class="wx-skel wx-skel-line" style="width:88px;height:24px"></span></header>'
      + '<p class="wx-motto"><span class="wx-vh" role="status">正在加载展厅</span>' + block("w40") + '</p>'
      + '<main class="wx-body" aria-busy="true"><div class="wx-skel wx-skel-img" style="margin:32px 20px 0"></div>'
      + '<div style="margin:16px 20px 0">' + block("w40") + block("w60") + block("w60") + block("w40") + '</div>'
      + '<div class="wx-skel wx-skel-img" style="margin:40px 20px 0;width:148px"></div></main>' + tabbar("home") + '</div>';
  }

  function failScreen(S, o = {}) {
    const tries = (S && S.flags.retries) || 0;
    return '<div class="wx">' + chrome()
      + '<header class="wx-mast"><span class="wx-seal" aria-hidden="true">物相</span><h1 class="wx-wordmark">' + (S ? S.brand : "物相") + '</h1></header>'
      + '<main class="wx-body"><div class="wx-fail">' + ic("alert") + '<h2 class="wx-h2">展厅没能打开</h2>'
      + '<p class="wx-p">网络连接不上。你的展馆和订单不受影响。</p>'
      + (tries >= 3
        ? '<button class="wx-btn wx-btn-primary" type="button" data-act="support">联系客服</button>'
        : '<button class="wx-btn wx-btn-primary" type="button" data-act="retry">' + ic("refresh") + '重试</button><button class="wx-btn wx-btn-text" type="button" data-act="support">联系客服</button>')
      + '<span class="wx-caption">' + (tries >= 3 ? "已重试 3 次。错误编号" : "错误编号") + ' WX-4F2A</span></div></main>'
      + tabbar("home") + '</div>';
  }

  /* ---------- 作品详情 ---------- */
  function detail(S, id, o = {}) {
    const p = pieceOf(S, id);
    const mine = isMine(S, id);
    const view = o.view || "main";
    const src = view === "texture" ? p.texture : view === "daylight" ? p.daylight : p.img;
    const thumbs = [['main', '主图', p.img], ['texture', '纹理特写', p.texture]].concat(p.daylight ? [['daylight', '自然光实拍', p.daylight]] : []);
    const state = p.status === "sale" || p.status === "pendingClaim"
      ? (p.status === "sale" ? '<p class="wx-state sale">在售，仅此一件</p>' : '<p class="wx-state">已售出</p>')
      : '<p class="wx-state claimed">' + ic("seal") + '已被收藏，' + p.claimedAt.slice(0, 4) + ' 年入藏</p>';
    const note = p.status === "sale"
      ? "确认收货后，这件作品会收入你的展馆，档案随之生成。"
      : mine ? "这件作品在你的展馆里。" : "这件作品已被收藏。完整的入藏档案只在主人的展馆里展示。";
    return '<div class="wx on-image">' + chrome({ onImage: true, back: "#home" })
      + '<main class="wx-body"><div class="wx-hero-full" data-full-bleed><img src="' + src + '" alt="' + p.name + '（' + (view === "main" ? "主图" : view === "texture" ? "纹理特写" : "自然光实拍") + '）" width="390" height="340"></div>'
      + '<div class="wx-thumbs" role="group" aria-label="作品图片">' + thumbs.map(([k, label, file]) =>
        '<button class="wx-thumb" type="button" data-act="view" data-view="' + k + '" aria-pressed="' + (view === k) + '" aria-label="' + label + '"><img src="' + file + '" alt=""></button>').join("") + '</div>'
      + '<section class="wx-plate"><p class="wx-no">No. ' + p.id + '</p><h1 class="wx-h1">' + p.name + '</h1>' + state
      + '<p class="wx-lead">' + p.highlight + '</p>'
      + (p.status === "sale" ? '<p class="wx-price wx-price-lg">' + yuan(p.price) + '</p>' : "")
      + '<dl class="wx-spec"><dt>木种</dt><dd>' + p.material + '</dd><dt>工艺</dt><dd>' + p.craft + '</dd><dt>尺寸</dt><dd>' + p.size + '，' + p.weight + '</dd><dt>入档</dt><dd>' + p.archived + '，' + p.series + '</dd></dl></section>'
      + '<section class="wx-story"><h2 class="wx-h2">关于这件</h2><p class="wx-p">' + p.story + '</p></section>'
      + '<div class="wx-note">' + ic("seal") + '<p class="wx-small">' + note + '</p></div></main>'
      + (p.status === "sale" ? '<div class="wx-foot"><button class="wx-iconbtn" type="button" data-act="share" aria-label="分享作品">' + ic("share") + '</button><button class="wx-btn wx-btn-primary wx-btn-block" type="button" data-act="buy" data-id="' + p.id + '">购买此件</button></div>' : '')
      + '<div class="wx-homebar" aria-hidden="true"></div></div>';
  }

  /* ---------- 确认订单 ---------- */
  function checkout(S, id, o = {}) {
    const p = pieceOf(S, id);
    const a = S.address;
    const form = o.form || { name: a.name, phone: a.phone, region: a.region, detail: a.detail };
    const field = (key, label, help, extra) => {
      const err = o.errors && o.errors[key];
      return '<div class="wx-field"><label for="addr-' + key + '">' + label + '</label>'
        + '<input class="wx-input" id="addr-' + key + '" name="' + key + '" type="text" autocomplete="' + (extra || "off") + '" value="' + esc(form[key]) + '"'
        + (err ? ' aria-invalid="true" aria-describedby="addr-' + key + '-err"' : help ? ' aria-describedby="addr-' + key + '-help"' : "") + '>'
        + (help ? '<span class="wx-help wx-caption" id="addr-' + key + '-help">' + help + '</span>' : "")
        + (err ? '<span class="wx-error" id="addr-' + key + '-err" role="alert">' + ic("alert") + err + '</span>' : "") + '</div>';
    };
    return '<div class="wx has-foot' + (o.payOpen ? " sheet-open" : "") + '">' + chrome({ back: "#detail/" + id, title: "确认订单" })
      + '<main class="wx-body"><a class="wx-row is-total" ' + detailHref(p.id) + '><span class="wx-img"><img src="' + p.img + '" alt="" width="72" height="72"></span>'
      + '<span class="wx-row-l"><span class="wx-no">No. ' + p.id + '</span><span class="wx-small">' + p.name + '</span><span class="wx-caption">仅此一件</span></span><span class="wx-price wx-num">' + yuan(p.price) + '</span></a>'
      + '<section class="wx-form-section" aria-labelledby="h-addr"><h2 class="wx-label" id="h-addr">收货地址</h2>'
      + '<div class="wx-plate wx-addr"><p class="wx-small">' + esc(a.name) + '　' + esc(a.phone) + '</p><p class="wx-p">' + esc(a.region) + ' ' + esc(a.detail) + '</p>'
      + '<button class="wx-btn-text" type="button" data-act="edit-address" aria-expanded="' + !!o.editing + '">' + (o.editing ? "收起" : "修改") + '</button></div>'
      + (o.editing ? '<form class="wx-addr-form" novalidate>' + field("name", "收件人", "", "name") + field("phone", "手机号", "", "tel") + field("region", "所在地区", "省、市、区", "address-level1") + field("detail", "详细地址", "街道、门牌号", "street-address")
        + '<div class="wx-addr-actions"><button class="wx-btn wx-btn-primary" type="button" data-act="save-address">保存</button><button class="wx-btn-text" type="button" data-act="cancel-address">取消</button></div></form>' : "")
      + '</section>'
      + '<dl class="wx-spec wx-checkout-spec"><dt>配送</dt><dd>顺丰速运，运费 0 元</dd><dt>退货</dt><dd>签收后 7 天内可退，作品需保持完好</dd></dl>'
      + '</main>'
      + '<div class="wx-foot"><p class="wx-foot-sum"><span class="wx-price wx-price-lg">' + yuan(p.price) + '</span><span class="wx-caption">共 1 件，含运费</span></p>'
      + '<button class="wx-btn wx-btn-primary wx-btn-block" type="button" data-act="place-order" data-id="' + p.id + '">提交订单</button></div>'
      // 支付弹层盖住整屏，放在正文和底栏之外
      + (o.payOpen ? paySheet(p, !!o.paying) : "") + '<div class="wx-homebar" aria-hidden="true"></div></div>';
  }

  function paySheet(p, paying) {
    return '<div class="wx-sheet-layer" role="dialog" aria-modal="true" aria-labelledby="pay-title"><div class="wx-sheet-backdrop" data-act="close-sheet"></div>'
      + '<div class="wx-sheet"><div class="wx-grabber" aria-hidden="true"></div><div class="wx-sheet-head"><h2 class="wx-h2" id="pay-title">选择支付方式</h2></div>'
      + '<p class="wx-pay-row">' + ic("check") + '微信支付</p>'
      + '<button class="wx-btn wx-btn-primary wx-btn-block" type="button" data-act="pay" data-id="' + p.id + '"' + (paying ? ' aria-busy="true" disabled' : "") + '>'
      + (paying ? '<span class="wx-spinner" aria-hidden="true"></span>支付中' : "确认支付 " + yuan(p.price)) + '</button>'
      + '<p class="wx-caption wx-center">演示原型，不会发起真实支付</p></div></div>';
  }

  /* ---------- 订单 ---------- */
  const ORDER_HEAD = {
    unpaid: ["等待付款", "超时未付款，订单会自动关闭，作品回到展厅。"],
    toShip: ["等待发货", "付款后 48 小时内发出。发货后这里会显示物流。"],
    shipped: ["已发货", "签收后请确认收货，作品会随之入藏。"],
    done: ["已入藏", "已确认收货，作品在你的展馆里。"],
    cancelled: ["订单已关闭", "超时未付款，作品已回到展厅。"],
  };
  function order(S, orderId) {
    const o = S.orders.find((x) => x.id === orderId);
    const p = pieceOf(S, o.piece);
    const a = o.address || S.address;
    const head = ORDER_HEAD[o.state];
    const logistics = o.state === "shipped"
      ? '<section class="wx-logi" aria-labelledby="h-logi"><h2 class="wx-label" id="h-logi">物流</h2><p class="wx-small">' + S.logistics.carrier + '　' + S.logistics.no + '</p><p class="wx-p">' + S.logistics.latest + '</p></section>' : "";
    const foot = o.state === "unpaid"
      ? '<button class="wx-btn wx-btn-quiet" type="button" data-act="cancel-order" data-id="' + o.id + '">取消订单</button><a class="wx-btn wx-btn-primary wx-btn-block" ' + detailHref(p.id) + '>去购买</a>'
      : o.state === "shipped"
        ? '<button class="wx-btn wx-btn-quiet" type="button" data-act="logistics">查看物流</button><button class="wx-btn wx-btn-primary wx-btn-block" type="button" data-act="confirm" data-id="' + o.id + '">确认收货</button>'
      : o.state === "done"
        ? '<a class="wx-btn wx-btn-primary wx-btn-block" href="#pavilion" data-go="pavilion">去我的展馆</a>'
      : '<button class="wx-btn wx-btn-quiet wx-btn-block" type="button" data-act="support">联系客服</button>';
    return '<div class="wx has-foot">' + chrome({ back: "#orders", title: "订单详情", titleHeading: false })
      + '<main class="wx-body"><header class="wx-order-head"><h1 class="wx-h1">' + head[0] + '</h1><p class="wx-p">' + head[1] + '</p></header>' + logistics
      + '<a class="wx-row is-total" ' + detailHref(p.id) + '><span class="wx-img"><img src="' + p.img + '" alt="" width="72" height="72"></span>'
      + '<span class="wx-row-l"><span class="wx-no">No. ' + p.id + '</span><span class="wx-small">' + p.name + '</span></span><span class="wx-price wx-num">' + yuan(o.amount) + '</span></a>'
      + '<dl class="wx-spec wx-order-spec"><dt>订单号</dt><dd class="wx-num">' + o.id + '</dd><dt>下单</dt><dd class="wx-num">2026.11.28 ' + o.placed + '</dd><dt>支付</dt><dd>' + (o.state === "unpaid" || o.state === "cancelled" ? "未支付" : "微信支付") + '</dd>'
      + '<dt>收货</dt><dd>' + esc(a.name) + '，' + esc(a.phone) + '<br>' + esc(a.region) + ' ' + esc(a.detail) + '</dd></dl>'
      + (o.state === "toShip" || o.state === "shipped" ? '<div class="wx-note">' + ic("seal") + '<p class="wx-small">确认收货后，作品自动入藏，不需要再输入认领码。</p></div>' : "")
      + '</main><div class="wx-foot">' + foot + '</div><div class="wx-homebar" aria-hidden="true"></div></div>';
  }

  function orders(S) {
    const label = { unpaid: "等待付款", toShip: "等待发货", shipped: "待收货", done: "已入藏", cancelled: "已关闭" };
    const actions = (o) => o.state === "unpaid"
      ? '<button class="wx-btn-text" type="button" data-act="cancel-order" data-id="' + o.id + '">取消订单</button><a class="wx-btn wx-btn-quiet wx-btn-compact" ' + detailHref(o.piece) + '>继续购买</a>'
      : o.state === "shipped" ? '<a class="wx-btn wx-btn-quiet wx-btn-compact" href="#order/' + o.id + '" data-go="order" data-id="' + o.id + '">确认收货</a>'
      : o.state === "done" ? '<a class="wx-btn-text" ' + detailHref(o.piece) + '>查看档案</a>'
      : '<a class="wx-btn-text" href="#order/' + o.id + '" data-go="order" data-id="' + o.id + '">订单详情</a>';
    return '<div class="wx">' + chrome({ back: "#profile", title: "我的订单", titleHeading: !!S.orders.length })
      + '<main class="wx-body">' + (S.orders.length ? '<ul class="wx-order-list">' + S.orders.map((o) => {
        const p = pieceOf(S, o.piece);
        return '<li><a class="wx-row" href="#order/' + o.id + '" data-go="order" data-id="' + o.id + '"><span class="wx-img"><img src="' + p.img + '" alt="" width="72" height="72"></span>'
          + '<span class="wx-row-l"><span class="wx-caption">' + label[o.state] + '</span><span class="wx-small">' + p.name + '</span></span><span class="wx-price wx-num">' + yuan(o.amount) + '</span></a>'
          + '<div class="wx-row-actions">' + actions(o) + '</div></li>';
      }).join("") + '</ul>' : '<div class="wx-empty">' + ic("gallery") + '<h1 class="wx-h2">还没有订单</h1><p class="wx-p">展厅里的作品都是独一件，看中了就可以直接下单。</p><a class="wx-btn wx-btn-primary" href="#home" data-go="home">去展厅看看</a></div>')
      + '</main><div class="wx-homebar" aria-hidden="true"></div></div>';
  }

  /* ---------- 入藏 ---------- */
  function claimed(S, id, o = {}) {
    const p = pieceOf(S, id);
    return '<div class="wx">' + chrome()
      + '<main class="wx-body"><div class="wx-claimed"><div class="wx-img"><img src="' + p.img + '" alt="' + p.name + '" width="326" height="326"></div>'
      + '<div class="wx-stamp" aria-hidden="true">' + S.brand + '</div><h1 class="wx-h1">No. ' + p.id + ' 已入藏</h1><p class="wx-p">' + p.name + '</p>'
      + '<p class="wx-caption wx-num">' + p.claimedAt + (o.via === "claim" ? "，认领自档案卡" : "，购自物相展厅") + '</p>'
      + '<div class="wx-claimed-actions"><a class="wx-btn wx-btn-primary wx-btn-block" href="#pavilion" data-go="pavilion">去我的展馆</a><a class="wx-btn-text" ' + detailHref(p.id) + '>查看档案</a></div></div></main>'
      + '<div class="wx-homebar" aria-hidden="true"></div></div>';
  }

  /* ---------- 我的展馆 ---------- */
  function pavilion(S) {
    const owned = S.pieces.filter((p) => p.status === "claimed" && isMine(S, p.id));
    if (S.flags.emptyPavilion || !owned.length) {
      return '<div class="wx">' + chrome()
        + '<main class="wx-body"><div class="wx-empty">' + ic("seal") + '<h1 class="wx-h2">你的展馆还空着</h1>'
        + '<p class="wx-p">在展厅买入的作品，确认收货后会自动入藏。线下买的，用档案卡上的编号认领。</p>'
        + '<button class="wx-btn wx-btn-primary" type="button" data-go="claim">认领藏品</button><a class="wx-btn-text" href="#home" data-go="home">去展厅看看</a></div></main>'
        + tabbar("pavilion") + '</div>';
    }
    return '<div class="wx">' + chrome({ title: "我的展馆" })
      + '<main class="wx-body"><p class="wx-pavilion-sum wx-caption">已入藏 ' + owned.length + ' 件，每件都有一份档案。</p>'
      + '<div class="wx-grid">' + owned.map((p) => '<a class="wx-card" ' + detailHref(p.id) + '><span class="wx-img"><img src="' + p.img + '" alt="" width="167" height="167"></span>'
        + '<span class="wx-card-l"><span class="wx-no">No. ' + p.id + '</span><span class="wx-small">' + p.name + '</span><span class="wx-caption">' + p.claimedAt + ' 入藏</span></span></a>').join("") + '</div>'
      + '<div class="wx-pavilion-more"><button class="wx-btn wx-btn-quiet wx-btn-block" type="button" data-go="claim">' + ic("scan") + '认领藏品</button></div></main>'
      + tabbar("pavilion") + '</div>';
  }

  /* ---------- 我的 ---------- */
  function profile(S) {
    const owned = S.pieces.filter((p) => p.status === "claimed" && isMine(S, p.id)).length;
    const active = S.orders.filter((o) => o.state !== "done" && o.state !== "cancelled").length;
    return '<div class="wx">' + chrome({ title: "我的" })
      + '<main class="wx-body"><div class="wx-stats"><p class="wx-stat"><b>' + owned + '</b><span class="wx-caption">件已入藏</span></p><p class="wx-stat"><b>' + active + '</b><span class="wx-caption">单进行中</span></p></div>'
      + '<nav class="wx-menu" aria-label="我的"><a class="wx-menu-row" href="#orders" data-go="orders">我的订单' + ic("chevron") + '</a>'
      + '<button class="wx-menu-row" type="button" data-go="claim">认领藏品' + ic("chevron") + '</button>'
      + '<button class="wx-menu-row" type="button" data-act="support">联系客服' + ic("chevron") + '</button>'
      + '<button class="wx-menu-row" type="button" data-act="about">关于物相' + ic("chevron") + '</button></nav></main>'
      + tabbar("profile") + '</div>';
  }

  /* ---------- 认领 ---------- */
  function claim(S, o = {}) {
    const f = o.form || { no: "", code: "" };
    const err = (key) => o.errors && o.errors[key] ? '<span class="wx-error" id="claim-' + key + '-err" role="alert">' + ic("alert") + o.errors[key] + '</span>' : "";
    const busy = !!o.busy;
    return '<div class="wx has-foot">' + chrome({ back: "#pavilion", title: "认领藏品" })
      + '<main class="wx-body"><p class="wx-claim-intro wx-p">线下买的作品，用随货档案卡上的两个号码，把它收进你的展馆。</p>'
      + '<form novalidate>' + (o.formError ? '<div class="wx-error wx-error-top" role="alert">' + ic("alert") + o.formError + '</div>' : "")
      + '<div class="wx-field"><label for="claim-no">档案编号</label><input class="wx-input wx-num" id="claim-no" name="no" type="text" inputmode="numeric" autocomplete="off" maxlength="4" value="' + esc(f.no) + '" aria-describedby="claim-no-help"' + (o.errors && o.errors.no ? ' aria-invalid="true"' : "") + '>'
      + '<span class="wx-help wx-caption" id="claim-no-help">卡片正面的 4 位数字</span>' + err("no") + '</div>'
      + '<div class="wx-field"><label for="claim-code">认领码</label><input class="wx-input wx-num" id="claim-code" name="code" type="text" inputmode="numeric" autocomplete="off" maxlength="4" value="' + esc(f.code) + '" aria-describedby="claim-code-help"' + (o.errors && o.errors.code ? ' aria-invalid="true"' : "") + '>'
      + '<span class="wx-help wx-caption" id="claim-code-help">卡片背面的 4 位数字</span>' + err("code") + '</div></form>'
      + '<div class="wx-claim-scan"><button class="wx-btn wx-btn-text" type="button" data-act="scan">' + ic("scan") + '扫码认领</button></div></main>'
      + '<div class="wx-foot"><button class="wx-btn wx-btn-primary wx-btn-block" type="button" data-act="claim-submit"' + (busy ? ' aria-busy="true" disabled' : "") + '>' + (busy ? '<span class="wx-spinner" aria-hidden="true"></span>认领中' : "认领") + '</button></div>'
      + '<div class="wx-homebar" aria-hidden="true"></div></div>';
  }

  /* ---------- 商家工作台 ---------- */
  const WORK_STATE = { sale: "在售", pendingClaim: "线下已售，待认领", claimed: "已入藏" };
  function workPieces(S, o = {}) {
    const f = o.filter || "all";
    const all = S.pieces;
    const count = (k) => k === "all" ? all.length : all.filter((p) => p.status === k).length;
    const list = f === "all" ? all : all.filter((p) => p.status === f);
    const tab = (k, label) => '<button type="button" role="tab" aria-selected="' + (f === k) + '" data-act="work-filter" data-filter="' + k + '">' + label + ' ' + count(k) + '</button>';
    return '<div class="wx">' + chrome({ back: "#work-orders", title: "作品" })
      + '<main class="wx-body"><div class="wx-filter" role="tablist" aria-label="按状态筛选">' + tab("all", "全部") + tab("sale", "在售") + tab("pendingClaim", "待认领") + tab("claimed", "已入藏") + '</div>'
      + '<ul>' + list.map((p) => '<li><div class="wx-row"><span class="wx-img"><img src="' + p.img + '" alt="" width="72" height="72"></span>'
        + '<span class="wx-row-l"><span class="wx-no">No. ' + p.id + '</span><span class="wx-small">' + p.name + '</span></span>'
        + '<span class="wx-row-a"><span class="wx-caption">' + WORK_STATE[p.status] + '</span><span class="wx-small wx-num">' + (p.price ? yuan(p.price) : "线下售出") + '</span></span></div></li>').join("") + '</ul></main>'
      + '<div class="wx-foot"><button class="wx-btn wx-btn-primary wx-btn-block" type="button" data-go="work-new">' + ic("plus") + '新建档案</button></div><div class="wx-homebar" aria-hidden="true"></div></div>';
  }

  function workOrders(S, o = {}) {
    const f = o.filter || "toShip";
    const list = S.orders.filter((x) => x.state === f);
    const tab = (k, label) => '<button type="button" role="tab" aria-selected="' + (f === k) + '" data-act="work-order-filter" data-filter="' + k + '">' + label + ' ' + S.orders.filter((x) => x.state === k).length + '</button>';
    return '<div class="wx">' + chrome({ title: "订单" })
      + '<main class="wx-body"><div class="wx-filter" role="tablist" aria-label="按状态筛选">' + tab("toShip", "待发货") + tab("shipped", "待收货") + tab("done", "已完成") + '</div>'
      + (list.length ? '<ul>' + list.map((x) => { const p = pieceOf(S, x.piece); return '<li><div class="wx-row"><span class="wx-img"><img src="' + p.img + '" alt="" width="72" height="72"></span>'
        + '<span class="wx-row-l"><span class="wx-caption wx-num">' + x.id.slice(-6) + '</span><span class="wx-small">' + p.name + '</span></span>'
        + '<span class="wx-row-a"><span class="wx-small wx-num">' + yuan(x.amount) + '</span><button class="wx-btn wx-btn-quiet wx-btn-compact" type="button" data-act="work-ship" data-id="' + x.id + '">' + (f === "toShip" ? "发货" : f === "shipped" ? "填单号" : "查看") + '</button></span></div></li>'; }).join("") + '</ul>'
        : '<div class="wx-empty">' + ic("truck") + '<h1 class="wx-h2">这里暂时没有订单</h1><p class="wx-p">有新的订单会出现在这里。</p></div>')
      + '<nav class="wx-menu" aria-label="工作台"><button class="wx-menu-row" type="button" data-go="work-pieces">作品管理' + ic("chevron") + '</button></nav></main>'
      + '<div class="wx-homebar" aria-hidden="true"></div></div>';
  }

  function workNew(S, o = {}) {
    const f = o.form || { name: "", material: "", craft: "", size: "", price: "" };
    const input = (key, label, help) => '<div class="wx-field"><label for="new-' + key + '">' + label + '</label><input class="wx-input" id="new-' + key + '" name="' + key + '" type="text" value="' + esc(f[key]) + '">'
      + (help ? '<span class="wx-help wx-caption">' + help + '</span>' : "") + '</div>';
    return '<div class="wx has-foot">' + chrome({ back: "#work-pieces", title: "新建档案" })
      + '<main class="wx-body"><section class="wx-form-section"><h2 class="wx-label">照片</h2><div class="wx-upload">'
      + '<span class="wx-img"><img src="' + S.pieces[4].img + '" alt="" width="108" height="108"></span><span class="wx-img"><img src="' + S.pieces[4].texture + '" alt="" width="108" height="108"></span>'
      + '<button class="wx-upload-slot" type="button" data-act="add-photo">' + ic("plus") + '添加</button></div><p class="wx-help wx-caption">黑底，单顶光，45° 俯拍。至少一张主图、一张纹理特写。</p></section>'
      + '<form class="wx-form-section" novalidate>' + input("name", "名称", "如：叶形杯垫 · 双色") + input("material", "木种") + input("craft", "工艺") + input("size", "尺寸", "长 × 宽 × 厚，单位 cm") + input("price", "价格", "留空表示仅展览，不出售")
      + '<div class="wx-field-row"><label id="sell-label">上架出售</label><button class="wx-switch" type="button" role="switch" aria-checked="true" aria-labelledby="sell-label"></button></div></form></main>'
      + '<div class="wx-foot"><button class="wx-btn wx-btn-primary wx-btn-block" type="button" data-act="work-save">保存并上架</button></div><div class="wx-homebar" aria-hidden="true"></div></div>';
  }

  function toast(msg) {
    return '<div class="wx-toast" role="status">' + esc(msg) + '</div>';
  }

  /* 正文外面加一层 overflow:hidden 的容器：滚出视野的文字算被裁掉，不会压到底栏上 */
  const withClip = (fn) => (...a) => fn(...a).replace(/<main class="wx-body"/g, '<div class="wx-clip"><main class="wx-body"').replace(/<\/main>/g, "</main></div>");

  return {
    esc, ic, yuan, pieceOf, isMine, detailHref,
    screens: Object.fromEntries(Object.entries({ home, detail, checkout, order, orders, claimed, pavilion, profile, claim, failScreen, workPieces, workOrders, workNew }).map(([k, fn]) => [k, withClip(fn)])),
    toast,
  };
})();
