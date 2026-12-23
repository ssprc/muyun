# 商品图风格试验（photo-style）

拿 4 张场景照试火山方舟 Seedream 的生成式编辑，看杯垫的木纹和颜色能不能保住、能统一到什么程度。零依赖，Node 18 以上（用内置 `fetch`），缩图用 macOS 自带的 `sips`。

```sh
node tools/photo-style/run.js            # 4 张 × 2 版全跑
node tools/photo-style/run.js --only 01-A  # 只跑一张一版
```

## 文件都在仓库外

| 东西 | 位置 |
|---|---|
| 密钥（一行） | `~/.wuxiang/ark-api-key` |
| 原片 `样本-01.jpg` … `样本-04.jpg`（1500×2000） | `~/Documents/物相-原片样本/` |
| 结果 `样本-0n-A.jpg`、`样本-0n-B.jpg`、`对比.html`、`调用日志.json` | `~/Documents/物相-原片样本/输出/` |

密钥只在内存里用，不打印、不落盘。重跑会跳过已经成功出图的（文件在、日志里有 ok），只补缺的和重试失败的。

## 两版指令

- **A 版（最保真）**：只换背景和光线——纯黑背景、单一顶部光源；视角、朝向、画面里的位置和大小保持原片。出图 1152×1536（3:4），压到长边 1080。
- **B 版（最统一）**：在 A 的基础上 45° 俯拍、主体居中、占画面约 70%、正方形。出图 1536×1536，压到 1080×1080。
- 两版都写明：木纹走向、双色分界、雕刻刀痕、边缘、磨损、颜色、光泽、表面细节完全保留，不美化、不增减细节、不补全被挡住的部分。

## 接口与限额

- `POST https://ark.cn-beijing.volces.com/api/v3/images/generations`，模型 `doubao-seedream-5-5-261028`（Seedream 5.5，2026-12 查的方舟「图片生成 API」）。模型要在方舟控制台先开通，否则返回 `404 ModelNotOpen`。
- `image` 传原片的 data URL；`size` 传精确像素，总像素须在 [1280×720, 2880×2880]；`output_format=jpeg`、`response_format=b64_json`、`watermark=false`（默认会在右下角打「AI 生成」）。
- 总调用上限 16 次，按 `输出/调用日志.json` 累计；遇 `ModelNotOpen`、401/403、欠费一类错误整个停下，不重试。
- 对比页每张一行三列（原片 / A / B），下面各放一块主体放大裁切，裁切坐标在 `run.js` 的 `SAMPLES[].crop` 里按张手写。
