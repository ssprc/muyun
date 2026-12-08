# 物相 小程序（微信小程序 + 云开发）

一物一相，一件一档。商品分「系列 → 单件」两级，每件作品都是独一件，可以直接下单，确认收货后自动入藏；线下买的凭档案卡上的编号和认领码认领。

数据库、页面结构和建库步骤见项目根目录的 **[数据库设计.md](../数据库设计.md)**。

四个标签页：**首页 · 商品 · 展馆 · 我的**。界面有两套风格：浅色美术馆（默认）和暗厅，在「我的 → 界面风格」切换。

## 架构

- 前台：原生小程序（WXML / WXSS / JS），无框架、无 npm 依赖。买家身份 = 微信 openid，无需注册登录。
- 数据访问：页面只调 `utils/api.js` 的 `call(接口名, 参数)`；本地演示和云端用同一组接口、同样的返回结构。
- 云端接口：`cloudfunctions/` 下 28 个云函数，所有数据读写都经过云函数，前端不直查数据库。
- 云端数据：`series`、`pieces`、`banners`、`users`、`addresses`、`favorites`、`orders`、`counters` 八个集合。照片存云存储。
- 商家权限：主理人 openid 白名单，在云函数里校验，买家调不了商家接口。

## 页面

| 页面 | 路径 | 说明 |
|---|---|---|
| 首页 | pages/home/home | 标签页。轮播图（左右滑）+ 在售作品卡片 |
| 商品 | pages/shop/shop | 标签页。系列列表：封面、在售件数、价格区间 |
| 展馆 | pages/pavilion/pavilion | 标签页。我入藏的作品，认领入口 |
| 我的 | pages/profile/profile | 标签页。头像昵称手机号、订单四个状态、商品收藏、收货地址、联系客服 |
| 系列 | pages/series/series | 器型介绍 + 这个系列下的所有单件 |
| 作品详情 | pages/detail/detail | 单件的图片、档案、物语；收藏、分享、购买；同系列其他作品 |
| 我的订单 | pages/orders/orders | 全部 / 待付款 / 待发货 / 待收货 / 已完成 |
| 商品收藏 | pages/favorites/favorites | 收藏过的单件 |
| 收货地址 | pages/address/list、pages/address/edit | 地址簿：新增、编辑、删除、设默认；下单时选一个 |
| 个人资料 | pages/settings/profile | 换头像、改昵称、绑定手机号 |
| 确认订单 | pages/checkout/checkout | 选地址、提交订单、支付弹层 |
| 订单详情 | pages/order/order | 待付款 / 待发货 / 待收货 / 已完成 / 已关闭 |
| 入藏 | pages/claimed/claimed | 入藏成功 |
| 认领藏品 | pages/claim/claim | 编号 + 认领码，或扫码 |
| 商家 · 订单 | pages/work/orders/orders | 待发货 / 待收货 / 已完成 / 待退款，发货和填单号 |
| 商家 · 作品 | pages/work/pieces/pieces | 全部作品的状态，点进去编辑档案 |
| 商家 · 档案 | pages/work/new/new | 新建或编辑：选系列、传最多 9 张图、定价、上架 |

## 交易规则

- 每件作品只有一个。**下单不占作品，付款成功才占**：微信支付回调（`payCallback`）里用条件更新锁作品，两个人同时付款只有一个成功，另一个关单等待退款。
- 没锁上作品的那一单是 `closed`，带 `refundDue`：买家在订单里看到「待退款」，商家在「订单 → 待退款」页签里看到它。退款接口还没接，现在要去微信支付商户平台按订单号退。
- 未付款订单保留 15 分钟，超时自动关闭。发货后 10 天自动确认收货并入藏。
- 作品的四种状态由数据推算，不单独存：`claimed` 已入藏 → `sold` 已售出待发货 → `sale` 在售 → `pendingClaim` 线下已售等待认领。
- 在小程序里买的，确认收货后自动入藏，不需要认领码。
- 价格在数据里以「分」为单位（`priceFen`：16800 = ¥168），页面用 `utils/format.js` 的 `yuan()` 显示。

## 本地演示（当前模式）

`utils/config.js` 里 `USE_MOCK = true`，不需要开通云开发，用微信开发者工具打开本目录就能跑。

- 数据存在小程序本地 Storage（键 `wuxiang.mock.v3`）。当前用户既是买家，也是商家，一条手机上能走完整条流程：买 → 商家工作台发货 → 我的订单里确认收货 → 入藏。
- 支付是模拟的：点「确认支付」等约 1 秒就算付成功。
- 演示内容：4 个系列、6 件作品（3 件在售）、3 张轮播图、1 个收货地址、1 件收藏、3 笔订单（待付款、超时关闭、付款后作品被占而待退款，各 1 笔）。
- 认领演示凭证：编号 `0003`，认领码 `3303`。
- 长按首页左上角的招牌，可以把演示数据恢复成初始状态。
- 预览器里绑定手机号直接记一个号码；真机上走微信的手机号验证。

## 云端部署

1. `utils/config.js`：`USE_MOCK` 改为 `false`，`CLOUD_ENV` 改成实际的云环境 ID。
2. 按《数据库设计.md》第六节建 8 个集合和索引，权限都选「所有用户不可读写」。
3. 导入种子数据：云开发控制台 → 数据库 → 选中集合 → 导入 `cloud/seed/` 下对应的文件（JSON Lines）。`banners.json` 里的 `linkId` 和 `image` 是占位符，导入后改成真实的系列 id、作品 id 和图片 fileID；`pieces.json` 里的图片也是占位符。
4. 部署云函数：`cloudfunctions/` 下 28 个目录，逐个右键「上传并部署：云端安装依赖」。
5. 配置主理人 openid：
   - 临时把 `cloudfunctions/adminCheck/index.js` 里 `// openid: OPENID,` 的注释放开，重新部署；
   - 进入「我的」页（会调用 adminCheck），在云开发控制台「云函数 → adminCheck → 日志」里看到自己的 openid；
   - 把 openid 填进 `adminCheck`、`getPiece`、`listPieces`、`createPiece`、`updatePiece`、`revokeClaim`、`listOrders`、`shipOrder` 八个函数顶部的 `ADMIN_OPENIDS`，重新部署，并把注释放回去。
6. 商家入口在「我的」页底部，只对主理人显示。

## 接入支付（云调用微信支付）

代码已经写好（`payOrder`、`payCallback` 两个云函数和 `utils/pay.js`），但没有用真实商户号测试过。开通步骤：

1. 小程序绑定微信支付商户号（商户平台 → 产品中心 → AppID 账号管理）。
2. 云开发控制台 → 设置 → 全局设置，开通微信支付，添加商户号。商户号的超级管理员要在「微信支付商家助手」里确认授权给「1800008281 小程序云开发」这个服务商账号；另外在商户平台「我的授权产品」里确认 JSAPI 和 API 退款权限。
3. 把商户号填进 `cloudfunctions/payOrder/index.js` 的 `SUB_MCH_ID`，重新部署。
4. 用真实订单走一遍：下单 → 支付 → 看 `payCallback` 日志里订单变成 `toShip`。

**类目限制**：官方规定珠宝玉石、3C 数码、盲盒、服饰内衣、海淘、美妆、酒类、家用电器、玩具、箱包皮具、鞋靴、运动户外这些类目**不能用**云调用支付，要改走「工作流接入微信支付」。现在选的类目是「商家自营 → 工艺品」，不在这个名单里。

**发货信息**：小程序「发货信息管理服务」还没接。自建支付的小程序发货后要把快递信息录入微信，否则订单款项不能结算。`shipOrder` 里留了 TODO。

## 用户资料相关

- 头像昵称用微信的「头像昵称填写」能力：`open-type="chooseAvatar"` 的按钮 + `type="nickname"` 的输入框，用户点了才存。
- 手机号用「手机号快速验证」按钮：要求已认证的非个人主体；每个小程序有 1000 次免费额度，之后每次成功 0.03 元。云函数 `bindPhone` 的 `config.json` 里声明了 `phonenumber.getPhoneNumber` 权限，部署时勾选。
- 上架前在后台「用户隐私保护指引」里声明收集：头像昵称、手机号、收货地址。

## 自查

在项目根目录运行：

```bash
node tools/check.js            # 静态检查：语法、标签配对、事件函数、require 路径、图片，并用开发者工具自带的编译器编译 WXML 和 WXSS
node tools/test-mock.js        # 本地后端的订单、认领、收藏、地址簿逻辑
node tools/test-pages.js       # 每个页面脚本的流程
node tools/preview/build.js    # 生成浏览器预览（tools/preview/out），不需要开发者工具
```

预览器的用法见 `tools/preview/README.md`。

## 注意

- 种子照片是 AI 生成的占位图（包内 `images/`，带「AI生成」标识）。正式使用时在商家端上传实拍图，会按《数据库设计.md》第四节的路径存到云存储。
- 标题字体用系统自带的宋体（iOS 的 Songti SC）。安卓机型没有统一的宋体，会回落到各自的默认衬线或黑体。
- 图标用 SVG 遮罩实现，颜色跟随文字。如果某些机型上图标不显示，改成 `<image>` 加 data URI 的方案。
- 系列和轮播图目前没有管理页面，先在云开发控制台直接改数据。
