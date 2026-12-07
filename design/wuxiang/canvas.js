/* 物相 无限画布的内容：第一排项目，第二排设计规范，第三排起按流程排开全部页面。
   这个函数被放进技能模板的脚本里，addSection、addPage、below、rightOf 等都是模板提供的。 */
function initDemo() {
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const T = WX.screens;
  const ic = WX.ic;
  const dark = (h) => h.replace('<div class="wx', '<div class="wx" data-variant="暗厅" data-theme="dark"');

  /* 各个时刻的演示数据 */
  const S0 = clone(WX_DATA);
  S0.pavilion = ["0001", "0006"];
  S0.flags = { loading: false, netError: false, emptyPavilion: false, retries: 0 };
  S0.orders.forEach((o) => { o.amount = WX.pieceOf(S0, o.piece).price; });
  const S1 = clone(S0);
  const O1 = { id: "WX20261128010", piece: "0007", state: "toShip", placed: "14:08", amount: 168, address: clone(S0.address) };
  S1.orders.unshift(O1);
  WX.pieceOf(S1, "0007").status = "sold";
  const S2 = clone(S1); S2.orders[0].state = "shipped";
  const S3 = clone(S2); S3.orders[0].state = "done";
  Object.assign(WX.pieceOf(S3, "0007"), { status: "claimed", claimedAt: "2026.11.28" }); S3.pavilion.push("0007");
  const S4 = clone(S0);
  Object.assign(WX.pieceOf(S4, "0003"), { status: "claimed", claimedAt: "2026.11.28" }); S4.pavilion.push("0003");
  const SLoad = clone(S0); SLoad.flags.loading = true;
  const SRetry = clone(S0); SRetry.flags.netError = true; SRetry.flags.retries = 3;
  const SEmpty = clone(S0); SEmpty.flags.emptyPavilion = true;
  const SNoOrder = clone(S1); SNoOrder.orders = [];

  /* 页面之间的流向线 */
  const W = 390, GAP = 88, X0 = 100;
  function link(from, to, label) {
    const el = document.createElement("div");
    el.className = "canvas-flow";
    world.appendChild(el);
    const draw = () => {
      const x1 = parseFloat(from.style.left) + W, x2 = parseFloat(to.style.left);
      const y1 = parseFloat(from.style.top) + 300, y2 = parseFloat(to.style.top) + 300;
      const left = Math.min(x1, x2), top = Math.min(y1, y2) - 24;
      const w = Math.abs(x2 - x1), h = Math.abs(y2 - y1) + 48;
      el.style.left = left + "px"; el.style.top = top + "px"; el.style.width = w + "px"; el.style.height = h + "px";
      el.innerHTML = '<svg viewBox="' + left + " " + top + " " + w + " " + h + '" aria-hidden="true"><line class="flow-line" x1="' + x1 + '" y1="' + y1 + '" x2="' + (x2 - 8) + '" y2="' + y2 + '"/><path class="flow-arrow" d="M' + (x2 - 13) + " " + (y1 - 5) + "L" + x2 + " " + y1 + "L" + (x2 - 13) + " " + (y1 + 5) + 'Z"/></svg>'
        + '<span class="flow-label" style="top:' + (y1 - top - 32) + 'px">' + label + "</span>";
    };
    draw();
    [from, to].forEach((p) => p.addEventListener("pointerup", draw));
    return el;
  }
  function rowOf(y, defs, links) {
    const els = defs.map(([label, html], i) => addPage(X0 + i * (W + GAP), y, W, 844, label, html));
    (links || []).forEach(([i, text]) => link(els[i], els[i + 1], text));
    return els;
  }
  const node = (text, quiet) => '<span class="flow-node' + (quiet ? " quiet" : "") + '">' + text + '</span>';
  const arrow = '<i class="flow-arrow" aria-hidden="true"></i>';

  /* ── 第一排：项目 ───────────────────────── */
  addSection(40, UI_STRINGS.sections.context);
  const title = addTitle(100, 84, "物相 数字展馆", { fontSize: 56 });
  const desc = addText(100, below(title, 16), "一个展馆主题的微信小程序店铺。每件手作木器有唯一编号和一份档案：在展厅里明码标价，看中直接下单；确认收货后自动入藏，进入买家的私人展馆。", { fontSize: 15, maxWidth: 560 });
  const tags = [];
  ["微信小程序", "一物一档", "浅色美术馆", "自建交易"].forEach((t, i) => {
    tags.push(addTag(i ? rightOf(tags[i - 1], 8) : 100, below(desc, 20), t));
  });
  const list = (items) => "<ul><li>" + items.join("</li><li>") + "</li></ul>";
  const cardsY = below(tags[0], 32);
  const c1 = addContextCard(100, cardsY, 340, null, "给谁用", list(["买独一件手作木器的买家", "在线下买过、想把作品收进展馆的藏家", "自己团队：商家在工作台建档和发货"]));
  const c2 = addContextCard(rightOf(c1, 24), cardsY, 340, null, "解决什么", list(["好品相的作品不用私信谈价，看中即买", "每件作品都有档案，买完有来处", "入藏和展馆，让百元的东西像藏品"]));
  const c3 = addContextCard(rightOf(c2, 24), cardsY, 400, null, "第一版的三条规则", list(["展厅对所有人开放，新用户不会看到空页", "确认收货后自动入藏；线下买的用档案卡认领", "一件一物：付款后才锁定，未付款十几分钟放回展厅"]));
  const flowY = maxY([c1, c2, c3], 32);
  const flow = addDiagram(100, flowY, 1120, 188,
    '<div class="flow">'
    + '<div class="flow-row"><span class="flow-cap">购买</span>' + node("展厅") + arrow + node("作品详情") + arrow + node("确认订单") + arrow + node("微信支付", 1) + arrow + node("待发货", 1) + arrow + node("待收货", 1) + arrow + node("确认收货") + arrow + node("入藏") + "</div>"
    + '<div class="flow-row"><span class="flow-cap">认领</span>' + node("档案卡") + arrow + node("输入编号和认领码") + arrow + node("入藏") + "</div>"
    + '<div class="flow-row"><span class="flow-cap">商家</span>' + node("新建档案") + arrow + node("上架") + arrow + node("买家下单", 1) + arrow + node("发货") + arrow + node("自动入藏", 1) + "</div>"
    + "</div>");
  const n1 = addNote(rightOf(flow, 32), flowY, "范围", "第一版不做售后流程、转赠、收藏证书。售后留一个客服入口，退款在微信支付商户平台处理。");
  const n2 = addNote(rightOf(n1, 20), flowY, "演示数据", "编号、价格、订单都是示意。产品图是占位图，正式使用时换成实拍图。");
  const n3 = addNote(rightOf(n2, 20), flowY, "怎么看", "拖动平移，Ctrl 加滚动缩放。每一页都能单独拖动，页面之间的箭头是跳转关系。");
  rowOneWidth = maxX([flow, n3], 100) - 48;

  /* ── 第二排：设计规范 ───────────────────── */
  const r2 = maxY([flow, n1, n2, n3], 80);
  addSection(r2, UI_STRINGS.sections.designSystem);
  const tone = addText(100, r2 + 56, "米白展墙，深色展柜里的产品图，宋体展签，一个取自木头芯材的红棕强调色。安静，留白，让作品自己说话。", { fontSize: 14, maxWidth: 1200 });
  const dsY = below(tone, 20);
  const swatch = (hex, name, token) => '<div class="swatch"><i style="background:' + hex + '"></i><b>' + name + "</b><span>" + token + " " + hex + "</span></div>";
  const cColor = addDesignSystemCard(100, dsY, 520, null, "color", { title: "色板", html:
    '<div class="ds-caption">浅色美术馆</div><div class="swatches">'
    + swatch("#F4F1EA", "展墙", "--wall") + swatch("#FBF9F4", "展签", "--paper") + swatch("#1E1A16", "墨", "--ink") + swatch("#4F4840", "次级", "--ink-2")
    + swatch("#6B6357", "辅助", "--muted") + swatch("#DAD3C6", "分隔线", "--line") + swatch("#857C6E", "描边", "--line-strong") + swatch("#8A2E20", "强调", "--accent")
    + swatch("#0D0B09", "展柜", "--vitrine") + swatch("#F1C9B8", "柜上字", "--on-vitrine") + swatch("#B3261E", "错误", "--danger") + "</div>"
    + '<div class="ds-caption">暗厅</div><div class="swatches">'
    + swatch("#100D0A", "展墙", "--wall") + swatch("#171310", "展签", "--paper") + swatch("#E8DFD0", "墨", "--ink") + swatch("#E6A794", "强调", "--accent") + "</div>" });
  const typeRow = (meta, sample, sans) => '<div class="type-row"><span class="type-meta">' + meta + '</span><span class="type-sample' + (sans ? " sans" : "") + '" style="font-size:' + meta.split(" · ")[0].replace(/[^\d]/g, "") + 'px">' + sample + "</span></div>";
  const cType = addDesignSystemCard(rightOf(cColor, 24), dsY, 520, null, "typography", { title: "字体", html:
    typeRow("24 · 宋体 · 标题", "叶形杯垫 · 双色") + typeRow("20 · 宋体 · 小标题", "确认收货后，作品会入藏")
    + typeRow("16 · 宋体 · 引文", "双色是木头自己长出来的") + typeRow("16 · 黑体 · 正文", "确认收货后，这件作品会收入你的展馆。", 1)
    + typeRow("14 · 黑体 · 说明", "网络连接不上。你的展馆和订单不受影响。", 1) + typeRow("12 · 黑体 · 辅助", "No. 0007　2026.10.12 入档", 1)
    + '<p class="ds-caption" style="margin-top:16px">宋体只用于作品名、价格和引文，操作和说明用黑体。共 6 级字号：12、14、16、20、24、30。</p>' });
  const cSpace = addDesignSystemCard(rightOf(cType, 24), dsY, 300, null, "custom", { title: "间距与形状", html:
    '<div class="ds-caption">只用 4 的倍数</div><div class="space-row">' + [4, 8, 12, 16, 20, 24, 32, 48].map((n) => '<span><i style="height:' + n + 'px"></i>' + n + "</span>").join("") + "</div>"
    + '<p class="ds-caption">页面左右边距 20。图片和卡片直角，按钮和输入框 2px，图标按钮圆形。</p>' });
  const cComp = addDesignSystemCard(rightOf(cSpace, 24), dsY, 420, null, "components", { title: "组件与状态", html:
    '<div class="comp-grid"><div class="wx embed"><button class="wx-btn wx-btn-primary" type="button" tabindex="-1">购买此件</button><button class="wx-btn wx-btn-quiet" type="button" tabindex="-1">认领藏品</button><button class="wx-btn wx-btn-text" type="button" tabindex="-1">修改</button></div>'
    + '<div class="wx embed"><p class="wx-state sale">在售，仅此一件</p><p class="wx-state claimed">' + ic("seal") + "已被收藏，2026 年入藏</p><p class=\"wx-state\">等待付款，14:32 后关闭</p></div>"
    + '<div class="wx embed"><label class="wx-small" style="font-weight:500">认领码</label><input class="wx-input" style="margin-top:8px" value="1234" aria-invalid="true" tabindex="-1"><span class="wx-error">' + ic("alert") + "认领码不对，请核对卡片背面</span></div>"
    + '<div class="wx embed"><div class="wx-skel wx-skel-line" style="margin-top:0"></div><div class="wx-skel wx-skel-line w60"></div><button class="wx-btn wx-btn-primary is-busy" type="button" tabindex="-1"><span class="wx-spinner"></span>支付中</button></div></div>'
    + '<p class="ds-caption">触控区不小于 44px。加载用骨架，错误写清原因和下一步，按下有 100ms 的反馈。</p>' });

  /* ── 第三排起：页面 ─────────────────────── */
  const r3 = maxY([cColor, cType, cSpace, cComp], 80);
  addSection(r3, "03 页面 · 购买流程");
  rowOf(r3 + 56, [
    ["展厅首页", T.home(S0)],
    ["作品详情（在售）", T.detail(S0, "0007")],
    ["确认订单", T.checkout(S0, "0007")],
    ["确认订单（修改地址，填错时）", T.checkout(S0, "0007", { editing: true, form: { name: "林晚舟", phone: "138 000", region: "浙江省 杭州市 西湖区", detail: "满觉陇路 12 号" }, errors: { phone: "请填写 11 位手机号" } })],
    ["确认订单（支付）", T.checkout(S0, "0007", { payOpen: true })],
    ["订单（等待发货）", T.order(S1, O1.id)],
    ["订单（待收货）", T.order(S2, O1.id)],
    ["入藏成功", T.claimed(S3, "0007", { via: "order" })],
  ], [[0, "点作品"], [1, "购买此件"], [2, "点修改"], [3, "保存"], [4, "支付成功"], [5, "商家发货"], [6, "确认收货"]]);

  const rB = r3 + 56 + 844 + 120;
  addSection(rB, "03 页面 · 我的");
  rowOf(rB + 56, [
    ["我的展馆", T.pavilion(S3)],
    ["我的", T.profile(S1)],
    ["我的订单", T.orders(S1)],
    ["订单（等待付款）", T.order(S1, S1.orders.find((o) => o.state === "unpaid").id)],
    ["订单（已关闭）", T.order(S1, S1.orders.find((o) => o.state === "cancelled").id)],
  ], [[1, "我的订单"], [2, "点一个订单"]]);

  const rC = rB + 56 + 844 + 120;
  addSection(rC, "03 页面 · 认领");
  rowOf(rC + 56, [
    ["认领藏品", T.claim(S0)],
    ["认领（认领码填错）", T.claim(S0, { form: { no: "0003", code: "1234" }, errors: { code: "认领码不对，请核对卡片背面的 4 位数字。" } })],
    ["入藏成功（认领）", T.claimed(S4, "0003", { via: "claim" })],
    ["我的展馆（认领后）", T.pavilion(S4)],
  ], [[0, "输错认领码"], [1, "输对后认领"], [2, "去我的展馆"]]);

  const rD = rC + 56 + 844 + 120;
  addSection(rD, "03 页面 · 状态");
  rowOf(rD + 56, [
    ["展厅（加载中）", T.home(SLoad)],
    ["展厅（加载失败）", T.failScreen(S0)],
    ["展厅（重试三次后）", T.failScreen(SRetry)],
    ["我的展馆（第一次进来）", T.pavilion(SEmpty)],
    ["我的订单（空）", T.orders(SNoOrder)],
  ], [[1, "点重试"]]);

  const rE = rD + 56 + 844 + 120;
  addSection(rE, "03 页面 · 暗厅");
  rowOf(rE + 56, [
    ["展厅首页", dark(T.home(S0))],
    ["作品详情", dark(T.detail(S0, "0007"))],
    ["我的展馆", dark(T.pavilion(S3))],
  ]);

  const rF = rE + 56 + 844 + 120;
  addSection(rF, "03 页面 · 商家工作台");
  rowOf(rF + 56, [
    ["订单管理", T.workOrders(S1)],
    ["作品管理", T.workPieces(S0)],
    ["新建档案", T.workNew(S0)],
  ], [[0, "作品管理"], [1, "新建档案"]]);

  /* 画布里的页面只用来查看，不参与键盘焦点 */
  world.querySelectorAll(".design-page a, .design-page button, .design-page input").forEach((el) => { el.tabIndex = -1; });
}
