"use strict";
/**
 * Shared tag tables for the preview harness (used by the WXML compiler, the WXSS
 * rewriter and the static checker).
 *
 * DOM mapping (mirrors what WeChat's WebView renderer does with its `wx-*` tags):
 *   view -> wx-view, text -> wx-text, image -> wx-image > img, button -> wx-button ...
 *   input -> <input>, textarea -> <textarea> (real controls are needed for typing)
 *   custom component alias `nav` -> wx-nav (host node, default display: block)
 *   anything else          -> div[data-unknown-tag="name"] + a warning
 */

/** Official built-in component names (used to tell "unsupported built-in" from "typo"). */
const WECHAT_BUILTINS = new Set([
  "view", "scroll-view", "swiper", "swiper-item", "movable-area", "movable-view", "cover-view",
  "cover-image", "match-media", "page-container", "root-portal", "share-element", "snapshot",
  "grid-view", "list-view", "sticky-header", "sticky-section", "nested-scroll-header",
  "nested-scroll-body", "draggable-sheet", "open-container", "span", "icon", "text", "rich-text",
  "progress", "button", "checkbox-group", "checkbox", "form", "input", "label", "picker",
  "picker-view", "picker-view-column", "radio", "radio-group", "slider", "switch", "editor",
  "navigator", "functional-page-navigator", "audio", "camera", "image", "live-player",
  "live-pusher", "video", "voip-room", "ad", "ad-custom", "official-account", "open-data",
  "web-view", "channel-live", "channel-video", "store-product", "block", "slot", "template",
  "import", "include", "wxs", "page-meta", "navigation-bar", "keyboard-accessory", "page", "textarea",
]);

/** Built-ins the harness actually emulates. */
const EMULATED_BUILTINS = new Set([
  "view", "text", "image", "button", "input", "textarea", "block", "scroll-view", "picker",
  "label", "form", "slot", "template",
]);

/** Atoms that need no special DOM handling (everything else is handled per tag in the runtime). */
const PASS_THROUGH_ATTRS = /^(aria-.*|role|title|lang|dir|tabindex)$/;

/** Tags that may be written without a closing tag in real WXML (`<image ...>`). */
const VOIDISH_TAGS = new Set([
  "image", "input", "icon", "progress", "slider", "switch", "checkbox", "radio", "import", "include",
]);

/**
 * Returns the DOM tag name used for a WXML tag name, given the component aliases in scope.
 * `null` for tags that produce no element of their own.
 */
function domTagFor(name, aliases) {
  if (name === "input" || name === "textarea") return name;
  if (name === "block" || name === "template" || name === "import" || name === "include" || name === "wxs") return null;
  if (EMULATED_BUILTINS.has(name)) return "wx-" + name;
  if (aliases && aliases.has(name)) return "wx-" + name;
  return "div";
}

/**
 * Mapping used to rewrite WXSS type selectors: `view` -> `wx-view`, `nav` -> `wx-nav`,
 * unknown tags -> `div[data-unknown-tag="x"]`.
 */
function selectorTagMap(aliases) {
  const map = {};
  for (const name of WECHAT_BUILTINS) {
    if (name === "page" || name === "block" || name === "import" || name === "include" || name === "wxs") continue;
    map[name] = name === "input" || name === "textarea" ? name : EMULATED_BUILTINS.has(name) ? "wx-" + name : `div[data-unknown-tag="${name}"]`;
  }
  if (aliases) for (const alias of aliases) map[alias] = "wx-" + alias;
  return map;
}

module.exports = { WECHAT_BUILTINS, EMULATED_BUILTINS, VOIDISH_TAGS, domTagFor, selectorTagMap };
