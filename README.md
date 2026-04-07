# 项目说明

本项目用于将订单 JSON 数据聚合为用户级汇总记录，输出可直接用于前端展示或生成可打印 PDF。

输入要求：
- JSON 数组。
- 数组元素为“工单对象”，包含 `merged_buyer_remark`、`merged_seller_remark`、`work_order_detail[]`。
- 兼容示例数据的顶层结构：`[{ work_orders: [...] }]`，会自动展开为工单数组。

输出结果：
- 数组，按 `totalSkuQuantity` 从大到小排序。
- 字段：`userId`、`sellerId`、`nickName`、`remarks`、`needShip`、`promiseLastShipTimeFormatted`、`totalSkuQuantity`、`orderIds`、`prices`。

关键规则：
- 同一 `user_id` 合并为一条记录。
- “是否需要发货”满足任一订单即可。
- `promiseLastShipTimeFormatted` 取最早承诺发货时间，按北京时间 `YYYY-MM-DD HH:mm` 输出。
- `prices` 收集用户下所有 SKU 的 `sku_sold_price`，按原始遍历顺序输出。
- 留言按订单顺序拼接，保留空行占位（如 `买家：` / `卖家：`）。

使用方式：
- `npm i`
- `npm run dev -- data.json`
- JSON 默认输出到 `output/output.json`

本地 Web 工作台：
- 启动：`npm run web`
- 默认地址：`http://127.0.0.1:8888`
- 如果 `8888` 被占用，服务会自动切换到一个空闲端口，并在终端打印实际访问地址
- 页面支持：
  - 用户列表搜索 / 排序
  - 用户详情页与 `eva:` 深链
  - 半自动采集更新按钮
  - 导出全量 PDF
  - 更新时间与更新状态展示

生成 PDF：
- `npm run dev -- data.json --pdf`
- 输出文件默认：`output/output-YYYYMMDD-HHmmss.pdf`
- 自定义路径：`npm run dev -- data.json --pdf --out output/output.pdf`
- PDF 中的昵称会带深链，点击后跳转到 `eva:?type=createChat&customerId=<userId>&sellerId=<sellerId>`

半自动采集：
- 运行 `npm run capture -- --pdf`
- 如果本机 `9222` 端口上还没有 Chrome 调试服务，脚本会自动尝试启动 Chrome，并打开待打单页面。
- 自动启动时会使用独立的 Chrome 调试目录，而不是直接复用你日常使用的默认 Chrome 配置。这是为了兼容新版 Chrome 对 `--remote-debugging-port` 的限制。
- 第一次使用这个独立调试目录时，可能需要在新开的 Chrome 窗口里重新登录一次；后续运行会复用这份登录态。
- 脚本会被动监听页面的真实接口响应，你手动点击分页即可。
- 原始工单会实时写入 `data.json`，采集完成后自动复用现有整理/PDF 流程。
- 自定义参数：
  - `npm run capture -- --data-out output/raw.json`
  - `npm run capture -- --browser-url http://127.0.0.1:9333`
  - `npm run capture -- --chrome-path \"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome\"`
  - `npm run capture -- --user-data-dir ~/.ship-order-detail/chrome-debug-profile`
  - `npm run capture -- --pdf --pdf-out output/orders.pdf`
