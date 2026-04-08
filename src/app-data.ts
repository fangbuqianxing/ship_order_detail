type RawInputItem = {
  merged_buyer_remark?: string;
  merged_seller_remark?: string;
  seller_id?: string;
  work_order_detail?: RawWorkOrderDetail[];
};

type RawWorkOrderDetail = {
  order_id?: string;
  order_time?: number;
  promise_last_ship_time?: number;
  buyer_remark?: string;
  order_tag_list?: string[];
  seller_remark?: {
    seller_mark_note?: string;
  };
  user_info?: {
    nick_name?: string;
    user_id?: string;
  };
  skus?: RawSku[];
};

type RawSku = {
  sku_id?: string;
  sku_name?: string;
  sku_quantity?: number;
  sku_sold_price?: number;
  after_sale_status_desc?: string;
};

type TopLevelItem = {
  work_orders?: RawInputItem[];
};

export type OrderSku = {
  skuId: string;
  skuName: string;
  quantity: number;
  soldPrice: number;
  afterSaleStatusDesc: string;
};

export type PriceSummaryItem = {
  price: number;
  quantity: number;
};

export type OrderRecord = {
  userId: string;
  sellerId: string;
  nickName: string;
  orderId: string;
  orderTime: number | null;
  promiseLastShipTime: number | null;
  consult: boolean;
  needShip: boolean;
  mergedBuyerRemark: string;
  mergedSellerRemark: string;
  buyerRemark: string;
  sellerRemarkNote: string;
  skus: OrderSku[];
  totalSkuQuantity: number;
};

export type UserAggregate = {
  userId: string;
  sellerId: string;
  nickNames: string[];
  displayNickName: string;
  needShip: boolean;
  earliestPromiseLastShipTime: number | null;
  earliestOrderTime: number | null;
  mergedBuyerRemarks: string[];
  mergedSellerRemarks: string[];
  priceSummary: PriceSummaryItem[];
  totalAmount: number;
  totalOrderCount: number;
  totalSkuQuantity: number;
  orders: OrderRecord[];
};

export type DataSnapshot = {
  rawInput: unknown;
  orders: OrderRecord[];
  users: UserAggregate[];
  userMap: Map<string, UserAggregate>;
  totalSkuQuantity: number;
};

export type SearchUsersRequest = {
  keywordNickName?: string;
  orderId?: string;
  skuId?: string;
  needShip?: "all" | "true" | "false";
  orderTimeStart?: number | null;
  orderTimeEnd?: number | null;
  promiseStart?: number | null;
  promiseEnd?: number | null;
  promiseQuickRange?: "" | "today" | "twoDays" | "threeDays";
  sortBy?: "totalSkuQuantity" | "earliestPromiseLastShipTime" | "earliestOrderTime";
  sortOrder?: "asc" | "desc";
};

export type SearchSummary = {
  userCount: number;
  shipUserCount: number;
  shipSkuQuantity: number;
  bucketGreaterThanThree: number;
  bucketTwoToThree: number;
  bucketEqualsOne: number;
};

export type UserListItem = {
  userId: string;
  sellerId: string;
  displayNickName: string;
  nickNames: string[];
  aliasCount: number;
  needShip: boolean;
  totalOrderCount: number;
  matchedOrderCount: number;
  totalSkuQuantity: number;
  totalAmount: number;
  priceSummary: PriceSummaryItem[];
  earliestPromiseLastShipTime: number | null;
  earliestOrderTime: number | null;
  matchedOrderIds: string[];
};

export type SearchUsersResult = {
  summary: SearchSummary;
  items: UserListItem[];
};

type MutableUserAggregate = {
  userId: string;
  sellerId: string;
  nickNames: string[];
  nickNameSet: Set<string>;
  displayNickName: string;
  displayNickNameOrderTime: number;
  needShip: boolean;
  earliestPromiseLastShipTime: number | null;
  earliestOrderTime: number | null;
  mergedBuyerRemarks: string[];
  mergedBuyerRemarkSet: Set<string>;
  mergedSellerRemarks: string[];
  mergedSellerRemarkSet: Set<string>;
  priceSummary: PriceSummaryItem[];
  totalAmount: number;
  totalSkuQuantity: number;
  orders: OrderRecord[];
};

const MS = 1000;
const MINUTE = 60 * MS;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ONE_DAY = DAY;
const BEIJING_OFFSET = 8 * HOUR;

function normalizeInput(input: unknown): RawInputItem[] {
  if (!Array.isArray(input)) {
    throw new Error("Input must be a JSON array.");
  }

  const hasWorkOrders = input.some((item) => Array.isArray((item as TopLevelItem)?.work_orders));
  if (!hasWorkOrders) return input as RawInputItem[];

  const output: RawInputItem[] = [];
  for (const item of input as TopLevelItem[]) {
    const workOrders = Array.isArray(item?.work_orders) ? item.work_orders : [];
    for (const workOrder of workOrders) {
      output.push(workOrder);
    }
  }
  return output;
}

function sanitizeText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function sanitizeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function calcOrderSkuQuantity(skus: RawWorkOrderDetail["skus"]): number {
  if (!Array.isArray(skus)) return 0;
  let total = 0;
  for (const sku of skus) {
    const quantity = typeof sku?.sku_quantity === "number" && Number.isFinite(sku.sku_quantity) ? sku.sku_quantity : 0;
    total += quantity;
  }
  return total;
}

function normalizeSkus(skus: RawWorkOrderDetail["skus"]): OrderSku[] {
  if (!Array.isArray(skus)) return [];
  return skus.map((sku) => ({
    skuId: sanitizeText(sku?.sku_id),
    skuName: sanitizeText(sku?.sku_name),
    quantity: typeof sku?.sku_quantity === "number" && Number.isFinite(sku.sku_quantity) ? sku.sku_quantity : 0,
    soldPrice: typeof sku?.sku_sold_price === "number" && Number.isFinite(sku.sku_sold_price) ? sku.sku_sold_price : 0,
    afterSaleStatusDesc: sanitizeText(sku?.after_sale_status_desc),
  }));
}

function buildPriceSummaryItems(skus: OrderSku[]): PriceSummaryItem[] {
  const summary = new Map<number, number>();
  for (const sku of skus) {
    if (!Number.isFinite(sku.soldPrice)) continue;
    summary.set(sku.soldPrice, (summary.get(sku.soldPrice) ?? 0) + sku.quantity);
  }

  return [...summary.entries()]
    .map(([price, quantity]) => ({ price, quantity }))
    .sort((left, right) => left.price - right.price);
}

function mergePriceSummary(target: PriceSummaryItem[], incoming: PriceSummaryItem[]): void {
  for (const item of incoming) {
    const existing = target.find((targetItem) => targetItem.price === item.price);
    if (existing) {
      existing.quantity += item.quantity;
      continue;
    }
    target.push({ ...item });
  }
  target.sort((left, right) => left.price - right.price);
}

function calcTotalAmount(priceSummary: PriceSummaryItem[]): number {
  let total = 0;
  for (const item of priceSummary) {
    total += item.price * item.quantity;
  }
  return total;
}

export function isOrderNeedShip(order: { order_tag_list?: string[]; promise_last_ship_time?: number }, nowMs: number): boolean {
  if (!order.order_tag_list?.includes("CONSULT")) return true;

  const promiseLastShipTime = order.promise_last_ship_time;
  if (typeof promiseLastShipTime !== "number" || !Number.isFinite(promiseLastShipTime)) return true;

  return promiseLastShipTime - nowMs < ONE_DAY;
}

function compareOrders(left: OrderRecord, right: OrderRecord): number {
  const promiseDiff = compareNullableNumbers(left.promiseLastShipTime, right.promiseLastShipTime, "asc");
  if (promiseDiff !== 0) return promiseDiff;

  const orderDiff = compareNullableNumbers(left.orderTime, right.orderTime, "asc");
  if (orderDiff !== 0) return orderDiff;

  return left.orderId.localeCompare(right.orderId);
}

export function buildDataSnapshot(rawInput: unknown, nowMs: number = Date.now()): DataSnapshot {
  const input = normalizeInput(rawInput);
  const orders: OrderRecord[] = [];
  const userMap = new Map<string, MutableUserAggregate>();
  let totalSkuQuantity = 0;

  let sequence = 0;
  for (const rawItem of input) {
    const sellerId = sanitizeText(rawItem?.seller_id);
    const mergedBuyerRemark = sanitizeText(rawItem?.merged_buyer_remark);
    const mergedSellerRemark = sanitizeText(rawItem?.merged_seller_remark);
    const details = Array.isArray(rawItem?.work_order_detail) ? rawItem.work_order_detail : [];

    for (const detail of details) {
      const userId = sanitizeText(detail?.user_info?.user_id);
      if (!userId) continue;

      const nickName = sanitizeText(detail?.user_info?.nick_name);
      const orderTime = sanitizeNumber(detail?.order_time);
      const promiseLastShipTime = sanitizeNumber(detail?.promise_last_ship_time);
      const skus = normalizeSkus(detail?.skus);
      const orderPriceSummary = buildPriceSummaryItems(skus);
      const order: OrderRecord = {
        userId,
        sellerId,
        nickName,
        orderId: sanitizeText(detail?.order_id),
        orderTime,
        promiseLastShipTime,
        consult: Array.isArray(detail?.order_tag_list) ? detail.order_tag_list.includes("CONSULT") : false,
        needShip: isOrderNeedShip(detail, nowMs),
        mergedBuyerRemark,
        mergedSellerRemark,
        buyerRemark: sanitizeText(detail?.buyer_remark) || mergedBuyerRemark,
        sellerRemarkNote: sanitizeText(detail?.seller_remark?.seller_mark_note) || mergedSellerRemark,
        skus,
        totalSkuQuantity: calcOrderSkuQuantity(detail?.skus),
      };
      orders.push(order);
      totalSkuQuantity += order.totalSkuQuantity;

      let user = userMap.get(userId);
      if (!user) {
        user = {
          userId,
          sellerId,
          nickNames: [],
          nickNameSet: new Set<string>(),
          displayNickName: nickName,
          displayNickNameOrderTime: Number.NEGATIVE_INFINITY,
          needShip: false,
          earliestPromiseLastShipTime: null,
          earliestOrderTime: null,
          mergedBuyerRemarks: [],
          mergedBuyerRemarkSet: new Set<string>(),
          mergedSellerRemarks: [],
          mergedSellerRemarkSet: new Set<string>(),
          priceSummary: [],
          totalAmount: 0,
          totalSkuQuantity: 0,
          orders: [],
        };
        userMap.set(userId, user);
      }

      if (!user.sellerId && sellerId) user.sellerId = sellerId;
      if (nickName && !user.nickNameSet.has(nickName)) {
        user.nickNameSet.add(nickName);
        user.nickNames.push(nickName);
      }

      const nickNameOrderTime = orderTime ?? sequence;
      if (nickName && nickNameOrderTime >= user.displayNickNameOrderTime) {
        user.displayNickName = nickName;
        user.displayNickNameOrderTime = nickNameOrderTime;
      } else if (!user.displayNickName && nickName) {
        user.displayNickName = nickName;
      }

      user.needShip = user.needShip || order.needShip;
      user.totalSkuQuantity += order.totalSkuQuantity;
      user.orders.push(order);
      if (mergedBuyerRemark && !user.mergedBuyerRemarkSet.has(mergedBuyerRemark)) {
        user.mergedBuyerRemarkSet.add(mergedBuyerRemark);
        user.mergedBuyerRemarks.push(mergedBuyerRemark);
      }
      if (mergedSellerRemark && !user.mergedSellerRemarkSet.has(mergedSellerRemark)) {
        user.mergedSellerRemarkSet.add(mergedSellerRemark);
        user.mergedSellerRemarks.push(mergedSellerRemark);
      }
      mergePriceSummary(user.priceSummary, orderPriceSummary);
      user.totalAmount += calcTotalAmount(orderPriceSummary);

      if (promiseLastShipTime !== null) {
        if (user.earliestPromiseLastShipTime === null || promiseLastShipTime < user.earliestPromiseLastShipTime) {
          user.earliestPromiseLastShipTime = promiseLastShipTime;
        }
      }

      if (orderTime !== null) {
        if (user.earliestOrderTime === null || orderTime < user.earliestOrderTime) {
          user.earliestOrderTime = orderTime;
        }
      }

      sequence += 1;
    }
  }

  const finalizedUsers = [...userMap.values()]
    .map<UserAggregate>((user) => ({
      userId: user.userId,
      sellerId: user.sellerId,
      nickNames: user.nickNames.slice(),
      displayNickName: user.displayNickName || user.nickNames[0] || user.userId,
      needShip: user.needShip,
      earliestPromiseLastShipTime: user.earliestPromiseLastShipTime,
      earliestOrderTime: user.earliestOrderTime,
      mergedBuyerRemarks: user.mergedBuyerRemarks.slice(),
      mergedSellerRemarks: user.mergedSellerRemarks.slice(),
      priceSummary: user.priceSummary.map((item) => ({ ...item })),
      totalAmount: user.totalAmount,
      totalOrderCount: user.orders.length,
      totalSkuQuantity: user.totalSkuQuantity,
      orders: user.orders.slice().sort(compareOrders),
    }))
    .sort((left, right) => left.displayNickName.localeCompare(right.displayNickName, "zh-Hans-CN"));

  const finalizedMap = new Map<string, UserAggregate>();
  for (const user of finalizedUsers) {
    finalizedMap.set(user.userId, user);
  }

  return {
    rawInput,
    orders,
    users: finalizedUsers,
    userMap: finalizedMap,
    totalSkuQuantity,
  };
}

export function toBeijingTimestamp(value: string | undefined | null, endOfDay: boolean): number | null {
  if (!value) return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  const dateTimeMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (dateTimeMatch) {
    const [, year, month, day, hour, minute] = dateTimeMatch;
    return Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour) - 8,
      Number(minute),
      0,
      endOfDay ? 999 : 0,
    );
  }

  const dateMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateMatch) return null;

  const [, year, month, day] = dateMatch;
  const hour = endOfDay ? 15 : -8;
  const minute = endOfDay ? 59 : 0;
  const second = endOfDay ? 59 : 0;
  const millisecond = endOfDay ? 999 : 0;
  return Date.UTC(Number(year), Number(month) - 1, Number(day), hour, minute, second, millisecond);
}

function getEndOfBeijingDay(nowMs: number, dayOffset: number): number {
  const beijingDate = new Date(nowMs + BEIJING_OFFSET);
  const year = beijingDate.getUTCFullYear();
  const month = beijingDate.getUTCMonth();
  const day = beijingDate.getUTCDate();
  return Date.UTC(year, month, day + dayOffset, 15, 59, 59, 999);
}

export function getQuickPromiseDeadline(range: SearchUsersRequest["promiseQuickRange"], nowMs: number): number | null {
  if (!range) return null;
  if (range === "today") return getEndOfBeijingDay(nowMs, 0);
  if (range === "twoDays") return getEndOfBeijingDay(nowMs, 1);
  if (range === "threeDays") return getEndOfBeijingDay(nowMs, 2);
  return null;
}

function includesText(value: string, query: string): boolean {
  return value.toLowerCase().includes(query.toLowerCase());
}

function normalizeNickNameSearchText(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

function includesNickName(value: string, query: string): boolean {
  const normalizedQuery = normalizeNickNameSearchText(query);
  if (!normalizedQuery) return true;
  return normalizeNickNameSearchText(value).includes(normalizedQuery);
}

function matchesTimeRange(value: number | null, start: number | null | undefined, end: number | null | undefined): boolean {
  if (start == null && end == null) return true;
  if (value == null) return false;
  if (start != null && value < start) return false;
  if (end != null && value > end) return false;
  return true;
}

function compareNullableNumbers(left: number | null, right: number | null, sortOrder: "asc" | "desc"): number {
  if (left == null && right == null) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  return sortOrder === "asc" ? left - right : right - left;
}

function compareUserListItems(
  left: UserListItem,
  right: UserListItem,
  sortBy: NonNullable<SearchUsersRequest["sortBy"]>,
  sortOrder: NonNullable<SearchUsersRequest["sortOrder"]>,
): number {
  if (sortBy === "earliestPromiseLastShipTime") {
    const diff = compareNullableNumbers(left.earliestPromiseLastShipTime, right.earliestPromiseLastShipTime, sortOrder);
    if (diff !== 0) return diff;
  } else if (sortBy === "earliestOrderTime") {
    const diff = compareNullableNumbers(left.earliestOrderTime, right.earliestOrderTime, sortOrder);
    if (diff !== 0) return diff;
  } else {
    const diff = right.totalSkuQuantity - left.totalSkuQuantity;
    if (diff !== 0) return diff;
  }

  const qtyDiff = right.totalSkuQuantity - left.totalSkuQuantity;
  if (qtyDiff !== 0) return qtyDiff;

  const promiseDiff = compareNullableNumbers(left.earliestPromiseLastShipTime, right.earliestPromiseLastShipTime, "asc");
  if (promiseDiff !== 0) return promiseDiff;

  return left.displayNickName.localeCompare(right.displayNickName, "zh-Hans-CN");
}

export function searchUsers(
  snapshot: DataSnapshot,
  input: SearchUsersRequest = {},
  nowMs: number = Date.now(),
): SearchUsersResult {
  const keywordNickName = sanitizeText(input.keywordNickName).trim();
  const orderId = sanitizeText(input.orderId).trim();
  const skuId = sanitizeText(input.skuId).trim();
  const needShip = input.needShip ?? "all";
  const quickPromiseDeadline = getQuickPromiseDeadline(input.promiseQuickRange, nowMs);
  const sortBy = input.sortBy ?? "totalSkuQuantity";
  const sortOrder = sortBy === "totalSkuQuantity" ? "desc" : input.sortOrder ?? "asc";

  const matchedOrders = snapshot.orders.filter((order) => {
    const user = snapshot.userMap.get(order.userId);
    if (!user) return false;

    if (keywordNickName) {
      const nickMatched = user.nickNames.some((nickName) => includesNickName(nickName, keywordNickName));
      if (!nickMatched) return false;
    }

    if (orderId && !includesText(order.orderId, orderId)) return false;

    if (skuId) {
      const skuMatched = order.skus.some((sku) => includesText(sku.skuId, skuId));
      if (!skuMatched) return false;
    }

    if (needShip === "true" && !order.needShip) return false;
    if (needShip === "false" && order.needShip) return false;

    if (!matchesTimeRange(order.orderTime, input.orderTimeStart, input.orderTimeEnd)) return false;
    if (!matchesTimeRange(order.promiseLastShipTime, input.promiseStart, input.promiseEnd)) return false;

    if (quickPromiseDeadline != null) {
      if (order.promiseLastShipTime == null || order.promiseLastShipTime > quickPromiseDeadline) return false;
    }

    return true;
  });

  const matchedUsers = new Map<string, { user: UserAggregate; matchedOrders: OrderRecord[] }>();
  for (const order of matchedOrders) {
    const user = snapshot.userMap.get(order.userId);
    if (!user) continue;

    const existing = matchedUsers.get(order.userId);
    if (existing) {
      existing.matchedOrders.push(order);
      continue;
    }

    matchedUsers.set(order.userId, {
      user,
      matchedOrders: [order],
    });
  }

  const items = [...matchedUsers.values()]
    .map<UserListItem>(({ user, matchedOrders }) => ({
      userId: user.userId,
      sellerId: user.sellerId,
      displayNickName: user.displayNickName,
      nickNames: user.nickNames.slice(),
      aliasCount: Math.max(user.nickNames.length - 1, 0),
      needShip: user.needShip,
      totalOrderCount: user.totalOrderCount,
      matchedOrderCount: matchedOrders.length,
      totalSkuQuantity: user.totalSkuQuantity,
      totalAmount: user.totalAmount,
      priceSummary: user.priceSummary.map((item) => ({ ...item })),
      earliestPromiseLastShipTime: user.earliestPromiseLastShipTime,
      earliestOrderTime: user.earliestOrderTime,
      matchedOrderIds: matchedOrders.map((order) => order.orderId),
    }))
    .sort((left, right) => compareUserListItems(left, right, sortBy, sortOrder));

  let bucketGreaterThanThree = 0;
  let bucketTwoToThree = 0;
  let bucketEqualsOne = 0;
  let shipSkuQuantity = 0;
  for (const item of items) {
    if (item.needShip) {
      shipSkuQuantity += item.totalSkuQuantity;
    }

    if (item.totalSkuQuantity > 3) {
      bucketGreaterThanThree += 1;
    } else if (item.totalSkuQuantity > 1) {
      bucketTwoToThree += 1;
    } else {
      bucketEqualsOne += 1;
    }
  }

  return {
    summary: {
      userCount: items.length,
      shipUserCount: items.filter((item) => item.needShip).length,
      shipSkuQuantity,
      bucketGreaterThanThree,
      bucketTwoToThree,
      bucketEqualsOne,
    },
    items,
  };
}

export function getUserDetail(snapshot: DataSnapshot, userId: string): UserAggregate | null {
  return snapshot.userMap.get(userId) ?? null;
}

export function formatBeijingDateTime(timestamp: number | null): string {
  if (timestamp == null) return "-";
  const date = new Date(timestamp + BEIJING_OFFSET);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hour = String(date.getUTCHours()).padStart(2, "0");
  const minute = String(date.getUTCMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hour}:${minute}`;
}
