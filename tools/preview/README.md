# WeChat mini-program preview harness

Runs the **real** mini-program sources (`../../miniprogram`) in a normal Chromium browser
without WeChat DevTools: pages, components, WXML/WXSS and page logic run against the local
mock data inside a 390 × 844 phone frame, with a dev panel and a scriptable API.

Pure Node.js 22, no npm dependencies. `miniprogram/` is read-only input; everything the
harness writes lives in this directory (`out/`).

## Commands (from the project root)

```bash
node tools/preview/build.js      # compile miniprogram/ -> tools/preview/out/index.html (+ out/images)
node tools/preview/check.js      # static validator (exit 1 on errors; warnings don't fail)
node tools/preview/smoke.js      # optional: run out/index.html in headless Edge/Chrome and assert
                                 #   the harness works (starts its own server on 127.0.0.1:8789, closes it)

# serve ONLY the output directory, then open http://127.0.0.1:8771/   (Windows, macOS and Linux)
python -I -m http.server 8771 --bind 127.0.0.1 --directory tools/preview/out
```

* `build.js` re-reads every source on each run. Exit codes: `0` built, `1` problems (missing files,
  WXML compile errors — the preview is still written and broken pages show an error box), `2` fatal.
  Options: `--root <dir>` `--out <dir>`.
* `check.js` reports, with `file:line:column`: unparseable JSON / JS / WXML, missing page or
  component files, unresolved `usingComponents`, handlers bound in WXML but not defined in the
  page script, `{{ }}` that is not valid JavaScript, static `src="/..."` / `url(/...)` that does not
  exist (errors); free identifiers in `{{ }}` that are neither loop variables nor data fields and
  class names without a WXSS rule (warnings — best effort, see "Known gaps").
* `smoke.js` needs Edge or Chrome (`PREVIEW_BROWSER=<exe>` to override). Options: `--out`, `--port`,
  `--shot <png>`, `--profile <dir>`. It checks every route, the navigation stack, typing, overlays,
  storage, the `__preview` helpers, plus a full feature suite when `fixtures/kitchen-sink` is built:
  `node tools/preview/build.js --root tools/preview/fixtures/kitchen-sink && node tools/preview/smoke.js`.

## Using the preview

* **Dev panel** (right of the frame): route list (tab pages marked; click = `reLaunch` with the query
  field, `a=1&b=2`), `reload app`, `reset` (clear storage + reload), `clear storage`, `back`, `share`
  (calls `onShareAppMessage` of the current page and logs the result), an element `inspector`
  (hover the frame: outlines the element and shows `tag.class → wx:for index / data-*`), the page
  stack (bottom → top), the namespaced storage as editable JSON (`apply` replaces it), the scan
  result fed to `wx.scanCode`, and the console (app logs tagged with their file, harness warnings,
  window errors; errors in red).
* The URL hash mirrors the route (`#/pages/detail/detail?id=0007`), so a browser refresh lands on
  the same page.
* **`window.__preview`** for automation:

  | method | returns |
  | --- | --- |
  | `open(route, query)` | `reLaunch`; `query` is an object or `"a=1&b=2"` |
  | `navigateTo(url)` `redirectTo(url)` `switchTab(url)` `back(delta)` | `{ ok, errMsg }` |
  | `stack()` / `route()` / `query()` | routes bottom → top / current route / decoded query |
  | `data()` / `setData(patch)` | deep-cloned `data` of the current page / set paths like `form.name` |
  | `reset()` `reload()` `storage()` `setStorage(k, v)` `clearStorage()` | app + storage control |
  | `errors()` / `clearErrors()` | captured error strings |
  | `rect(sel)` `rects(sel)` `texts(sel)` `count(sel)` `tags(sel)` | geometry in frame coordinates, inner texts, … |
  | `setScanResult(value)` | what `wx.scanCode` returns next |

  Selectors are CSS, scoped to the current page root; WXML tag names are translated
  (`view.card` → `wx-view.card`, `nav` → `wx-nav`, `page` → the root).

## How it works

* `lib/wxml.js` parses WXML strictly (balanced tags, quoted attributes, `file:line:column` on
  errors; `<image ...>` may be written with or without a closing tag) and compiles it to a render
  function that returns a virtual DOM. Expressions are JavaScript evaluated inside
  `with (scope)` where `scope` is a Proxy over the page data (unknown names read as `undefined`,
  loop variables shadow data). An attribute that is exactly one `{{ }}` keeps its type.
* `lib/runtime/*.js` (concatenated and inlined) patches the real DOM with a keyed diff on every
  `setData`, so inputs keep focus and caret. Custom components are real host nodes (`wx-<alias>`)
  with their own virtual DOM; parent content goes through a `display: contents` default slot.
* `lib/css.js` converts WXSS: `rpx` → px at 390 px width (1 rpx = 0.52 px), `vh/vw/vmin/vmax` → the
  frame size (760 px high on tab pages with a native tab bar), `env(safe-area-inset-*)` → 47 / 34 px,
  `page` → the page root element, `view` → `wx-view`, component aliases → `wx-<alias>`, `:host` →
  the component's host node, `@import` inlined, relative `url()` made absolute. All WXSS is
  concatenated in order app → pages → components (no style isolation).
* Page and component scripts run as CommonJS through `new Function` (`require` resolves relative
  paths against the bundled modules, `.json` files can be required too). Stack traces point at
  `wx://pages/x/x.js`, which is also how console lines get their `[file]` tag.

## Supported

**WXML** — `view text image button input textarea block scroll-view picker(mode="region") label
form slot template`; `wx:if / elif / else` (also on `block`), `wx:for` (arrays, numbers, strings;
`wx:for-item`, `wx:for-index`, `wx:key`), `hidden`, `class style id`, `data-*` → `e.currentTarget.dataset`
(WeChat camelCase rule), `aria-*` / `role`, any attribute with `{{ }}`. Same-file templates:
`<template name>` + `<template is data="{{...item, k: v}}">` (`data` accepts an object, a spread,
or WeChat's `{{a, b}}` / `{{k: v}}` combine syntax; `wx:for`/`wx:key`/`wx:if` on `<template is>`).
Unknown tags render as `div[data-unknown-tag]` with a warning.

**Events** — `bind*`, `catch*` (stops bubbling), `bind:type`, `capture-bind:` / `capture-catch:`,
and custom component events (`bind:whatever` ↔ `this.triggerEvent(name, detail, { bubbles })`).
Event object `{ type, detail, target: { id, dataset }, currentTarget: { id, dataset } }`:
`tap` `{x, y}`, `input` `{ value, cursor }`, `focus` `{ value }`, `blur` `{ value }`, `confirm`
(Enter on an `<input>`), `change`/`cancel` (picker), `load`/`error` (image, `load` with
`width/height`), `scroll`, `scrolltolower`, `scrolltoupper` (scroll-view), `longpress`
(350 ms press; suppresses the tap). A value returned from `bindinput` replaces the input's content.
`hover-class` / `hover-stay-time` are emulated.

**Runtime** — `App`, `Page`, `Component` (`properties`, `data`, `methods`, `lifetimes.created/
attached/ready/detached`, `pageLifetimes.show/hide`, `observers`, `Behavior` with a flat merge),
`getApp()`, `getCurrentPages()`; `this.setData(patch, cb)` with paths (`form.name`, `list[0].state`,
`a.b.c`), synchronous `this.data`, batched re-render; `this.getTabBar()`, `selectComponent()`,
`selectAllComponents()`, `createSelectorQuery().select().boundingClientRect()/.scrollOffset().exec()`;
lifecycles `onLoad onShow onReady onHide onUnload onShareAppMessage onPageScroll onReachBottom
onPullDownRefresh` (via `wx.startPullDownRefresh`). Navigation `navigateTo` (max 10), `redirectTo`,
`navigateBack`, `switchTab` (tab pages stay alive), `reLaunch`, with WeChat's error messages for
tab/non-tab misuse and unregistered routes. Custom tab bar (`tabBar.custom` + `custom-tab-bar/index`)
is one overlay instance per tab page inside the page root, so it inherits `page` CSS variables and the
page keeps the full 844 px; a native-style tab bar is drawn otherwise.

**wx** — navigation bar (`setNavigationBarColor` recolours the status-bar/capsule overlay,
`setNavigationBarTitle`/`setBackgroundColor` are no-ops), storage (`*StorageSync` + async forms,
persisted under `wxpreview:` in `localStorage`, missing key → `""`), `showToast/hideToast/
showLoading/hideLoading`, `showModal` (`showCancel confirmText cancelText confirmColor cancelColor`,
`success({ confirm, cancel })`), `showActionSheet` (`success({ tapIndex })`), `chooseMedia` /
`chooseImage` (cycle through `miniprogram/images`), `getFileSystemManager().saveFile`,
`scanCode` (panel input, default `https://wuxiang.example/c/0003/3303`), `requestPayment`
(succeeds after 800 ms), `setClipboardData` (+ "内容已复制" toast), `previewImage`, `getWindowInfo`,
`getSystemInfoSync`, `getMenuButtonBoundingClientRect`, `getAppBaseInfo`, `getLaunchOptionsSync`,
`getNetworkType`, `login`, `pageScrollTo`, `nextTick`, `vibrateShort/Long`, stubs for
`createInnerAudioContext` / `getUpdateManager` / …; `wx.cloud` is `undefined`. Any other `wx.xxx`
throws `wx.xxx is not shimmed in the preview`.

## Known gaps / emulation decisions

* **No style isolation.** Page and component WXSS share one namespace; a tag selector for a
  component alias is rewritten to `wx-<alias>`. WeChat's quirk that component default styles beat
  tag selectors is not emulated (here `button { … }` overrides the defaults, `.btn { … }` always did).
* The **page root scrolls** like a real mini-program page (the brief said `overflow: hidden`, but
  long pages must scroll); `page { overflow: hidden }` in WXSS turns that off, as on a device.
  `onPageScroll` / `onReachBottom` come from the page root's scroll events, coalesced with
  `requestAnimationFrame`.
* The page's `position: fixed` nodes are positioned against the phone frame — the real window —
  so they stay put while the page root scrolls. The page root itself must not be their containing
  block: a `contain` box that scrolls takes its fixed descendants along with it, which a device
  does not do. Exception: a page under a native tab bar (`.wx-page--tab`), where the shorter
  page root is the containing block so that a fixed footer sits above the tab bar; a page like
  that scrolling natively would drag the footer along.
* `<slot>` is a `display: contents` element: `>` and `:nth-child` selectors do not see across it.
  Only the default slot (no named slots / `multipleSlots`); slot fallback content is ignored.
* Not supported: `<import>`, `<include>`, `<wxs>`, `virtualHost`, `externalClasses`, relations.
  Touch events (`bindtouchstart/move/end`, `catchtouchmove`) are never dispatched (no touch on
  desktop); `catchtouchmove="noop"` therefore simply never fires.
* No native navigation bar, pull-to-refresh gesture, keyboard, payment sheet, contacts or share
  sheet; `navigationStyle` is assumed `custom`. `open-type` buttons are plain buttons.
* Inputs: the DOM value follows page data, except during an IME composition (never overwritten
  then). `placeholder-class` copies only `color` and `font-size` to `::placeholder`;
  `placeholder-style` is ignored. `focus="{{true}}"` focuses once when it becomes true.
* `picker`: only `mode="region"` (a bottom sheet with three text inputs; adcodes/postcodes are
  known for a built-in list of common regions only). Other modes render their children and do nothing.
* `check.js` is textual: data injected by a factory (e.g. `theme`, `footPad`, `tabHeight` written by
  `createPage()` at runtime) is not visible to it and shows up as "unknown identifier" warnings;
  handler detection accepts any `name(`, `name:` or `async name(` in the script.
* `getCurrentPages()` only contains the live stack (hidden tab pages that were switched away are
  not included, as in WeChat). The legacy `hidden` + class `display` quirk of WeChat is reproduced.
* Console lines from code running on its own timers are tagged via the V8 `sourceURL` of the script.
