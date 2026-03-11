# 项目说明

本项目用于将订单 JSON 数据聚合为用户级汇总记录，输出可直接用于前端展示或后续生成可打印 PDF（PDF 部分等待后续需求）。

输入要求：
- JSON 数组。
- 数组元素为“工单对象”，包含 `merged_buyer_remark`、`merged_seller_remark`、`work_order_detail[]`。
- 兼容示例数据的顶层结构：`[{ work_orders: [...] }]`，会自动展开为工单数组。

输出结果：
- 数组，按 `totalSkuQuantity` 从大到小排序。
- 字段：`nickName`、`buyerRemarks`、`sellerRemarks`、`needShip`、`promiseLastShipTimeFormatted`、`totalSkuQuantity`、`orderIds`、`prices`。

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

生成 PDF：
- `npm run dev -- data.json --pdf`
- 输出文件默认：`output/output-YYYYMMDD-HHmmss.pdf`
- 自定义路径：`npm run dev -- data.json --pdf --out output/output.pdf`
