/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * 输入数据结构（按你示例数据的最小必要字段建模）
 */
type InputItem = {
  merged_buyer_remark?: string;
  merged_seller_remark?: string;
  work_order_detail?: WorkOrderDetail[];
};

type WorkOrderDetail = {
  order_id?: string;
  paid_time?: number; // ms timestamp
  promise_last_ship_time?: number; // ms timestamp
  user_info?: {
    user_id?: string;
    nick_name?: string;
  };
  skus?: Array<{
    sku_quantity?: number;
  }>;
};

export type OutputItem = {
  nickName: string;
  buyerRemarks: string; // 按订单顺序拼接（买家/卖家挨着）
  sellerRemarks: string; // 同上（单独字段输出，方便你展示）
  needShip: boolean;
  promiseLastShipTimeFormatted: string; // 北京时间 YYYY-MM-DD HH:mm
  totalSkuQuantity: number;
  orderIds: string[]; // 所有订单号不合并
};

type UserAgg = {
  userId: string;
  nickName: string;
  needShip: boolean;
  earliestPromiseLastShipTime: number | null;
  orderIds: string[];
  totalSkuQuantity: number;
  // 选 A：即使留言为空也要占位，所以这里用结构化数组存每单的买/卖
  remarkPairs: Array<{ buyer: string; seller: string }>;
};

const MS = 1000;
const MIN = 60 * MS;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const TWO_DAYS = 2 * DAY;
const FIVE_MIN = 5 * MIN;
const ONE_DAY = 1 * DAY;

/**
 * 北京时间格式化：YYYY-MM-DD HH:mm
 * - 输入是毫秒时间戳（UTC epoch ms）
 * - 输出固定按 UTC+8（不依赖机器时区）
 */
function formatBeijing(tsMs: number): string {
  // 将 epoch ms +8小时，然后按 UTC 取字段 => 固定输出北京时间
  const d = new Date(tsMs + 8 * HOUR);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

/**
 * 单订单是否需要发货判断
 */
function isOrderNeedShip(paidTime: number, promiseLastShipTime: number, nowMs: number): boolean {
  const diff = promiseLastShipTime - paidTime;

  // 规则A：≈两天（±5分钟）
  if (Math.abs(diff - TWO_DAYS) <= FIVE_MIN) return true;

  // 规则B：>两天 且 距离现在 < 24小时
  if (diff > TWO_DAYS) {
    const left = promiseLastShipTime - nowMs;
    if (left < ONE_DAY) return true;
  }

  return false;
}

/**
 * 计算一个订单的商品数量（skus[].sku_quantity 累加）
 */
function calcOrderSkuQuantity(skus: WorkOrderDetail["skus"]): number {
  if (!Array.isArray(skus)) return 0;
  let sum = 0;
  for (const s of skus) {
    const q = typeof s?.sku_quantity === "number" ? s.sku_quantity : 0;
    // 允许 0，但避免 NaN
    if (Number.isFinite(q)) sum += q;
  }
  return sum;
}

/**
 * 生成每单留言占位（选A：空也要占位）
 * 你要求：一个订单买家/卖家挨着，再下一个订单...
 * 这里同时输出 buyerRemarks / sellerRemarks 两个字段：
 * - buyerRemarks: 每单“买家：xxx\n卖家：yyy\n---” 这种结构
 * - sellerRemarks: 同样结构（为了字段一致性也保留，但你也可以只用 buyerRemarks 那一个字段展示）
 *
 * 如果你更想 buyerRemarks 里只放买家、sellerRemarks 里只放卖家，也可以，我先按“挨着”组织在两个字段里保持一致。
 */
function buildRemarksText(pairs: Array<{ buyer: string; seller: string }>): { buyerText: string; sellerText: string } {
  // 选A：即便为空也输出 “买家：” “卖家：”
  const blocks = pairs.map((p, idx) => {
    const buyer = p.buyer ?? "";
    const seller = p.seller ?? "";
    // 用订单序号方便核对（你不想要序号我也可以去掉）
    return `订单${idx + 1}\n买家：${buyer}\n卖家：${seller}`;
  });

  const joined = blocks.join("\n\n"); // 订单之间空一行
  // 你的输出字段里有“买家留言、卖家留言”，但又希望买卖挨着
  // 所以这里两个字段都放同样的 joined；你展示时用任意一个即可。
  return { buyerText: joined, sellerText: joined };
}

/**
 * 主函数：处理输入数据 => 输出结果数组
 */
export function transformOrders(input: unknown): OutputItem[] {
  if (!Array.isArray(input)) {
    throw new Error("Input must be a JSON array.");
  }

  const nowMs = Date.now();
  const map = new Map<string, UserAgg>();

  for (const rawItem of input as InputItem[]) {
    const buyerRemarkMerged = typeof rawItem?.merged_buyer_remark === "string" ? rawItem.merged_buyer_remark : "";
    const sellerRemarkMerged = typeof rawItem?.merged_seller_remark === "string" ? rawItem.merged_seller_remark : "";

    const details = Array.isArray(rawItem?.work_order_detail) ? rawItem.work_order_detail : [];
    for (const od of details) {
      const userId = od?.user_info?.user_id;
      if (!userId) {
        // 没有 user_id 无法聚合，跳过
        continue;
      }

      const nickName = od?.user_info?.nick_name ?? "";
      const orderId = od?.order_id ?? "";

      const paidTime = od?.paid_time;
      const promiseLastShipTime = od?.promise_last_ship_time;

      // 缺少关键时间字段时，无法判定是否发货；按“不需要发货”处理，但仍可聚合订单号和留言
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

      // 昵称：尽量取非空的
      if (!agg.nickName && nickName) agg.nickName = nickName;

      // 订单号：不合并，照加；如果 order_id 为空也加（你不想要空字符串的话我可以过滤掉）
      agg.orderIds.push(orderId);

      // 商品数量累加
      agg.totalSkuQuantity += orderSkuQty;

      // 是否发货：OR
      agg.needShip = agg.needShip || orderNeedShip;

      // 承诺发货时间：取最小（最早/最紧急）
      if (typeof promiseLastShipTime === "number" && Number.isFinite(promiseLastShipTime)) {
        if (agg.earliestPromiseLastShipTime === null || promiseLastShipTime < agg.earliestPromiseLastShipTime) {
          agg.earliestPromiseLastShipTime = promiseLastShipTime;
        }
      }

      // 留言：只用 merged_xxx_remark，但要“按订单挨着”
      // 注意：同一个 rawItem 的 merged remark 会被该 rawItem 下的每个订单重复使用——这是你目前策略的自然结果
      agg.remarkPairs.push({
        buyer: buyerRemarkMerged,
        seller: sellerRemarkMerged,
      });
    }
  }

  // Map => 输出数组 + 格式化
  const out: OutputItem[] = [];
  for (const agg of map.values()) {
    const { buyerText, sellerText } = buildRemarksText(agg.remarkPairs);

    // 如果没有任何 promise time（全缺失），给空字符串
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

  // 排序：按商品数量从大到小
  out.sort((a, b) => b.totalSkuQuantity - a.totalSkuQuantity);

  return out;
}

/**
 * 你可以这样调用：
 *
 * import { transformOrders } from "./transform";
 * const result = transformOrders(inputJsonArray);
 * console.log(JSON.stringify(result, null, 2));
 */
