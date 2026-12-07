# Builds the self-contained mockup "物相-浅色美术馆-样稿.html".
# Usage: python -I build-mockup.py
# Product images come from ../miniprogram/images (demo placeholders) and are embedded as base64,
# so the output is a single file that can be sent on its own.
import base64
import pathlib

HERE = pathlib.Path(__file__).resolve().parent                      # design/
IMG_DIR = HERE.parent / "miniprogram" / "images"
FONT_CSS = HERE / "_cache" / "fonts" / "noto-serif-sc-400.css"
FONT_BASE = "https://registry.npmmirror.com/@fontsource/noto-serif-sc/5.3.1/files/"
OUT = HERE / "物相-浅色美术馆-样稿.html"

IMAGES = {
    "duo": "leaf-duo.jpg",
    "amber": "leaf-amber.jpg",
    "classic": "leaf-classic.jpg",
    "scoop": "tea-scoop.jpg",
    "weight": "paperweight.jpg",
    "incense": "incense.jpg",
    "grain": "grain-macro.jpg",
}


def data_uri(name: str) -> str:
    data = base64.b64encode((IMG_DIR / name).read_bytes()).decode("ascii")
    return f"data:image/jpeg;base64,{data}"


TEMPLATE = r"""<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>物相 · 浅色美术馆 样稿</title>
<style>
/*@@FONT_CSS@@*/
:root{
  --serif:"Noto Serif SC","Source Han Serif SC","Songti SC","STSong","SimSun",serif;
  --sans:"PingFang SC","HarmonyOS Sans SC","MiSans","Microsoft YaHei",-apple-system,"Segoe UI",sans-serif;
  --num:Georgia,"Palatino Linotype","Noto Serif SC",serif;
}
html[data-theme="light"]{
  --wall:#F4F1EA; --paper:#FBF9F4; --ink:#1E1A16; --ink2:#5A534A; --muted:#8E8679;
  --line:#DAD3C6; --line-strong:#BDB4A4; --accent:#8A2E20; --on-accent:#FBF9F4;
  --btn:#1E1A16; --on-btn:#FBF9F4;
  --desk:#E7E4DD; --desk-ink:#1E1A16; --desk-muted:#736C62;
  --tabbar:rgba(244,241,234,.95);
}
html[data-theme="dark"]{
  --wall:#100D0A; --paper:#171310; --ink:#E8DFD0; --ink2:#CFC3B0; --muted:#9B8F7D;
  --line:#2C251D; --line-strong:#4A4034; --accent:#C9A96A; --on-accent:#171310;
  --btn:#C9A96A; --on-btn:#171310;
  --desk:#070605; --desk-ink:#E8DFD0; --desk-muted:#8C8272;
  --tabbar:rgba(16,13,10,.95);
}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:var(--desk)}
body{font-family:var(--sans);color:var(--desk-ink);min-height:100vh;padding:26px 24px 40px;transition:background .3s,color .3s}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
img{display:block}

/* ---------- desktop chrome ---------- */
.topbar{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;max-width:1357px;margin:0 auto 24px}
.topbar h1{font:400 21px/1.3 var(--serif);letter-spacing:.12em}
.topbar p{font-size:12px;line-height:1.7;color:var(--desk-muted);margin-top:6px;letter-spacing:.04em}
.switch{display:flex;border:1px solid var(--desk-muted);border-radius:999px;padding:3px;flex:none}
.switch button{font-size:13px;line-height:1;padding:9px 16px;border-radius:999px;color:var(--desk-muted);letter-spacing:.08em}
.switch button[aria-pressed="true"]{background:var(--desk-ink);color:var(--desk)}
.board-wrap{max-width:1357px;margin:0 auto}
.board{display:flex;gap:56px;justify-content:center;align-items:flex-start;transform-origin:top center}
.item{width:415px}
.item figcaption{text-align:center;font-size:12px;letter-spacing:.1em;color:var(--desk-muted);margin-bottom:12px}
.item figcaption b{display:block;font:400 15px/1.4 var(--serif);letter-spacing:.16em;color:var(--desk-ink);margin-bottom:2px}
.note{max-width:1357px;margin:22px auto 0;text-align:center;font-size:12px;line-height:1.7;color:var(--desk-muted);letter-spacing:.04em}

/* ---------- phone ---------- */
.phone{position:relative;width:415px;height:852px;border-radius:58px;background:#0C0B0A;padding:20px;
  box-shadow:0 30px 60px rgba(0,0,0,.34),inset 0 0 0 1px rgba(255,255,255,.07)}
.screen{position:relative;width:375px;height:812px;border-radius:40px;overflow:hidden;background:var(--wall);color:var(--ink);transition:background .3s,color .3s}
.island{position:absolute;z-index:9;top:11px;left:50%;width:112px;height:32px;margin-left:-56px;border-radius:17px;background:#000;pointer-events:none}
.scroll{position:absolute;inset:0;overflow-y:auto;scrollbar-width:none;padding-bottom:104px}
.scroll::-webkit-scrollbar{display:none}
.status{position:relative;z-index:4;height:44px;display:flex;align-items:center;justify-content:space-between;padding:0 30px 0 32px;color:var(--ink);transition:color .3s}
.status.on-image{color:#F4EFE4}
.status time{font:600 15px/1 var(--sans);letter-spacing:.02em}
.status .si{display:inline-block;vertical-align:middle}
.status .si+.si{margin-left:6px}
.capsule{position:absolute;z-index:6;top:54px;right:14px;width:87px;height:32px;border-radius:16px;border:1px solid var(--line-strong);
  background:var(--paper);color:var(--ink);display:flex;align-items:center;justify-content:space-evenly;transition:background .3s,color .3s,border-color .3s}
.capsule.on-image{background:rgba(20,16,12,.42);border-color:rgba(244,239,228,.38);color:#F4EFE4}
.capsule .dots{font-size:15px;line-height:1;letter-spacing:1px;transform:translateY(-4px)}
.capsule .split{width:1px;height:18px;background:currentColor;opacity:.28}
.capsule .target{position:relative;width:15px;height:15px;border:1.5px solid currentColor;border-radius:50%}
.capsule .target::after{content:"";position:absolute;inset:3.2px;border-radius:50%;background:currentColor}
.back{position:absolute;z-index:6;top:54px;left:12px;width:32px;height:32px;border-radius:50%;background:rgba(20,16,12,.42);
  border:1px solid rgba(244,239,228,.38);color:#F4EFE4;display:grid;place-items:center}
.home-indicator{position:absolute;z-index:8;bottom:8px;left:50%;width:134px;height:5px;margin-left:-67px;border-radius:3px;background:var(--ink);opacity:.9;pointer-events:none;transition:background .3s}

/* ---------- home ---------- */
.masthead{padding:4px 20px 0}
.masthead h1{font:400 32px/1 var(--serif);letter-spacing:.34em}
.mast-sub{margin-top:12px;display:flex;align-items:center;justify-content:space-between;font-size:11px;line-height:1;letter-spacing:.26em;color:var(--muted)}
.seal{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:2px;background:var(--accent);color:var(--on-accent);
  font:400 12px/1 var(--serif);letter-spacing:.04em;padding-left:.04em;transition:background .3s,color .3s}
.sec-h{display:flex;align-items:center;gap:10px;margin:0 20px 12px;font:400 13px/1 var(--serif);letter-spacing:.26em;color:var(--ink)}
.sec-h em{font:400 11px/1 var(--sans);font-style:normal;letter-spacing:.06em;color:var(--muted)}
.sec-h i{flex:1;height:1px;background:var(--line)}
section{margin-top:34px}
.hero-fig{position:relative;margin:0 20px;aspect-ratio:1/.85;background:#0D0B09;border:1px solid var(--line)}
.hero-fig img{object-position:50% 58%}
.hero-fig img,.card img{width:100%;height:100%;object-fit:cover}
.tag-sale{position:absolute;top:12px;left:12px;padding:5px 8px 5px 11px;border:1px solid rgba(244,239,228,.3);background:rgba(20,16,12,.7);
  color:#F4EFE4;font-size:10px;line-height:1;letter-spacing:.22em}
.label{padding:16px 20px 0}
.no{font:400 11px/1 var(--num);letter-spacing:.22em;color:var(--muted)}
.label .title{margin-top:8px;font:400 24px/1.35 var(--serif);letter-spacing:.1em}
.label .meta{margin-top:6px;font-size:12px;line-height:1.6;letter-spacing:.1em;color:var(--ink2)}
.label .hl{margin-top:12px;font:400 13px/1.7 var(--serif);color:var(--ink2);letter-spacing:.04em}
.label .row{display:flex;align-items:baseline;justify-content:space-between;margin-top:14px}
.price{font:400 20px/1 var(--num);color:var(--accent);letter-spacing:.02em;transition:color .3s}
.cta{font:400 12px/1 var(--serif);letter-spacing:.22em;color:var(--ink)}
.rail{display:flex;gap:14px;overflow-x:auto;scrollbar-width:none;padding:0 20px 4px}
.rail::-webkit-scrollbar{display:none}
.card{position:relative;flex:0 0 148px}
.card img{outline:1px solid var(--line);outline-offset:-1px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:0 20px}
.grid .card{flex:none}
.card figcaption{margin-top:9px}
.card .t{margin-top:5px;font:400 14px/1.4 var(--serif);letter-spacing:.08em}
.card .price{display:block;margin-top:6px;font-size:13px}
.state{display:flex;align-items:center;gap:6px;margin-top:6px;font-size:10px;line-height:1;letter-spacing:.22em;color:var(--muted)}
.state::before{content:"";width:4px;height:4px;border-radius:50%;background:var(--accent)}
.stamp{position:absolute;right:10px;bottom:10px;display:grid;place-items:center;width:46px;height:46px;border:1.5px solid #D9B36A;color:#F0D9A4;
  font:400 14px/1 var(--serif);letter-spacing:.14em;padding-left:.14em;transform:rotate(-8deg);background:rgba(20,16,12,.42)}
.tabbar{position:absolute;z-index:7;left:0;right:0;bottom:0;height:84px;padding-top:9px;display:flex;background:var(--tabbar);
  border-top:1px solid var(--line);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
.tab{flex:1;display:grid;justify-items:center;gap:4px;font-size:10px;line-height:1;letter-spacing:.14em;color:var(--muted)}
.tab.on{color:var(--ink)}
.tab svg{width:23px;height:23px;stroke:currentColor;fill:none;stroke-width:1.3;stroke-linecap:round;stroke-linejoin:round}
.tab.on::after{content:"";width:3px;height:3px;border-radius:50%;background:var(--accent)}

/* ---------- detail ---------- */
.d-hero{position:relative;aspect-ratio:1/1;background:#0D0B09}
.d-hero img{width:100%;height:100%;object-fit:cover}
.d-hero .tag-sale{left:16px;top:106px}
.d-hero .stamp.big{right:18px;bottom:18px;width:66px;height:66px;font-size:19px;border-width:2px}
.thumbs{display:flex;gap:10px;padding:14px 20px 0}
.thumbs button{width:52px;height:52px;padding:2px;border:1px solid var(--line);overflow:hidden}
.thumbs button.on{border-color:var(--accent)}
.thumbs img{width:100%;height:100%;object-fit:cover}
.thumbs .zoom img{transform:scale(2.3);transform-origin:64% 38%}
.d-label{margin-top:18px;padding:16px 20px 0;border-top:1px solid var(--line);background:var(--paper);transition:background .3s}
.d-label h1{margin-top:8px;font:400 26px/1.35 var(--serif);letter-spacing:.1em}
.d-label .lead{margin-top:8px;font:400 14px/1.7 var(--serif);color:var(--ink2);letter-spacing:.04em}
.price-line{display:flex;align-items:baseline;gap:12px;margin-top:16px}
.price-line .price{font-size:24px}
.price-line .unit{font-size:11px;line-height:1.5;letter-spacing:.06em;color:var(--muted)}
.state-line{display:flex;align-items:center;gap:8px;margin-top:16px;font-size:12px;line-height:1.5;letter-spacing:.14em;color:var(--ink2)}
.state-line::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--accent);flex:none}
.spec{display:grid;grid-template-columns:56px 1fr;row-gap:10px;margin-top:20px;padding:16px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line);
  font-size:13px;line-height:1.6}
.spec dt{letter-spacing:.26em;color:var(--muted)}
.spec dd{letter-spacing:.03em}
.d-h{margin-top:28px;font:400 14px/1 var(--serif);letter-spacing:.3em}
.story{margin-top:12px;padding-bottom:8px;font:400 14px/1.95 var(--serif);color:var(--ink2);letter-spacing:.03em;text-align:justify}
.buybar{position:absolute;z-index:7;left:0;right:0;bottom:0;display:flex;gap:12px;padding:12px 16px 34px;background:var(--wall);border-top:1px solid var(--line);transition:background .3s}
.share{flex:none;width:48px;height:48px;border-radius:50%;border:1px solid var(--line-strong);display:grid;place-items:center}
.share svg{width:20px;height:20px;stroke:currentColor;fill:none;stroke-width:1.3;stroke-linecap:round;stroke-linejoin:round}
.buy{flex:1;height:48px;border-radius:3px;background:var(--btn);color:var(--on-btn);font:400 15px/1 var(--serif);letter-spacing:.32em;padding-left:.32em}
.buy.off{background:none;border:1px solid var(--line-strong);color:var(--muted)}
</style>
</head>
<body>

<div class="topbar">
  <div>
    <h1>物相 · 浅色美术馆</h1>
    <p>首页与作品详情样稿。右上角可以切到暗厅，对比同一套版式。</p>
  </div>
  <div class="switch" role="group" aria-label="风格切换">
    <button type="button" data-theme="light" aria-pressed="true">浅色美术馆</button>
    <button type="button" data-theme="dark" aria-pressed="false">暗厅</button>
  </div>
</div>

<div class="board-wrap" id="boardWrap">
<div class="board" id="board">

<!-- 1. 首页 -->
<figure class="item">
  <figcaption><b>首页</b>公共展厅</figcaption>
  <div class="phone"><div class="screen">
    <div class="island"></div>
    <div class="scroll">
      __STATUS__
      <div class="capsule"><span class="dots">•••</span><span class="split"></span><span class="target"></span></div>
      <header class="masthead">
        <h1>物相</h1>
        <p class="mast-sub"><span>数字展馆 · 一物一相 · 一件一档</span><span class="seal">物相</span></p>
      </header>

      <section>
        <h2 class="sec-h"><span>镇馆之作</span><i></i></h2>
        <figure class="hero-fig">
          <img src="@@IMG_duo@@" alt="叶形杯垫 · 双色">
          <span class="tag-sale">在售</span>
        </figure>
        <div class="label">
          <p class="no">No. 0007</p>
          <h3 class="title">叶形杯垫 · 双色</h3>
          <p class="meta">大红酸枝 · 整料开片 · 2026</p>
          <p class="hl">红金双色，分界如山水自然流淌</p>
          <div class="row"><span class="price">¥168</span><span class="cta">查看作品 →</span></div>
        </div>
      </section>

      <section>
        <h2 class="sec-h"><span>在售精选</span><em>3 件</em><i></i></h2>
        <div class="rail">
          <figure class="card"><img src="@@IMG_amber@@" alt=""><figcaption><p class="no">No. 0008</p><p class="t">叶形杯垫 · 流金</p><span class="price">¥148</span></figcaption></figure>
          <figure class="card"><img src="@@IMG_weight@@" alt=""><figcaption><p class="no">No. 0003</p><p class="t">镇纸 · 听山</p><span class="price">¥188</span></figcaption></figure>
          <figure class="card"><img src="@@IMG_scoop@@" alt=""><figcaption><p class="no">No. 0005</p><p class="t">茶则 · 一叶</p><span class="price">¥128</span></figcaption></figure>
        </div>
      </section>

      <section>
        <h2 class="sec-h"><span>已入藏</span><em>2 件</em><i></i></h2>
        <div class="grid">
          <figure class="card"><img src="@@IMG_classic@@" alt=""><span class="stamp">入藏</span><figcaption><p class="no">No. 0001</p><p class="t">叶形杯垫 · 经典</p><p class="state">已入藏</p></figcaption></figure>
          <figure class="card"><img src="@@IMG_incense@@" alt=""><span class="stamp">入藏</span><figcaption><p class="no">No. 0006</p><p class="t">香插 · 圆</p><p class="state">已入藏</p></figcaption></figure>
        </div>
      </section>
    </div>
    <nav class="tabbar">
      <a class="tab on"><svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15"/><circle cx="12" cy="11" r="2.6"/></svg><span>展厅</span></a>
      <a class="tab"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="6.5" height="6.5"/><rect x="13.5" y="4" width="6.5" height="6.5"/><rect x="4" y="13.5" width="6.5" height="6.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5"/></svg><span>我的展馆</span></a>
      <a class="tab"><svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.4"/><path d="M5 19.5c1.2-3.6 3.9-5.4 7-5.4s5.8 1.8 7 5.4"/></svg><span>我的</span></a>
    </nav>
    <div class="home-indicator"></div>
  </div></div>
</figure>

<!-- 2. 作品详情 · 在售 -->
<figure class="item">
  <figcaption><b>作品详情</b>在售</figcaption>
  <div class="phone"><div class="screen">
    <div class="island"></div>
    <div class="scroll">
      __STATUS_ON_IMAGE__
      <div class="capsule on-image"><span class="dots">•••</span><span class="split"></span><span class="target"></span></div>
      <button class="back" type="button" aria-label="返回"><svg width="17" height="17" viewBox="0 0 17 17" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 3.5 5.5 8.5l5 5"/></svg></button>
      <figure class="d-hero"><img id="heroSale" src="@@IMG_duo@@" alt="叶形杯垫 · 双色"><span class="tag-sale">在售 · 仅此一件</span></figure>
      <div class="thumbs" data-hero="heroSale">
        <button type="button" class="on"><img src="@@IMG_duo@@" alt=""></button>
        <button type="button"><img src="@@IMG_grain@@" alt=""></button>
        <button type="button" class="zoom"><img src="@@IMG_duo@@" alt=""></button>
      </div>
      <div class="d-label">
        <p class="no">No. 0007</p>
        <h1>叶形杯垫 · 双色</h1>
        <p class="lead">红金双色，分界如山水自然流淌</p>
        <p class="price-line"><span class="price">¥168</span><span class="unit">确认收货后<br>自动收入你的展馆</span></p>
        <dl class="spec">
          <dt>木种</dt><dd>大红酸枝</dd>
          <dt>工艺</dt><dd>整料开片，手工修形，蜂蜡三遍</dd>
          <dt>尺寸</dt><dd>11.2 × 8.6 × 0.9 cm · 68 g</dd>
          <dt>入档</dt><dd>2026.10.12 · 叶系列</dd>
        </dl>
        <h2 class="d-h">关于这件</h2>
        <p class="story">同一块料里，芯材的深红与边材的金黄在一枚叶子上相遇。双色不是拼出来的，是木头自己长出来的。保留这道分界，就是保留它独一无二的样子。</p>
      </div>
    </div>
    <div class="buybar">
      <button class="share" type="button" aria-label="分享"><svg viewBox="0 0 24 24"><path d="M12 15V4.5"/><path d="m8 8 4-3.5L16 8"/><path d="M5.5 13v6.5h13V13"/></svg></button>
      <button class="buy" type="button">购买此件</button>
    </div>
    <div class="home-indicator"></div>
  </div></div>
</figure>

<!-- 3. 作品详情 · 已入藏 -->
<figure class="item">
  <figcaption><b>作品详情</b>已入藏</figcaption>
  <div class="phone"><div class="screen">
    <div class="island"></div>
    <div class="scroll">
      __STATUS_ON_IMAGE__
      <div class="capsule on-image"><span class="dots">•••</span><span class="split"></span><span class="target"></span></div>
      <button class="back" type="button" aria-label="返回"><svg width="17" height="17" viewBox="0 0 17 17" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 3.5 5.5 8.5l5 5"/></svg></button>
      <figure class="d-hero"><img src="@@IMG_classic@@" alt="叶形杯垫 · 经典"><span class="stamp big">入藏</span></figure>
      <div class="thumbs">
        <button type="button" class="on"><img src="@@IMG_classic@@" alt=""></button>
        <button type="button"><img src="@@IMG_grain@@" alt=""></button>
        <button type="button" class="zoom"><img src="@@IMG_classic@@" alt=""></button>
      </div>
      <div class="d-label">
        <p class="no">No. 0001</p>
        <h1>叶形杯垫 · 经典</h1>
        <p class="lead">叶脉清晰，色泽沉稳</p>
        <p class="state-line">已被收藏 · 2026 年入藏</p>
        <dl class="spec">
          <dt>木种</dt><dd>大红酸枝</dd>
          <dt>工艺</dt><dd>整料开片，叶脉浅雕，蜂蜡两遍</dd>
          <dt>尺寸</dt><dd>11.0 × 8.4 × 0.9 cm · 65 g</dd>
          <dt>入档</dt><dd>2026.09.28 · 叶系列</dd>
        </dl>
        <h2 class="d-h">关于这件</h2>
        <p class="story">叶形取自秋日落叶，边缘手工修出自然的起伏，放在茶席上，像一片不愿离开的叶子。</p>
      </div>
    </div>
    <div class="buybar">
      <button class="share" type="button" aria-label="分享"><svg viewBox="0 0 24 24"><path d="M12 15V4.5"/><path d="m8 8 4-3.5L16 8"/><path d="M5.5 13v6.5h13V13"/></svg></button>
      <button class="buy off" type="button">已被收藏</button>
    </div>
    <div class="home-indicator"></div>
  </div></div>
</figure>

</div>
</div>

<p class="note">图片是演示占位图，文案、价格与件数都是示意。手机画面可以上下滚动。</p>

<script>
(function () {
  var root = document.documentElement;
  var buttons = document.querySelectorAll('.switch button');
  buttons.forEach(function (b) {
    b.addEventListener('click', function () {
      root.setAttribute('data-theme', b.getAttribute('data-theme'));
      buttons.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
    });
  });

  var board = document.getElementById('board');
  var wrap = document.getElementById('boardWrap');
  function fit() {
    var natural = 1357;
    var avail = document.documentElement.clientWidth - 48;
    var s = Math.min(1, avail / natural);
    board.style.transform = s < 1 ? 'scale(' + s + ')' : '';
    wrap.style.height = s < 1 ? (board.offsetHeight * s + 'px') : '';
  }
  window.addEventListener('resize', fit);
  if (window.ResizeObserver) { new ResizeObserver(fit).observe(document.documentElement); }
  window.addEventListener('load', fit);
  fit();

  document.querySelectorAll('.thumbs[data-hero]').forEach(function (group) {
    var hero = document.getElementById(group.getAttribute('data-hero'));
    group.querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () {
        group.querySelectorAll('button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        hero.src = b.querySelector('img').getAttribute('src');
      });
    });
  });
})();
</script>
</body>
</html>
"""

STATUS = """<div class="status"><time>9:41</time><span>
<svg class="si" width="17" height="11" viewBox="0 0 17 11" fill="currentColor"><rect y="7" width="3" height="4" rx=".8"/><rect x="4.5" y="5" width="3" height="6" rx=".8"/><rect x="9" y="2.5" width="3" height="8.5" rx=".8"/><rect x="13.5" width="3" height="11" rx=".8"/></svg>
<svg class="si" width="16" height="11" viewBox="0 0 16 11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M1.5 3.8a9.3 9.3 0 0 1 13 0"/><path d="M4.2 6.6a5.4 5.4 0 0 1 7.6 0"/><circle cx="8" cy="9.6" r="1.1" fill="currentColor" stroke="none"/></svg>
<svg class="si" width="25" height="11" viewBox="0 0 25 11" fill="none"><rect x=".5" y=".5" width="21" height="10" rx="2.5" stroke="currentColor" opacity=".45"/><rect x="2" y="2" width="18" height="7" rx="1.4" fill="currentColor"/><path d="M23 3.8v3.4a1.8 1.8 0 0 0 0-3.4z" fill="currentColor" opacity=".45"/></svg>
</span></div>"""


def main() -> None:
    font_css = FONT_CSS.read_text("utf-8").replace("url(./files/", "url(" + FONT_BASE + "files/")
    html = TEMPLATE.replace("/*@@FONT_CSS@@*/", font_css)
    html = html.replace("__STATUS__", STATUS).replace("__STATUS_ON_IMAGE__", STATUS.replace('class="status"', 'class="status on-image"'))
    for key, name in IMAGES.items():
        html = html.replace("@@IMG_" + key + "@@", data_uri(name))
    OUT.write_text(html, "utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
