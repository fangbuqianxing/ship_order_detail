/* eslint-disable @typescript-eslint/no-explicit-any */

type InputItem = {
  merged_buyer_remark?: string;
  merged_seller_remark?: string;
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
  }>;
};

type TopLevelItem = {
  work_orders?: InputItem[];
};

export type OutputItem = {
  nickName: string;
  buyerRemarks: string;
  sellerRemarks: string;
  needShip: boolean;
  promiseLastShipTimeFormatted: string;
  totalSkuQuantity: number;
  orderIds: string[];
};

type UserAgg = {
  userId: string;
  nickName: string;
  needShip: boolean;
  earliestPromiseLastShipTime: number | null;
  orderIds: string[];
  totalSkuQuantity: number;
  remarkPairs: Array<{ buyer: string; seller: string }>;
};

const MS = 1000;
const MIN = 60 * MS;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const TWO_DAYS = 2 * DAY;
const FIVE_MIN = 5 * MIN;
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

function isOrderNeedShip(paidTime: number, promiseLastShipTime: number, nowMs: number): boolean {
  const diff = promiseLastShipTime - paidTime;

  if (Math.abs(diff - TWO_DAYS) <= FIVE_MIN) return true;

  if (diff > TWO_DAYS) {
    const left = promiseLastShipTime - nowMs;
    if (left < ONE_DAY) return true;
  }

  return false;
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

function buildRemarksText(pairs: Array<{ buyer: string; seller: string }>): { buyerText: string; sellerText: string } {
  const blocks = pairs.map((p, idx) => {
    const buyer = p.buyer ?? "";
    const seller = p.seller ?? "";
    return `订单${idx + 1}\n买家：${buyer}\n卖家：${seller}`;
  });

  const joined = blocks.join("\n\n");
  return { buyerText: joined, sellerText: joined };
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

    const details = Array.isArray(rawItem?.work_order_detail) ? rawItem.work_order_detail : [];
    for (const od of details) {
      const userId = od?.user_info?.user_id;
      if (!userId) continue;

      const nickName = od?.user_info?.nick_name ?? "";
      const orderId = od?.order_id ?? "";

      const paidTime = od?.paid_time;
      const promiseLastShipTime = od?.promise_last_ship_time;

      const canJudge = typeof paidTime === "number" && typeof promiseLastShipTime === "number";
      const orderNeedShip = canJudge ? isOrderNeedShip(paidTime!, promiseLastShipTime!, nowMs) : false;

      const orderSkuQty = calcOrderSkuQuantity(od?.skus);

      let agg = map.get(userId);
      if (!agg) {
        agg = {
          userId,
          nickName,
          needShip: false,
          earliestPromiseLastShipTime: null,
          orderIds: [],
          totalSkuQuantity: 0,
          remarkPairs: [],
        };
        map.set(userId, agg);
      }

      if (!agg.nickName && nickName) agg.nickName = nickName;

      agg.orderIds.push(orderId);
      agg.totalSkuQuantity += orderSkuQty;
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
    const { buyerText, sellerText } = buildRemarksText(agg.remarkPairs);

    const formattedPromise =
      typeof agg.earliestPromiseLastShipTime === "number" ? formatBeijing(agg.earliestPromiseLastShipTime) : "";

    out.push({
      nickName: agg.nickName,
      buyerRemarks: buyerText,
      sellerRemarks: sellerText,
      needShip: agg.needShip,
      promiseLastShipTimeFormatted: formattedPromise,
      totalSkuQuantity: agg.totalSkuQuantity,
      orderIds: agg.orderIds,
    });
  }

  out.sort((a, b) => b.totalSkuQuantity - a.totalSkuQuantity);

  return out;
}
