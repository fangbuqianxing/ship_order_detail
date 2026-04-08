import { deepStrictEqual, equal, ok } from "node:assert/strict";
import test from "node:test";
import {
  buildDataSnapshot,
  getQuickPromiseDeadline,
  searchUsers,
  type SearchUsersRequest,
} from "./app-data";

const RAW_INPUT = [
  {
    seller_id: "seller-1",
    merged_buyer_remark: "顶层买家备注",
    merged_seller_remark: "顶层卖家备注",
    work_order_detail: [
      {
        order_id: "ORDER-001",
        order_time: 1710000000000,
        promise_last_ship_time: 1710086400000,
        buyer_remark: "买家备注-1",
        order_tag_list: ["CONSULT"],
        seller_remark: {
          seller_mark_note: "卖家备注-1",
        },
        user_info: {
          user_id: "user-1",
          nick_name: "阿青",
        },
        skus: [
          {
            sku_id: "SKU-1",
            sku_name: "商品一",
            sku_quantity: 2,
            sku_sold_price: 1790,
            after_sale_status_desc: "无售后",
          },
        ],
      },
      {
        order_id: "ORDER-002",
        order_time: 1710200000000,
        promise_last_ship_time: 1710250000000,
        order_tag_list: ["BANK_ASSET_CUSTODY"],
        user_info: {
          user_id: "user-1",
          nick_name: "青老板",
        },
        skus: [
          {
            sku_id: "SKU-2",
            sku_name: "商品二",
            sku_quantity: 1,
            sku_sold_price: 990,
            after_sale_status_desc: "无售后",
          },
        ],
      },
    ],
  },
  {
    seller_id: "seller-2",
    merged_buyer_remark: "备注乙",
    merged_seller_remark: "卖家备注乙",
    work_order_detail: [
      {
        order_id: "ORDER-003",
        order_time: 1710300000000,
        promise_last_ship_time: 1710330000000,
        buyer_remark: "",
        order_tag_list: ["CONSULT"],
        user_info: {
          user_id: "user-2",
          nick_name: "小羽",
        },
        skus: [
          {
            sku_id: "SKU-3",
            sku_name: "商品三",
            sku_quantity: 4,
            sku_sold_price: 2590,
            after_sale_status_desc: "处理中",
          },
        ],
      },
    ],
  },
];

test("buildDataSnapshot aggregates users, nick names, quantities, and remark fallbacks", () => {
  const snapshot = buildDataSnapshot(RAW_INPUT, 1710240000000);

  equal(snapshot.orders.length, 3);
  equal(snapshot.users.length, 2);
  equal(snapshot.totalSkuQuantity, 7);

  const userOne = snapshot.userMap.get("user-1");
  ok(userOne);
  equal(userOne.displayNickName, "青老板");
  deepStrictEqual(userOne.nickNames, ["阿青", "青老板"]);
  equal(userOne.totalOrderCount, 2);
  equal(userOne.totalSkuQuantity, 3);
  equal(userOne.totalAmount, 4570);
  equal(userOne.needShip, true);
  deepStrictEqual(userOne.mergedBuyerRemarks, ["顶层买家备注"]);
  deepStrictEqual(userOne.mergedSellerRemarks, ["顶层卖家备注"]);
  deepStrictEqual(userOne.priceSummary, [
    { price: 990, quantity: 1 },
    { price: 1790, quantity: 2 },
  ]);
  equal(userOne.orders[0].buyerRemark, "买家备注-1");
  equal(userOne.orders[0].sellerRemarkNote, "卖家备注-1");
  equal(userOne.orders[0].mergedBuyerRemark, "顶层买家备注");
  equal(userOne.orders[0].mergedSellerRemark, "顶层卖家备注");
  equal(userOne.orders[1].buyerRemark, "顶层买家备注");
  equal(userOne.orders[1].sellerRemarkNote, "顶层卖家备注");
});

test("searchUsers filters by nick name, sku, ship status, quick promise range, and sorting", () => {
  const snapshot = buildDataSnapshot(RAW_INPUT, 1710240000000);

  const byNickname = searchUsers(snapshot, {
    keywordNickName: "老板",
  });
  equal(byNickname.items.length, 1);
  equal(byNickname.items[0].userId, "user-1");
  equal(byNickname.items[0].totalAmount, 4570);

  const byNicknameFuzzy = searchUsers(snapshot, {
    keywordNickName: " 青 老 ",
  });
  equal(byNicknameFuzzy.items.length, 1);
  equal(byNicknameFuzzy.items[0].userId, "user-1");

  const bySku = searchUsers(snapshot, {
    skuId: "SKU-3",
  });
  equal(bySku.items.length, 1);
  equal(bySku.items[0].userId, "user-2");

  const shipOnly = searchUsers(snapshot, {
    needShip: "true",
  });
  equal(shipOnly.items.length, 1);
  equal(shipOnly.items[0].userId, "user-1");

  const promiseWindow = searchUsers(
    snapshot,
    {
      promiseQuickRange: "today",
    },
    1710240000000,
  );
  equal(promiseWindow.items.length, 1);
  equal(promiseWindow.items[0].userId, "user-1");

  const sorted = searchUsers(snapshot, {
    sortBy: "earliestOrderTime",
    sortOrder: "desc",
  });
  equal(sorted.items[0].userId, "user-2");
});

test("search summary uses ship sku quantity and buckets use total sku quantity", () => {
  const snapshot = buildDataSnapshot(RAW_INPUT, 1710240000000);
  const request = {
    orderId: "ORDER-00",
  } satisfies SearchUsersRequest;

  const result = searchUsers(snapshot, request);
  equal(result.summary.userCount, 2);
  equal(result.summary.shipUserCount, 1);
  equal(result.summary.shipSkuQuantity, 3);
  equal(result.summary.bucketGreaterThanThree, 1);
  equal(result.summary.bucketTwoToThree, 1);
  equal(result.summary.bucketEqualsOne, 0);
});

test("getQuickPromiseDeadline returns end-of-day deadlines in Beijing time", () => {
  const nowMs = Date.UTC(2026, 3, 7, 4, 0, 0, 0);
  equal(getQuickPromiseDeadline("today", nowMs), Date.UTC(2026, 3, 7, 15, 59, 59, 999));
  equal(getQuickPromiseDeadline("twoDays", nowMs), Date.UTC(2026, 3, 8, 15, 59, 59, 999));
  equal(getQuickPromiseDeadline("threeDays", nowMs), Date.UTC(2026, 3, 9, 15, 59, 59, 999));
});
