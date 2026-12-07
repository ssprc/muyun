# Builds the two deliverables of the design skill for 物相:
#   原型/物相-无限画布.html   (infinite canvas, generated from the skill's template)
#   原型/物相-可交互原型.html  (interactive prototype)
# Usage: python -I build.py [--no-font]
# Sources live beside this file; product images are copied into 原型/assets.
import base64
import json
import pathlib
import re
import shutil
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent            # design/wuxiang/
PROJECT = HERE.parent.parent                              # 数字资产app/
OUT = PROJECT / "原型"
ASSETS = OUT / "assets"
IMG_SRC = PROJECT / "miniprogram" / "images"
SKILL = (sorted((pathlib.Path.home() / ".zcode" / "cli" / "plugins" / "cache" / "zcode-plugins-official" / "design").glob("[0-9]*"))[-1] / "skills" / "design")
CONFIG = HERE / "build-config.json"                       # {"tools_dir": ..., "font": ...}

IMAGES = {
    "leaf-duo.jpg": "piece-0007-9d3a.jpg",
    "leaf-amber.jpg": "piece-0008-c41e.jpg",
    "leaf-classic.jpg": "piece-0001-7b02.jpg",
    "tea-scoop.jpg": "piece-0005-e8a4.jpg",
    "paperweight.jpg": "piece-0003-5c9f.jpg",
    "incense.jpg": "piece-0006-2d71.jpg",
    "grain-macro.jpg": "texture-grain-a6e3.jpg",
}
DAYLIGHT = (pathlib.Path.home() / ".zcode" / "cli" / "image-cache" / "sess_bd722b24-e468-4bee-98b3-7d5b0f34f9a6" / "image-aec0de0935abf7fe0d0ce6ede6096fb2.png",
            "piece-0007-daylight-4b1e.jpg")


def read(name: str) -> str:
    return (HERE / name).read_text("utf-8")


def copy_images() -> None:
    ASSETS.mkdir(parents=True, exist_ok=True)
    for src, dst in IMAGES.items():
        shutil.copyfile(IMG_SRC / src, ASSETS / dst)
    src, dst = DAYLIGHT
    if src.exists():
        from PIL import Image
        with Image.open(src) as im:
            im = im.convert("RGB")
            im.thumbnail((900, 900))
            im.save(ASSETS / dst, "JPEG", quality=86, optimize=True)


def design_path(value: str) -> pathlib.Path:
    """Paths in build-config.json may be relative to design/, so the build works on any machine."""
    p = pathlib.Path(value)
    return p if p.is_absolute() else HERE.parent / p


def font_face(text: str) -> str:
    """Subset Noto Serif SC to the characters the design uses and embed it as data."""
    cfg = json.loads(CONFIG.read_text("utf-8")) if CONFIG.exists() else {}
    font = design_path(cfg["font"]) if cfg.get("font") else None
    if "--no-font" in sys.argv or not font or not font.exists():
        print("font: not embedded, falling back to system serif")
        return ""
    sys.path.insert(0, str(design_path(cfg["tools_dir"])))
    from fontTools.subset import Options, Subsetter, load_font
    opts = Options()
    opts.layout_features = ["*"]
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    font = load_font(str(font), opts)
    subset = Subsetter(options=opts)
    subset.populate(text=text)
    subset.subset(font)
    font.flavor = "woff2"
    out = HERE / "_wuxiang-serif.woff2"
    font.save(str(out))
    data = base64.b64encode(out.read_bytes()).decode("ascii")
    print(f"font: subset {len(set(text))} characters -> {out.stat().st_size // 1024} KB")
    return '@font-face{font-family:"WX Serif";src:url(data:font/woff2;base64,' + data + ') format("woff2");font-weight:400;font-display:swap}'


def all_text() -> str:
    chars = set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz .,:;!/?()[]{}<>+-*#%&'\"@$_=|~^`\\")
    for f in list(HERE.glob("*.js")) + list(HERE.glob("*.css")) + [pathlib.Path(__file__)]:
        chars.update(ch for ch in f.read_text("utf-8") if ord(ch) > 0x7e)
    chars.update("　¥×·°，。：；？！、（）「」“”‘’—…→")
    return "".join(sorted(chars))


PANEL = """<aside class="panel" id="panel" aria-label="原型控制面板">
  <h1>物相 可交互原型</h1>
  <p class="panel-lead">演示数据，不会发起真实支付。点屏幕里的按钮，可以走完整条流程。</p>
  <div class="group"><h2 id="l-jump">直接跳到某一页</h2><select id="jump" aria-labelledby="l-jump"></select></div>
  <div class="group"><h2 id="l-theme">风格</h2><div class="choice" role="radiogroup" aria-labelledby="l-theme">
    <label><input type="radio" name="theme" id="opt-light" value="light" checked><span>浅色美术馆</span></label>
    <label><input type="radio" name="theme" id="opt-dark" value="dark"><span>暗厅</span></label></div></div>
  <div class="group"><h2 id="l-state">演示状态</h2>
    <label class="check"><input type="checkbox" id="opt-net"><span>断网：展厅加载失败</span></label>
    <label class="check"><input type="checkbox" id="opt-empty"><span>首次使用：展馆为空</span></label></div>
  <div class="group"><h2 id="l-order">订单推进</h2><div class="actions" aria-labelledby="l-order">
    <button class="p-btn" id="btn-ship" type="button">模拟商家发货</button>
    <button class="p-btn" id="btn-confirm" type="button">模拟自动确认收货</button>
    <button class="p-btn" id="btn-reset" type="button">从头开始</button></div>
    <p class="hint">先在展厅买一件，前两个按钮才会亮起。</p></div>
  <div class="group"><h2 id="l-claim">认领怎么试</h2><p class="hint">编号 0003，认领码 3303。输错会看到错误提示。</p></div>
</aside>"""


def build_prototype(face: str) -> None:
    css = face + read("tokens.css") + read("screens.css") + read("shell.css")
    html = f"""<!doctype html>
<html lang="zh-CN" data-theme="light" data-zcode-design>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>物相 可交互原型</title>
<style>
{css}
</style>
</head>
<body>
<div class="mobilebar"><button id="fab" type="button" aria-expanded="false" aria-controls="panel">演示控制</button></div>
<div class="shell">
  <div class="phone" id="app"></div>
{PANEL}
</div>
<div id="live" class="wx-vh" role="status" aria-live="polite"></div>
<script>
{read("data.js")}
</script>
<script>
{read("screens.js")}
</script>
<script>
{read("prototype.js")}
</script>
</body>
</html>
"""
    out = OUT / "物相-可交互原型.html"
    out.write_text(html, "utf-8")
    print(f"prototype: {out.name} ({out.stat().st_size // 1024} KB)")


def build_canvas(face: str) -> None:
    """Generate a project copy with the skill's canvas script, then fill in the three rows."""
    temp = HERE / "_canvas-template.html"
    if temp.exists():
        temp.unlink()
    subprocess.run(["node", str(SKILL / "scripts" / "adapt-canvas.mjs"), str(temp)], check=True)
    html = temp.read_text("utf-8")
    temp.unlink()

    strings = """const UI_STRINGS = {
    docTitle: '物相 无限画布',
    zoom: { zoomIn: '放大', zoomOut: '缩小', reset: '复位视图' },
    kbdHints: [['滚动', '平移'], ['Ctrl / ⌘ + 滚动', '缩放'], ['Ctrl / ⌘ + Z', '撤销移动']],
    sections: { context: '01 项目', designSystem: '02 设计规范', deliverables: '03 页面' },
  };"""
    html, n = re.subn(r"const UI_STRINGS = \{.*?\n  \};", lambda _m: strings, html, count=1, flags=re.S)
    assert n == 1, "UI_STRINGS anchor not found"

    start = html.index("  function initDemo() {")
    end = html.index("  initDemo();") + len("  initDemo();")
    project = read("canvas.js")
    # 模板要求保留 initDemo() 这个名字
    html = html[:start] + "  var rowOneWidth = 1400;\n" + project + "\n\n  initDemo();" + html[end:]

    view, n = re.subn(r"panX = r\.width \* 0\.04;\n\s*panY = r\.height \* 0\.04;",
                      "zoom = Math.min(1, (r.width - 96) / rowOneWidth);\n    panX = 48; panY = 32;", html, count=1)
    assert n == 1, "initial view anchor not found"
    html = view.replace('<html lang="en">', '<html lang="zh-CN" data-zcode-design>', 1)
    # 页面令牌和画布模板有一个同名的强调色变量。在画布文件里，令牌只挂在页面和我放进去的卡片内容上，
    # 不挂在 :root 上，这样不会改到画布外壳的颜色。
    tokens = read("tokens.css").replace(":root {", ".wx, .ds-card, .canvas-diagram {", 1).replace('[data-theme="dark"] {', '.wx[data-theme="dark"] {', 1)
    assert tokens.count(".wx, .ds-card, .canvas-diagram {") == 1 and tokens.count('.wx[data-theme="dark"] {') == 1, "token scope anchors"
    extra = face + tokens + read("screens.css") + read("canvas.css")
    html = html.replace("</style>", extra + "\n</style>", 1)
    # 页面模板和演示数据要先于画布脚本加载
    at = html.index("<script>")
    html = html[:at] + "<script>\n" + read("data.js") + "\n</script>\n<script>\n" + read("screens.js") + "\n</script>\n" + html[at:]
    out = OUT / "物相-无限画布.html"
    out.write_text(html, "utf-8")
    print(f"canvas: {out.name} ({out.stat().st_size // 1024} KB)")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    copy_images()
    text = all_text()
    face = font_face(text)
    build_prototype(face)
    if (HERE / "canvas.js").exists():
        build_canvas(face)


if __name__ == "__main__":
    main()
