/* 物相 可交互原型：演示数据上的页面切换和动作，不发起任何真实请求。
   所有文字都是中文；页面内容由 screens.js 生成。 */
(function () {
  const app = document.getElementById("app");
  const live = document.getElementById("live");
  const sel = document.getElementById("jump");
  const timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const clearTimers = () => { timers.forEach(clearTimeout); timers.length = 0; };

  function fresh() {
    const S = JSON.parse(JSON.stringify(WX_DATA));
    S.orders.forEach((o) => { o.amount = WX.pieceOf(S, o.piece).price; });
    S.pavilion = ["0001", "0006"];
    S.flags = { loading: false, netError: false, emptyPavilion: false, retries: 0 };
    return S;
  }
  let S = fresh();
  let R = { name: "home" };
  const history = [];

  const INDEX = [
    ["展厅与购买", [["home", "展厅首页"], ["detail:0007", "作品详情（在售）"], ["detail:0001", "作品详情（已入藏）"], ["checkout:0007", "确认订单"],
      ["orders", "我的订单"], ["pavilion", "我的展馆"], ["profile", "我的"]]],
    ["认领", [["claim", "认领藏品"]]],
    ["商家工作台", [["work-orders", "订单管理"], ["work-pieces", "作品管理"], ["work-new", "新建档案"]]],
  ];

  /* ---------- 渲染 ---------- */
  function html() {
    const T = WX.screens;
    switch (R.name) {
      case "home": return T.home(S);
      case "detail": return T.detail(S, R.id, { view: R.view });
      case "checkout": return T.checkout(S, R.id, { editing: R.editing, form: R.form, errors: R.errors, payOpen: R.payOpen, paying: R.paying });
      case "order": return T.order(S, R.id);
      case "orders": return T.orders(S);
      case "claimed": return T.claimed(S, R.id, { via: R.via });
      case "pavilion": return T.pavilion(S);
      case "profile": return T.profile(S);
      case "claim": return T.claim(S, { form: R.form, errors: R.errors, busy: R.busy, formError: R.formError });
      case "work-orders": return T.workOrders(S, { filter: R.filter });
      case "work-pieces": return T.workPieces(S, { filter: R.filter });
      case "work-new": return T.workNew(S);
      default: return T.home(S);
    }
  }

  function render(focus) {
    app.innerHTML = html();
    const key = R.name + (R.id && R.name !== "checkout" && R.name !== "claimed" ? ":" + R.id : R.name === "checkout" ? ":" + R.id : "");
    if (sel && [...sel.options].some((o) => o.value === key)) sel.value = key;
    if (focus) {
      const target = typeof focus === "string" ? app.querySelector(focus) : app.querySelector("h1");
      if (target) { target.setAttribute("tabindex", "-1"); target.focus({ preventScroll: true }); }
    }
  }

  function go(spec, record) {
    const [name, id] = spec.split(":");
    if (record !== false && !(name === R.name && id === R.id && !R.payOpen)) history.push({ name: R.name, id: R.id, view: R.view, filter: R.filter });
    clearTimers();
    R = { name, id };
    if (name === "claim") { R.form = { no: "", code: "" }; R.errors = {}; R.formError = ""; R.busy = false; }
    if (name === "home" && !S.flags.netError) {
      S.flags.loading = true; render();
      later(() => { S.flags.loading = false; if (R.name === "home") render(); }, 500);
    } else render(name === "home" ? false : true);
  }

  function back() {
    clearTimers();
    const prev = history.pop() || { name: "home" };
    R = { name: prev.name, id: prev.id, view: prev.view, filter: prev.filter };
    S.flags.loading = false;
    render(true);
  }

  // 先播离场动画，再换内容
  function leave(el, done) {
    if (!el) { done(); return; }
    el.classList.add("is-leaving");
    later(done, 240);
  }
  function closeSheet() {
    leave(app.querySelector(".wx-sheet-layer"), () => { R.payOpen = false; R.paying = false; render('[data-act="place-order"]'); });
  }
  function toast(msg) {
    if (live) live.textContent = msg;
    const old = app.querySelector(".wx-toast");
    if (old) old.remove();
    app.querySelector(".wx").insertAdjacentHTML("beforeend", WX.toast(msg));
    later(() => leave(app.querySelector(".wx-toast"), () => { const t = app.querySelector(".wx-toast"); if (t) t.remove(); }), 2000);
  }

  /* ---------- 校验 ---------- */
  const RULES = {
    name: (v) => v.trim() ? "" : "请填写收件人姓名",
    phone: (v) => /^1\d{10}$/.test(v.replace(/\s/g, "")) ? "" : "请填写 11 位手机号",
    region: (v) => v.trim() ? "" : "请填写省、市、区",
    detail: (v) => v.trim() ? "" : "请填写街道和门牌号",
  };
  function patchField(input, msg) {
    const field = input.closest(".wx-field");
    let box = field.querySelector(".wx-error");
    if (msg) {
      input.setAttribute("aria-invalid", "true");
      if (!box) { box = document.createElement("span"); box.className = "wx-error"; box.setAttribute("role", "alert"); field.appendChild(box); }
      box.innerHTML = WX.ic("alert") + msg;
      box.id = input.id + "-err"; input.setAttribute("aria-describedby", box.id);
    } else {
      input.removeAttribute("aria-invalid");
      if (box) box.remove();
      const help = field.querySelector(".wx-help"); if (help) input.setAttribute("aria-describedby", help.id);
    }
    return !msg;
  }

  /* ---------- 动作 ---------- */
  const now = () => { const d = new Date(); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
  const ACT = {
    buy: (el) => go("checkout:" + el.dataset.id),
    view: (el) => { R.view = el.dataset.view; render(); },
    "place-order": () => { R.payOpen = true; render(); const b = app.querySelector('[data-act="pay"]'); if (b) b.focus(); },
    "close-sheet": () => closeSheet(),
    pay: (el) => {
      R.paying = true; render();
      const id = el.dataset.id;
      later(() => {
        const p = WX.pieceOf(S, id);
        const o = { id: "WX20261128010", piece: id, state: "toShip", placed: now(), amount: p.price, address: JSON.parse(JSON.stringify(S.address)) };
        p.status = "sold";
        S.orders.unshift(o);
        history.length = 0; // 付完款后退回首页，不再回到这件作品的下单页
        R = { name: "order", id: o.id };
        render(true); toast("支付成功（演示）");
      }, 900);
    },
    confirm: (el) => {
      const o = S.orders.find((x) => x.id === el.dataset.id);
      const p = WX.pieceOf(S, o.piece);
      o.state = "done"; p.status = "claimed"; p.claimedAt = "2026.11.28";
      if (!S.pavilion.includes(p.id)) S.pavilion.push(p.id);
      history.length = 0; R = { name: "claimed", id: p.id, via: "order" }; render(true);
    },
    "cancel-order": (el) => {
      const o = S.orders.find((x) => x.id === el.dataset.id);
      o.state = "cancelled"; WX.pieceOf(S, o.piece).status = "sale"; R = { name: "orders" }; render(true); toast("订单已关闭，作品回到了展厅");
    },
    "edit-address": () => { R.editing = true; R.form = Object.assign({}, S.address); R.errors = {}; render("#addr-name"); const actions = app.querySelector(".wx-addr-actions"); if (actions) actions.scrollIntoView({ block: "end", behavior: "smooth" }); },
    "cancel-address": () => { R.editing = false; R.errors = {}; render('[data-act="edit-address"]'); },
    "save-address": () => {
      R.form = Object.fromEntries([...app.querySelectorAll(".wx-addr-form input")].map((i) => [i.name, i.value]));
      R.errors = {}; let first = null;
      Object.keys(RULES).forEach((k) => { const msg = RULES[k](R.form[k]); if (msg) { R.errors[k] = msg; first = first || "#addr-" + k; } });
      if (first) { render(first); return; }
      S.address = Object.assign({}, S.address, R.form); R.editing = false; R.errors = {};
      render('[data-act="edit-address"]'); toast("地址已更新");
    },
    "claim-submit": () => {
      const f = R.form; R.errors = {}; R.formError = "";
      if (!/^\d{4}$/.test(f.no)) R.errors.no = "请输入卡片正面的 4 位编号";
      if (!/^\d{4}$/.test(f.code)) R.errors.code = "请输入卡片背面的 4 位认领码";
      if (Object.keys(R.errors).length) { render("#claim-" + (R.errors.no ? "no" : "code")); return; }
      const p = S.pieces.find((x) => x.id === f.no);
      if (!p) { R.formError = "没有找到这个编号。请核对卡片正面的 4 位数字。"; render(); return; }
      if (p.status === "claimed") { R.formError = "这件作品已经入藏了。如果它是你的，请联系客服。"; render(); return; }
      if (p.claimCode !== f.code) { R.errors.code = "认领码不对，请核对卡片背面的 4 位数字。"; render("#claim-code"); return; }
      R.busy = true; render();
      later(() => {
        p.status = "claimed"; p.claimedAt = "2026.11.28"; S.pavilion.push(p.id);
        history.length = 0; R = { name: "claimed", id: p.id, via: "claim" }; render(true);
      }, 900);
    },
    retry: () => {
      S.flags.retries += 1; S.flags.netError = false; S.flags.loading = true; render();
      later(() => { S.flags.loading = false; S.flags.netError = true; if (R.name === "home") render("h1"); }, 700);
    },
    share: () => toast("演示：这里会发出一张作品卡片"),
    support: () => toast("演示：这里会打开客服会话"),
    about: () => toast("物相，" + S.motto),
    scan: () => toast("演示：这里会调用微信扫码"),
    logistics: () => toast("演示：这里会打开物流详情"),
    "work-filter": (el) => { R.filter = el.dataset.filter; render(); },
    "work-order-filter": (el) => { R.filter = el.dataset.filter; render(); },
    "work-ship": (el) => { const o = S.orders.find((x) => x.id === el.dataset.id); if (o) o.state = o.state === "toShip" ? "shipped" : "done"; render(); toast("演示：订单状态已更新"); },
    "work-save": () => toast("演示：这里会保存档案并生成编号"),
    "add-photo": () => toast("演示：这里会打开相册"),
  };

  /* ---------- 事件 ---------- */
  app.addEventListener("click", (e) => {
    const goEl = e.target.closest("[data-go]");
    if (goEl) {
      e.preventDefault();
      const to = goEl.dataset.go;
      if (to === "back") back(); else go(to + (goEl.dataset.id ? ":" + goEl.dataset.id : ""));
      return;
    }
    const el = e.target.closest("[data-act]");
    if (el && ACT[el.dataset.act]) { e.preventDefault(); ACT[el.dataset.act](el); }
  });
  app.addEventListener("input", (e) => {
    const input = e.target.closest("input[name]");
    if (!input) return;
    if (R.name === "claim") { R.form[input.name] = input.value; R.formError = ""; if (R.errors) delete R.errors[input.name]; }
  });
  app.addEventListener("focusout", (e) => {
    const input = e.target.closest(".wx-addr-form input[name]");
    if (input && RULES[input.name]) patchField(input, input.value.trim() ? "" : RULES[input.name](input.value));
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && R.payOpen) ACT["close-sheet"](); });

  /* ---------- 控制面板 ---------- */
  function buildIndex() {
    if (!sel) return;
    INDEX.forEach(([group, items]) => {
      const og = document.createElement("optgroup"); og.label = group;
      items.forEach(([value, label]) => { const o = document.createElement("option"); o.value = value; o.textContent = label; og.appendChild(o); });
      sel.appendChild(og);
    });
    sel.addEventListener("change", () => { history.length = 0; go(sel.value, false); });
  }
  function syncPanel() {
    const on = (id, v) => { const el = document.getElementById(id); if (el) el.checked = v; };
    on("opt-net", S.flags.netError); on("opt-empty", S.flags.emptyPavilion);
    const o = S.orders.find((x) => x.state === "toShip" || x.state === "shipped");
    const ship = document.getElementById("btn-ship"), confirm = document.getElementById("btn-confirm");
    if (ship) ship.disabled = !(o && o.state === "toShip");
    if (confirm) confirm.disabled = !(o && o.state === "shipped");
  }
  ["light", "dark"].forEach((t) => document.getElementById("opt-" + t).addEventListener("change", (e) => { if (e.target.checked) document.documentElement.setAttribute("data-theme", t); }));
  document.getElementById("opt-net").addEventListener("change", (e) => { S.flags.netError = e.target.checked; S.flags.retries = 0; if (R.name === "home") render("h1"); });
  document.getElementById("opt-empty").addEventListener("change", (e) => { S.flags.emptyPavilion = e.target.checked; if (R.name === "pavilion" || R.name === "profile") render(); });
  document.getElementById("btn-ship").addEventListener("click", () => { const o = S.orders.find((x) => x.state === "toShip"); if (o) { o.state = "shipped"; render(); toast("演示：商家已发货"); } syncPanel(); });
  document.getElementById("btn-confirm").addEventListener("click", () => { const o = S.orders.find((x) => x.state === "shipped"); if (o) ACT.confirm({ dataset: { id: o.id } }); syncPanel(); });
  document.getElementById("btn-reset").addEventListener("click", () => { clearTimers(); S = fresh(); history.length = 0; R = { name: "home" }; syncPanel(); go("home"); });
  const panel = document.getElementById("panel"), fab = document.getElementById("fab");
  fab.addEventListener("click", () => {
    const open = panel.classList.toggle("open");
    document.querySelector(".shell").classList.toggle("controls-open", open);
    fab.setAttribute("aria-expanded", String(open));
    fab.textContent = open ? "返回演示" : "演示控制";
  });
  new MutationObserver(syncPanel).observe(app, { childList: true });

  buildIndex(); syncPanel(); go("home");
})();
