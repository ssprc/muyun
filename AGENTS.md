# 物相小程序：给 AI 助手的项目说明

这个文件给在这个仓库里工作的 AI 助手看，ZCode 每次会话会自动加载。技术细节写在下面两份文档里，这里不重复。

## 先读这两份

- `miniprogram/README.md`：页面、交易规则、本地演示、云端部署、支付接入。
- `数据库设计.md`：8 个集合的字段、索引、图片存储路径、订单状态、建库步骤。

## 项目是什么

物相是独立红木小件品牌，一物一相，一件一档。小程序是带交易的数字展馆。

- 商品分「系列 → 单件」，每件独一份。在小程序里买的，确认收货后自动入藏；线下买的凭档案卡上的编号和认领码认领。
- 四个标签页：首页、商品、展馆、我的。另有商家工作台，只对主理人显示。
- 现在是本地演示模式（`miniprogram/utils/config.js` 里 `USE_MOCK = true`），没有部署到云端，支付没有用真实商户号测过。

## 怎么协作

- 用中文交流。负责人是团队里的开发，也自己做件，技术细节可以直接讲。
- 做两件事：功能梳理，界面和开发。运营、流量、获客不主动提；负责人自己问到时正面回答。
- 小程序做不做已经定了，不再讨论值不值得，按负责人给的结构往下做。
- 一步一步来。负责人说某处粗糙时，先问清楚想要的结构，再动手，不要自己发挥去打磨。
- 部署云函数、上传代码、花钱、打开微信开发者工具的服务端口，先问再做。
- 改完代码、提交代码之前，跑一遍下面的自查。结果如实报告，没验证的说没验证。

## 自查

在仓库根目录运行：

```bash
node tools/check.js          # 静态检查，再用微信开发者工具自带的编译器编译
node tools/test-mock.js      # 本地后端：下单、付款、认领、收藏、地址簿
node tools/test-pages.js     # 每个页面脚本的流程
node tools/preview/build.js  # 生成浏览器预览，不需要开发者工具
```

`tools/check.js` 在 Windows 和 Mac 上都会去找开发者工具。装在默认位置以外时，用环境变量 `WX_DEVTOOLS_RESOURCES` 指到它的 resources 目录。

## 不进 git 的东西

`小程序注册相关信息/` 里有代码上传密钥和营业执照。不提交，不打包外发。

## 目录

| 目录 | 内容 |
|---|---|
| `miniprogram/` | 小程序，主要的交付物 |
| `tools/` | 自查脚本和浏览器预览器 |
| `design/` | 原型稿的源文件，成品在 `原型/` |
| `原型/` | 可交互原型和无限画布 |
| `design-system/` | 设计规范 |
| `app/` | 早期的网页版，已被小程序取代 |
| `artifacts/` | 早期版本的备份压缩包 |

重建原型稿要用的字体和 fontTools 放在 `design/_cache/`。它们可以重新下载，所以不进 git。重建之前先放回去：`_cache/fonts/NotoSerifSC-400.ttf`（Noto Serif SC，来自 npm 包 `@expo-google-fonts/noto-serif-sc`），再执行 `python -m pip install --target design/_cache/pytools fonttools brotli`。路径写在 `design/wuxiang/build-config.json` 里，按 `design/` 目录算。
