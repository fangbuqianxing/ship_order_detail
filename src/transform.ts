/* eslint-disable @typescript-eslint/no-explicit-any */

type InputItem = {
  merged_buyer_remark?: string;
  merged_seller_remark?: string;
  seller_id?: string;
  work_order_detail?: WorkOrderDetail[];
};

type WorkOrderDetail = {
  order_id?: string;
  paid_time?: number;
  promise_last_ship_time?: number;
  user_info?: {
    user_id?: string;
    nick_name?: string;
  };
  skus?: Array<{
    sku_quantity?: number;
    sku_sold_price?: number;
  }>;
  order_tag_list?: string[];
};

type TopLevelItem = {
  work_orders?: InputItem[];
};

export type OutputItem = {
  userId: string;
  sellerId: string;
  nickName: string;
  remarks: string[];
  needShip: boolean;
  promiseLastShipTimeFormatted: string;
  totalSkuQuantity: number;
  orderIds: string[];
  prices: OutputPrice[];
};

export type OutputPrice = {
  price: number;
  quantity: number;
};

type UserAgg = {
  userId: string;
  sellerId: string;
  nickName: string;
  needShip: boolean;
  earliestPromiseLastShipTime: number | null;
  orderIds: string[];
  totalSkuQuantity: number;
  prices: OutputPrice[];
  remarkPairs: Array<{ buyer: string; seller: string }>;
};

const MS = 1000;
const MIN = 60 * MS;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const ONE_DAY = 1 * DAY;

function formatBeijing(tsMs: number): string {
  const d = new Date(tsMs + 8 * HOUR);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

function isOrderNeedShip(orderDetail: WorkOrderDetail, nowMs: number): boolean {
  if (!orderDetail.order_tag_list?.includes("CONSULT")) return true;

  const promiseLastShipTime = orderDetail.promise_last_ship_time;
  if (typeof promiseLastShipTime !== "number" || !Number.isFinite(promiseLastShipTime)) return true;

  const left = promiseLastShipTime - nowMs;
  return left < ONE_DAY;
}

function calcOrderSkuQuantity(skus: WorkOrderDetail["skus"]): number {
  if (!Array.isArray(skus)) return 0;
  let sum = 0;
  for (const s of skus) {
    const q = typeof s?.sku_quantity === "number" ? s.sku_quantity : 0;
    if (Number.isFinite(q)) sum += q;
  }
  return sum;
}

function collectSkuSoldPrices(skus: WorkOrderDetail["skus"]): OutputPrice[] {
  if (!Array.isArray(skus)) return [];
  const prices: OutputPrice[] = [];
  for (const s of skus) {
    const price = s?.sku_sold_price;
    if (typeof price === "number" && Number.isFinite(price)) {
      prices.push({
        price,
        quantity: typeof s?.sku_quantity === "number" && Number.isFinite(s.sku_quantity) ? s.sku_quantity : 0,
      });
    }
  }
  return prices;
}

function mergePrices(target: OutputPrice[], incoming: OutputPrice[]): void {
  for (const item of incoming) {
    const existing = target.find((priceItem) => priceItem.price === item.price);
    if (existing) {
      existing.quantity += item.quantity;
      continue;
    }

    target.push({ ...item });
  }
}

function buildRemarksText(pairs: Array<{ buyer: string; seller: string }>): string[] {
  return pairs.map((p, idx) => {
    const buyer = p.buyer ?? "";
    const seller = (p.seller ?? "").trim();
    const lines = [`订单${idx + 1}`];
    if (buyer) {
      lines[0] = lines[0] + `：${buyer}`;
    }
    if (seller) lines.push(`卖家：${seller}`);
    return lines.join("\n");
  });
}

function normalizeInput(input: unknown): InputItem[] {
  if (!Array.isArray(input)) {
    throw new Error("Input must be a JSON array.");
  }

  const hasWorkOrders = input.some((item) => Array.isArray((item as TopLevelItem)?.work_orders));
  if (!hasWorkOrders) return input as InputItem[];

  const out: InputItem[] = [];
  for (const item of input as TopLevelItem[]) {
    const orders = Array.isArray(item?.work_orders) ? item.work_orders : [];
    for (const o of orders) out.push(o);
  }
  return out;
}

export function transformOrders(rawInput: unknown, nowMs: number = Date.now()): OutputItem[] {
  const input = normalizeInput(rawInput);

  const map = new Map<string, UserAgg>();

  for (const rawItem of input) {
    const buyerRemarkMerged = typeof rawItem?.merged_buyer_remark === "string" ? rawItem.merged_buyer_remark : "";
    const sellerRemarkMerged = typeof rawItem?.merged_seller_remark === "string" ? rawItem.merged_seller_remark : "";
    const sellerId = typeof rawItem?.seller_id === "string" ? rawItem.seller_id : "";

    const details = Array.isArray(rawItem?.work_order_detail) ? rawItem.work_order_detail : [];
    for (const od of details) {
      const userId = od?.user_info?.user_id;
      if (!userId) {
        const orderId = od?.order_id ?? "";
        console.warn("Skip order without user_id", { orderId });
        continue;
      }

      const nickName = od?.user_info?.nick_name ?? "";
      const orderId = od?.order_id ?? "";

      const promiseLastShipTime = od?.promise_last_ship_time;
      const orderNeedShip = isOrderNeedShip(od, nowMs);

      const orderSkuQty = calcOrderSkuQuantity(od?.skus);
      const orderPrices = collectSkuSoldPrices(od?.skus);

      let agg = map.get(userId);
      if (!agg) {
        agg = {
          userId,
          sellerId,
          nickName,
          needShip: false,
          earliestPromiseLastShipTime: null,
          orderIds: [],
          totalSkuQuantity: 0,
          prices: [],
          remarkPairs: [],
        };
        map.set(userId, agg);
      }

      if (!agg.nickName && nickName) agg.nickName = nickName;
      if (!agg.sellerId && sellerId) agg.sellerId = sellerId;

      agg.orderIds.push(orderId);
      agg.totalSkuQuantity += orderSkuQty;
      mergePrices(agg.prices, orderPrices);
      agg.needShip = agg.needShip || orderNeedShip;

      if (typeof promiseLastShipTime === "number" && Number.isFinite(promiseLastShipTime)) {
        if (agg.earliestPromiseLastShipTime === null || promiseLastShipTime < agg.earliestPromiseLastShipTime) {
          agg.earliestPromiseLastShipTime = promiseLastShipTime;
        }
      }

      agg.remarkPairs.push({
        buyer: buyerRemarkMerged,
        seller: sellerRemarkMerged,
      });
    }
  }

  const out: OutputItem[] = [];
  for (const agg of map.values()) {
    const remarks = buildRemarksText(agg.remarkPairs);

    const formattedPromise =
      typeof agg.earliestPromiseLastShipTime === "number" ? formatBeijing(agg.earliestPromiseLastShipTime) : "";

    agg.prices.sort((a, b) => a.price - b.price);
    out.push({
      userId: agg.userId,
      sellerId: agg.sellerId,
      nickName: agg.nickName,
      remarks,
      needShip: agg.needShip,
      promiseLastShipTimeFormatted: formattedPromise,
      totalSkuQuantity: agg.totalSkuQuantity,
      orderIds: agg.orderIds,
      prices: agg.prices,
    });
  }

  out.sort((a, b) => {
    if (a.needShip !== b.needShip) return a.needShip ? -1 : 1;
    return b.totalSkuQuantity - a.totalSkuQuantity;
  });

  return out;
}
