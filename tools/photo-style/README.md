# 商品图风格试验（photo-style）

两轮商品图试验，共用 `ark.js`（方舟接口、读钥匙、调用日志）。零依赖，Node 18 以上（用内置 `fetch`），缩图用 macOS 自带的 `sips`，抠图用 macOS 自带的 Vision（`cutout.swift`，第一次跑用 `swiftc` 编到临时目录）。所有原片、结果、日志都在仓库外，密钥只在内存里用，不打印、不落盘。

| 脚本 | 做什么 | 原片 | 结果 |
|---|---|---|---|
| `run.js` | 第一轮：4 张场景照 × 2 版生成式编辑 | `~/Documents/物相-原片样本/样本-0n.jpg` | `~/Documents/物相-原片样本/输出/` |
| `coaster.js` | 第二轮：四件龟背竹杯垫正反面，主体保全版 + 生成式对照 | `~/Documents/物相-原片样本/杯垫/四件-正面.jpg`、`四件-反面.jpg` | `~/Documents/物相-原片样本/杯垫/输出/` |

## 第一轮：生成式编辑能保住什么（run.js）

```sh
node tools/photo-style/run.js                              # 4 张 × 2 版全跑
node tools/photo-style/run.js --only 01-A                  # 只跑一张一版
node tools/photo-style/run.js --model doubao-seedream-5-0-pro-260628 --only 01-A  # 指定模型试一发
node tools/photo-style/run.js --gap 150                    # 两次调用之间隔 150 秒
```

不给 `--model` 就用 `输出/调用日志.json` 里最近一次成功的正式图的那个模型；日志里没有就用 `ark.js` 里 `MODELS` 排队第一个。日志里 `compare: true` 的是对照图（换模型之前出的，文件名带模型后缀），不算正式结果，对比页里单独一行。重跑会跳过已经成功出图的（文件在、日志里有 ok），只补缺的和重试失败的。

**结论（2026-12-24）**：背景、光线、构图统一得很好，但木纹图样是重画的，光照造成的明暗差会被抹平或固化成材质色——只能当展示图，不能当验货依据。所以第二轮的主路换成主体保全。

### 两版指令

- **A 版（最保真）**：只换背景和光线——纯黑背景、单一顶部光源；视角、朝向、画面里的位置和大小保持原片。出图 1152×1536（3:4），压到长边 1080。
- **B 版（最统一）**：在 A 的基础上 45° 俯拍、主体居中、占画面约 70%、正方形。出图 1536×1536，压到 1080×1080。
- 两版都写明：木纹走向、双色分界、雕刻刀痕、边缘、磨损、颜色、光泽、表面细节完全保留，不美化、不增减细节、不补全被挡住的部分。

## 第二轮：四件杯垫商品图（coaster.js）

```sh
node tools/photo-style/coaster.js                 # 全跑：抠图合成（甲）+ 8 次生成（乙）+ 对比页
node tools/photo-style/coaster.js --no-gen        # 只做甲路，不调方舟
node tools/photo-style/coaster.js --only 3-正面    # 只处理这一面（写 3、件3、3-正面、件3-正面都行）
node tools/photo-style/coaster.js --force         # 甲路重做（默认已有的跳过；乙路看日志里有 ok 就跳过）
swiftc -O tools/photo-style/cutout.swift -o /tmp/cutout   # 单独编抠图工具，看下面的子命令
```

输出到 `~/Documents/物相-原片样本/杯垫/输出/`：`件N-正面-原片.jpg`（紧致裁切）、`件N-正面-保全.jpg`（甲）、`件N-正面-生成.jpg`（乙），反面同理，都是长边 1080 的 JPEG；`对比.html` 每件一块、正面一行反面一行、三列（原片裁切 / 保全 / 生成），每格下面带主体放大；`调用日志.json` 只记乙路；中间产物（rgba、mask、挖缝调试图、统计）在 `工作区/`。

### 配对表

件按正面照里的位置读序编号，反面照按同样位置配对——owner 2026-12-26 定「不需要匹配正反面，上传时由商家保证是同一件」，所以没按木色分界去对。

| 件 | 正面照位置（紧致框 x, y, 宽, 高） | 反面照位置 |
|---|---|---|
| 件1 | 左上（495, 345, 560, 580） | 左上（545, 345, 580, 550） |
| 件2 | 右上（1065, 435, 600, 610） | 右上（1095, 475, 620, 620） |
| 件3 | 左下（295, 925, 640, 640） | 左下（265, 865, 690, 690） |
| 件4 | 右下（945, 1025, 660, 710） | 右下（885, 1055, 690, 710） |

框和每面的擦除多边形都在 `coaster.js` 的 `PIECES` 里。

### 甲路：主体保全（正式方案，本地不出网）

1. **抠主体**：`cutout mask` 用 Vision `VNGenerateForegroundInstanceMaskRequest` 取最大实例，输出 rgba（按 mask 外接框裁）和 mask。Vision 给的是实心剪影，缝里透出的托盘和杯垫同色，**镂空全部被填死**，所以它只负责外轮廓。
2. **擦托盘**：Vision 会把贴着背光侧的托盘和影子一起圈进来。`cutout grid` 在 rgba 上画 50px 网格量坐标，`cutout erase` 按多边形擦，坐标写在 `PIECES[].erase`。靠原片对照，分清托盘 / 侧壁（厚度约 10mm，背光侧看着是一条深红带，是主体的，留）。
3. **挖缝**：`cutout carve` 把镂空挖开。阳光从左上 45° 来，10mm 厚的杯垫缝里（15–25px 宽）底面全在影子里（亮度 5–25），缝里那条亮边是杯垫自己的内侧壁，要留。做法：按亮度找暗核 → 开运算去噪 → 连通块按面积和高度筛（剔掉红木半边那条细长的深色纹带）→ 排除轮廓 6px 内和斜面阴影带（从轮廓往里 BFS 只走暗像素，深度 ≤45px）→ 在亮度上限和 Sobel 边缘屏障内生长。参数 `CARVE = [核亮度 65, 开运算 4, 最小面积 150, 最大高度占比 0.45, 生长上限 100, 边缘 40]`，`件N-面-cut-debug.jpg` 里品红是挖掉的、绿是种子。**八面的缝和椭圆孔都挖开了**（每面 9–21 块、8.7k–35k px），背光侧靠近阴影带的两三条缝只挖开一半。
4. **合成**：`cutout compose` 放到 #0a0a0a 黑底，主体居中占 70%，视角朝向不动；校光只有三样——按原片左上角灰地面的均值做 75% 白平衡（增益夹在 0.9–1.1）、高光软压缩（>215 的压一半）、上下 0.94–1.06 的柔光梯度；再加一层高斯模糊的淡影。主体像素不改结构、不重画。

### 乙路：生成式对照（方舟 Seedream 5.0-pro）

输入是甲路同一套紧致裁切（`件N-面-原片.jpg`），1536×1536 出图压到 1080，`watermark=false`。指令只要求换纯黑背景、单一顶部光源、去掉托盘和影子、不旋转不重新构图，木纹 / 分界 / 刀痕 / 边缘 / 磨损 / 颜色 / 光泽全部保留、不美化不补全。模型钉 `doubao-seedream-5-0-pro-260628`（5.5 上一轮开通当天一半 404，这轮不碰）。总调用上限 12 次（8 张 + 4 次重试余量）。

### 两条路的差别

| | 甲 · 保全 | 乙 · 生成 |
|---|---|---|
| 主体像素 | 原片像素，只是放黑底上 | 模型重画，木纹图样和颜色层次会变 |
| 镂空 | 要靠 carve 挖，背光侧的缝可能只开一半 | 模型自己决定，可能补全或变形 |
| 外轮廓残留 | Vision 圈进来的托盘要手擦，每面 0–4 个多边形 | 基本没有 |
| 视角 | 原片的斜视角，侧壁和厚度都还在 | 可能被「摆正」 |
| 出网 | 不出网，零成本 | 每张一次调用 |
| 能否当验货依据 | 能 | 不能 |

**owner 2026-12-27 定：小程序商品图用乙路的 8 张生成版，保全版不用，脚本留着。AI 标识不加。**

### AI 标识副本（可选，默认关闭）

`node tools/photo-style/coaster.js --label` 用 `label.swift` 给 8 张生成版各出一份右下角带半透明「AI 生成」小字的副本 `件N-面-生成-标识.jpg`（1080 下字高 22px、四边留 24px、淡黑投影，主体居中占 70% 所以不挡主体），原图不动。公开发布的 AI 生成图按《人工智能生成合成内容标识办法》要带标识，这份是备着的；owner 定了不加，`publish.js` 默认就用原始生成版，`--labeled` 才用副本。

### 发布进小程序（publish.js）

第二步才真跑（等协调者发话）。走微信开发者工具的自动化端口，连上后在模拟器的小程序上下文里调 `wx.cloud`——开发者工具登录的是主理人的号，openid 在各云函数的 `ADMIN_OPENIDS` 里，商家接口权限能过。

```sh
# 一次性：automator 的包放仓库外（~/.wuxiang 重启不丢）
mkdir -p ~/.wuxiang/automator && cd ~/.wuxiang/automator && npm init -y && npm i miniprogram-automator
# 开发者工具：已登录，设置 → 安全设置 里打开服务端口

node tools/photo-style/publish.js --dry-run        # 只验链路：写临时文件 → 传一张 pieces/_probe.jpg → 删掉，不碰数据库
node tools/photo-style/publish.js                 # 不带 --dry-run 也不带 --yes，只打印计划
node tools/photo-style/publish.js --yes           # 上传 8 张到 pieces/件N-正面|反面.jpg + createPiece 建 4 件（不上架）
node tools/photo-style/publish.js --yes --remove-old 0001,0003 --force   # 先删旧作品（删前 listPieces 记现状），再上传建新
```

- 件按位置编号（左上 1、右上 2、左下 3、右下 4），名称「龟背竹杯垫 · 单色红 / 双色黄红 / 双色红黄 / 单色橙」，系列 `s-guibeizhu`，材质沿用系列里现有作品的 `materialId`（没有就从材质库按「大红酸枝」找，再没有只传名称），价格不填、`onSale` false，owner 之后在编辑页补。`highlight` 是 `createPiece` 的必填项，填了一句中性的。
- 删旧作品走 `claimAdmin` 的 `remove`（见 `miniprogram/README.md`「交易规则」的动作表），`--force` 才会删有主人 / 认领 / 订单 / 已售的；不加 force 这些会被拒，日志里看得到。
- 结果写到 `输出/发布日志.json`：fileID、新建的编号、删掉的旧 id。
- **坑**：`miniProgram.evaluate` 的函数靠 `toString()` 传给模拟器，开发者工具只按第一行解析——`=>` 后面直接换行的箭头函数会变成没有函数体，返回 `undefined`、什么都不执行、也不报错。函数体一律写成 `=> {` 同行起头的花括号式。
- 第二步之前要先部署带 `remove` 的 `claimAdmin`（dry-run 不需要）。

### cutout.swift 子命令

```sh
cutout mask   <jpg> <x> <y> <w> <h> <prefix>        # Vision 抠图 → <prefix>-rgba.png、-mask.png，打印 box / fgPixels / holePixels
cutout erase  <rgba> <out.png> "<x,y x,y …>" …      # 每个参数一个多边形（左上角原点），填透明
cutout carve  <rgba> <out.png> ["x,y x,y" 或 -] [核亮度 开运算 最小面积 最大高度占比 生长上限 边缘]  # 挖缝，出 -debug.jpg
cutout grid   <rgba> <out.jpg> ["<poly>" …]          # 50px 网格 + 100px 标号，量擦除坐标用，透明处是深灰
cutout gray   <jpg> <x> <y> <w> <h>                  # 区域均值 RGB，白平衡参照
cutout compose <rgba> <out.jpg> [边长] [占比] [r g b 增益] [黑底亮度]
```

rembg 备选：`rembg_mask.py`（仓库外的 venv `~/.wuxiang/rembg-venv`，`~/.wuxiang/rembg-venv/bin/python tools/photo-style/rembg_mask.py <jpg> <x> <y> <w> <h> <prefix>`，模型 isnet-general-use 缓存在 `~/.rembg/models/`）。在件2-正面上试过一次：轮廓发软、把影子算进主体、缝也填死，比 Vision 差，只留作没有 macOS 时的备选。

`label.swift`（加「AI 生成」小字）：`label <输入.jpg> <输出.jpg> [文字=AI 生成] [字高=22] [透明度=0.6]`，字高按 1080 边长算、别的尺寸等比；`coaster.js --label` 会批量跑。

## 接口与限额（ark.js，两个脚本共用）

- `POST https://ark.cn-beijing.volces.com/api/v3/images/generations`（2026-12 查的方舟「图片生成 API」）。`run.js` 里模型按保真优先排队：`doubao-seedream-5-5-261028` → `doubao-seedream-5-0-pro-260628` → `doubao-seedream-5-0-flash-260915` → `doubao-seedream-4-0-20260415`；账号没开通的返回 `404 ModelNotOpen`，脚本整个停下，换下一个再试。`coaster.js` 钉死 5.0-pro。
- `image` 传原片的 data URL；`size` 传精确像素，5.5 总像素须在 [1280×720, 2880×2880]，5.0 系列 [1280×720, 2048×2048×1.1025]，4.0 到 4096×4096；`response_format=b64_json`、`watermark=false`（默认会在右下角打「AI 生成」）；`output_format=jpeg`（4.0 不支持这个参数，脚本会略过，它只出 jpeg）。
- 调用上限按各自的 `输出/调用日志.json` 累计（`run.js` 16 次，`coaster.js` 12 次），未开通的 404 也记；遇 `ModelNotOpen`、401/403、欠费一类错误整个停下，不重试（2026-12-24 这天 5.5 刚开通后前十几分钟会偶发 `ModelNotOpen`，报错里 `%s` 没填充，隔几分钟重试同一个请求能过；是方舟那边的问题，脚本不自动重试是为了别把钱烧在真没开通的模型上）。
- 第一轮对比页每张一行三列（原片 / A / B），下面各放一块主体放大裁切，裁切坐标在 `run.js` 的 `SAMPLES[].crop` 里按张手写。
