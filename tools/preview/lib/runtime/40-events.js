/* ════════════════════════════════════════════════════════════════════════════
 * runtime/40-events.js — DOM events → WXML events
 *
 * One delegated listener per DOM event type on the frame. For each event the
 * element chain from the event target up to the page root is walked; every element
 * whose vnode binds that event type gets its handler called with
 *   { type, detail, target: { id, dataset }, currentTarget: { id, dataset } }
 * `catch` bindings stop the walk (WeChat's stopPropagation); capture bindings run
 * first in root→target order. Handlers are looked up on the instance that rendered
 * the template (page, component, or the owner of a <template> instance).
 * ════════════════════════════════════════════════════════════════════════════ */

function vnInfo(vn) {
  return { id: (vn && vn.a && vn.a.id) || "", dataset: (vn && vn.m && vn.m.ds) || {} };
}

function makeEvent(type, detail, targetVn, currentVn) {
  const cur = currentVn || targetVn;
  return { type, timeStamp: Date.now(), detail: detail === undefined ? {} : detail, target: vnInfo(targetVn), currentTarget: vnInfo(cur) };
}

/** Call the handler bound on `vn` for `type` (handler name resolved on the owning instance). */
function fire(vn, type, detail, targetVn) {
  const h = vn.m.on[type];
  const ctx = vn.ctx;
  const fn = ctx ? ctx[h.n] : null;
  if (typeof fn !== "function") {
    hwarn(`missing handler "${h.n}" for "${type}" on ${ctx ? ctx.__id : "unknown owner"}`);
    return undefined;
  }
  return callSafe(ctx.__id, fn, ctx, [makeEvent(type, detail, targetVn || vn, vn)], h.n);
}

function nearestVnode(el) {
  for (let cur = el; cur && cur !== frame; cur = cur.parentElement) if (cur.__wxv) return cur.__wxv;
  return null;
}

function dispatchDom(type, startEl, detail) {
  const chain = [];
  for (let cur = startEl; cur && cur !== frame; cur = cur.parentElement) chain.push(cur);
  const targetVn = nearestVnode(startEl);
  const handlerOf = (el) => {
    const vn = el.__wxv;
    return vn && vn.m && vn.m.on ? vn.m.on[type] : undefined;
  };
  if (chain.some((el) => handlerOf(el) && handlerOf(el).c & 2)) {
    for (let i = chain.length - 1; i >= 0; i--) {
      const h = handlerOf(chain[i]);
      if (!h || !(h.c & 2)) continue;
      fire(chain[i].__wxv, type, detail, targetVn);
      if (h.c & 1) return; // capture-catch stops everything
    }
  }
  for (const el of chain) {
    if (type === "tap" && el.tagName === "WX-BUTTON" && el.hasAttribute("disabled")) return; // disabled buttons swallow taps
    const h = handlerOf(el);
    if (!h || h.c & 2) continue; // capture bindings already ran
    fire(el.__wxv, type, detail, targetVn);
    if (h.c & 1) return;
  }
}

function framePoint(ev) {
  const rect = frame.getBoundingClientRect();
  return { x: Math.round(ev.clientX - rect.left), y: Math.round(ev.clientY - rect.top) };
}

// ───────────────────────────── tap / longpress / hover-class ─────────────────────────────

let suppressClick = false; // a longpress already handled this press
let pressTimer = null;
let pressed = false;
let hoverList = [];

function endPress() {
  clearTimeout(pressTimer);
  pressed = false;
  for (const h of hoverList) setTimeout(() => h.el.classList.remove(h.cls), h.stay);
  hoverList = [];
}

function onPointerDown(ev) {
  if (overlayHost.contains(ev.target)) return;
  endPress();
  pressed = true;
  // hover-class applies to the pressed element and every ancestor that declares one
  for (let cur = ev.target; cur && cur !== frame; cur = cur.parentElement) {
    const vn = cur.__wxv;
    if (vn && vn.m && vn.m.hover && cur.classList) {
      cur.classList.add(vn.m.hover);
      hoverList.push({ el: cur, cls: vn.m.hover, stay: Number(vn.m.stay) || 70 });
    }
  }
  const target = ev.target;
  const point = framePoint(ev);
  pressTimer = setTimeout(() => {
    pressTimer = null;
    if (pressed) {
      suppressClick = true; // WeChat: a longpress that fired suppresses the tap
      dispatchDom("longpress", target, point);
    }
  }, 350);
}

function onClick(ev) {
  const t = ev.target;
  if (!t || !t.closest || t.closest("#overlay-host") || t.closest("#deco")) return;
  if (!pageHost.contains(t)) return;
  if (suppressClick) {
    suppressClick = false;
    return;
  }
  const pickerEl = t.closest("wx-picker");
  if (pickerEl && pickerEl.__wxv && !pickerEl.__wxv.a.disabled && !t.closest("wx-button[disabled]")) openRegionPicker(pickerEl.__wxv);
  dispatchDom("tap", t, framePoint(ev));
}

// ───────────────────────────── input / textarea ─────────────────────────────

function onInput(ev) {
  const el = ev.target;
  if (!isField(el)) return;
  const vn = el.__wxv;
  if (!vn || !vn.m || !vn.m.on || !vn.m.on.input) return;
  const ret = fire(vn, "input", { value: el.value, cursor: el.selectionStart, keyCode: undefined }, vn);
  if (typeof ret === "string" && ret !== el.value) {
    el.__ret = ret; // a returned string replaces the input's content (WeChat bindinput contract)
    el.value = ret;
  }
  if (el.classList.contains("wx-autoheight")) autoSize(el);
}

function onFocusIn(ev) {
  const el = ev.target;
  const vn = isField(el) ? el.__wxv : null;
  if (vn && vn.m && vn.m.on && vn.m.on.focus) fire(vn, "focus", { value: el.value, height: 0 }, vn);
}

function onFocusOut(ev) {
  const el = ev.target;
  const vn = isField(el) ? el.__wxv : null;
  if (vn && vn.m && vn.m.on && vn.m.on.blur) fire(vn, "blur", { value: el.value, cursor: el.selectionStart }, vn);
}

function onKeyDown(ev) {
  if (ev.key !== "Enter" || ev.target.tagName !== "INPUT") return; // textarea keeps Enter as a newline
  const vn = ev.target.__wxv;
  if (vn && vn.m && vn.m.on && vn.m.on.confirm) fire(vn, "confirm", { value: ev.target.value }, vn);
}

// ───────────────────────────── scroll: page (onReachBottom/onPageScroll) and scroll-view ─────────────────────────────

function reachBottomDistance(entry) {
  const d = entry.inst && PAGE_DEFS[entry.route] && PAGE_DEFS[entry.route].json;
  return (d && Number(d.onReachBottomDistance)) || 50;
}

let pageScrollRaf = 0;
function pageScrolled(el) {
  const inst = current.inst;
  if (typeof inst.onPageScroll === "function" && !pageScrollRaf) {
    pageScrollRaf = requestAnimationFrame(() => {
      pageScrollRaf = 0;
      callSafe(inst.__id, inst.onPageScroll, inst, [{ scrollTop: el.scrollTop }], "onPageScroll");
    });
  }
  const dist = reachBottomDistance(current);
  const near = el.scrollTop + el.clientHeight >= el.scrollHeight - dist;
  if (near && !current.atBottom && el.scrollHeight > el.clientHeight + 1) {
    current.atBottom = true;
    callLifecycle(inst, inst, "onReachBottom");
  } else if (!near && el.scrollTop + el.clientHeight < el.scrollHeight - dist * 2) current.atBottom = false;
}

function scrollviewScrolled(vn, el) {
  const a = vn.a || EMPTY;
  const state = el.__wxScroll || (el.__wxScroll = { top: 0, left: 0, low: false, high: true, raf: 0 });
  if (vn.m && vn.m.on && vn.m.on.scroll && !state.raf) {
    state.raf = requestAnimationFrame(() => {
      state.raf = 0;
      const top = el.scrollTop;
      const left = el.scrollLeft;
      fire(vn, "scroll", { scrollLeft: left, scrollTop: top, scrollHeight: el.scrollHeight, scrollWidth: el.scrollWidth, deltaX: left - state.left, deltaY: top - state.top }, vn);
      state.top = top;
      state.left = left;
    });
  }
  const lower = Number(a["lower-threshold"]) || 50;
  const upper = Number(a["upper-threshold"]) || 50;
  const atLow = el.scrollTop + el.clientHeight >= el.scrollHeight - lower;
  if (atLow !== state.low && el.scrollHeight > el.clientHeight) {
    state.low = atLow;
    if (atLow) fireIf(vn, "scrolltolower", {});
  }
  const atHigh = el.scrollTop <= upper;
  if (atHigh !== state.high) {
    state.high = atHigh;
    if (atHigh) fireIf(vn, "scrolltoupper", {});
  }
}

function onScroll(ev) {
  const el = ev.target;
  if (!(el instanceof Element)) return;
  if (el.classList.contains("wx-page")) {
    if (current && current.rootEl === el && current.inst) pageScrolled(el);
  } else if (el.tagName === "WX-SCROLL-VIEW" && el.__wxv) scrollviewScrolled(el.__wxv, el);
}

// ───────────────────────────── element inspector ─────────────────────────────

let inspectorOn = false;
let inspected = null;
let inspectOut = null;

function clearInspect() {
  if (inspected) {
    inspected.style.outline = "";
    inspected = null;
  }
  if (inspectOut) inspectOut.textContent = "";
}

function onInspectMove(ev) {
  if (!inspectorOn) return;
  let el = ev.target;
  while (el && el !== frame && !(el.__wxv && el.__wxv.k !== 2)) el = el.parentElement;
  clearInspect();
  if (!el || el === frame) return;
  inspected = el;
  el.style.outline = "1px solid #ff3b30";
  const vn = el.__wxv;
  const a = vn.a || EMPTY;
  const cls = a.class ? "." + String(a.class).trim().split(/\s+/).join(".") : "";
  const loop = vn.m && vn.m.fi !== undefined ? `  (wx:for index ${vn.m.fi}${vn.m.key !== undefined ? `, key ${safeStringify(vn.m.key)}` : ""})` : "";
  const ds = vn.m && vn.m.ds && Object.keys(vn.m.ds).length ? `  data=${safeStringify(vn.m.ds)}` : "";
  inspectOut.textContent = `${vn.k === 3 ? "<" + vn.name + ">" : "<" + vn.tag + ">"}${cls}${loop}${ds}`;
}

// ───────────────────────────── wiring ─────────────────────────────

function wireEvents() {
  frame.addEventListener("click", onClick);
  frame.addEventListener("input", onInput);
  frame.addEventListener("focusin", onFocusIn, true);
  frame.addEventListener("focusout", onFocusOut, true);
  frame.addEventListener("keydown", onKeyDown, true);
  frame.addEventListener("compositionstart", (ev) => {
    if (isField(ev.target)) ev.target.__composing = true; // never overwrite an IME composition in progress
  }, true);
  frame.addEventListener("compositionend", (ev) => {
    if (isField(ev.target)) ev.target.__composing = false;
  }, true);
  frame.addEventListener("pointerdown", onPointerDown);
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) frame.addEventListener(type, endPress);
  frame.addEventListener("scroll", onScroll, true); // scroll does not bubble
  frame.addEventListener("mousemove", onInspectMove);
  frame.addEventListener("mouseleave", clearInspect);
  frame.addEventListener("dragstart", (ev) => ev.preventDefault());
  frame.addEventListener("submit", (ev) => ev.preventDefault());
}
