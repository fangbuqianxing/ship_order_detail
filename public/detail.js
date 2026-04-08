const root = document.getElementById("detail-root");

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDateTime(timestamp) {
  if (timestamp == null) return "-";
  const shifted = new Date(timestamp + 8 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  const hour = String(shifted.getUTCHours()).padStart(2, "0");
  const minute = String(shifted.getUTCMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hour}:${minute}`;
}

function formatPrice(value) {
  if (!Number.isFinite(value)) return "-";
  const text = (value / 100).toFixed(2).replace(/\.?0+$/, "");
  return `¥${text}`;
}

function formatPriceSummaryItem(item) {
  if (!item || !Number.isFinite(item.price)) return "-";
  const value = (item.price / 100).toFixed(2).replace(/\.?0+$/, "");
  return item.quantity > 1 ? `${value} * ${item.quantity}` : value;
}

function renderPriceSummaryChips(priceSummary) {
  if (!Array.isArray(priceSummary) || priceSummary.length === 0) {
    return `<span class="chip">暂无价格汇总</span>`;
  }
  return priceSummary
    .map((item) => `<span class="price-chip">${escapeHtml(formatPriceSummaryItem(item))}</span>`)
    .join("");
}

function renderMultiline(values) {
  if (!Array.isArray(values) || values.length === 0) return "-";
  return values.map((value) => escapeHtml(value)).join("<br />");
}

function buildChatLink(userId, sellerId) {
  if (!userId || !sellerId) return "";
  return `eva:?type=createChat&customerId=${encodeURIComponent(userId)}&sellerId=${encodeURIComponent(sellerId)}`;
}

function getUserIdFromPath() {
  if (!window.location.pathname.startsWith("/users/")) return "";
  return decodeURIComponent(window.location.pathname.slice("/users/".length));
}

function getMatchedOrderIds(userId) {
  try {
    const raw = window.localStorage.getItem(`ship-order-detail:matched:${userId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
    },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({ message: response.statusText }));
    throw new Error(payload.message || response.statusText);
  }
  return response.json();
}

function renderLoading() {
  root.innerHTML = `
    <section class="detail-panel">
      <div class="loading-state"><strong>正在加载详情</strong><p>订单明细、SKU 和备注信息即将就绪。</p></div>
    </section>
  `;
}

function renderError(message) {
  root.innerHTML = `
    <section class="detail-panel">
      <div class="empty-state"><strong>加载失败</strong><p>${escapeHtml(message)}</p></div>
    </section>
  `;
}

function renderDetail(payload, matchedOrderIds) {
  const { user, orders, meta } = payload;
  const chatLink = buildChatLink(user.userId, user.sellerId);
  const nicknameChips = user.nickNames.length
    ? user.nickNames.map((nick) => `<span class="chip">${escapeHtml(nick)}</span>`).join("")
    : `<span class="chip">无别名</span>`;
  const updatedAtText = meta?.updatedAt ? formatDateTime(new Date(meta.updatedAt).getTime()) : "暂无记录";

  const orderCards = orders
    .map((order) => {
      const matched = matchedOrderIds.includes(order.orderId);
      const skuRows = order.skus
        .map(
          (sku) => `
            <tr>
              <td>${escapeHtml(sku.skuId || "-")}</td>
              <td>${escapeHtml(sku.skuName || "-")}</td>
              <td>${escapeHtml(sku.quantity)}</td>
              <td>${escapeHtml(formatPrice(sku.soldPrice))}</td>
              <td>${escapeHtml(sku.afterSaleStatusDesc || "-")}</td>
            </tr>
          `,
        )
        .join("");

      return `
        <article class="order-card">
          <div class="order-head">
            <div>
              <p class="order-id">${escapeHtml(order.orderId || "-")}</p>
              <div class="order-meta">
                <span class="status-pill" data-tone="${order.needShip ? "ship" : "hold"}">${order.needShip ? "需发货" : "暂不发货"}</span>
                <span class="chip">${order.consult ? "协商发货：是" : "协商发货：否"}</span>
                ${matched ? `<span class="chip">当前筛选命中</span>` : ""}
              </div>
            </div>
            <div class="muted-text">
              <div>下单时间：${escapeHtml(formatDateTime(order.orderTime))}</div>
              <div>承诺发货时间：${escapeHtml(formatDateTime(order.promiseLastShipTime))}</div>
            </div>
          </div>

          <div class="remark-grid">
            <section class="remark-card">
              <h4>买家备注</h4>
              <p>${escapeHtml(order.buyerRemark || "-")}</p>
            </section>
            <section class="remark-card">
              <h4>卖家备注</h4>
              <p>${escapeHtml(order.sellerRemarkNote || "-")}</p>
            </section>
          </div>

          <section class="sku-table-wrap">
            <h4>SKU 明细</h4>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>商品 ID</th>
                    <th>商品名称</th>
                    <th>数量</th>
                    <th>价格</th>
                    <th>售后状态</th>
                  </tr>
                </thead>
                <tbody>${skuRows}</tbody>
              </table>
            </div>
          </section>
        </article>
      `;
    })
    .join("");

  root.innerHTML = `
    <section class="detail-panel">
      <div class="detail-head">
        <div>
          <p class="panel-kicker">用户详情</p>
          <h2 class="detail-title">
            ${
              chatLink
                ? `<a class="nick-link" href="${escapeHtml(chatLink)}">${escapeHtml(user.displayNickName)}</a>`
                : escapeHtml(user.displayNickName)
            }
          </h2>
          <p class="detail-user-id">用户 ID：${escapeHtml(user.userId)}</p>
          <p class="detail-subtitle">最近成功更新时间：${escapeHtml(updatedAtText)}</p>
        </div>
        <div class="detail-actions">
          <a class="back-button detail-link-button" href="/">返回列表</a>
          <span class="status-pill" data-tone="${user.needShip ? "ship" : "hold"}">${user.needShip ? "需发货" : "暂不发货"}</span>
        </div>
      </div>

      <div class="chip-row">${nicknameChips}</div>

      <section class="detail-price-card">
        <div class="detail-price-card-head">
          <h4>价格汇总</h4>
        </div>
        <div class="price-chip-row">${renderPriceSummaryChips(user.priceSummary)}</div>
        <div class="detail-price-card-footer">
          <span class="detail-price-total-label">总金额</span>
          <strong class="detail-price-total-value">${escapeHtml(formatPrice(user.totalAmount))}</strong>
        </div>
      </section>

      <div class="remark-grid detail-merged-remark-grid">
        <section class="remark-card">
          <h4>合并后的买家备注</h4>
          <p>${renderMultiline(user.mergedBuyerRemarks)}</p>
        </section>
        <section class="remark-card">
          <h4>合并后的卖家备注</h4>
          <p>${renderMultiline(user.mergedSellerRemarks)}</p>
        </section>
      </div>

      <div class="detail-grid">
        <article class="info-card">
          <p class="info-label">总订单数</p>
          <p class="info-value">${escapeHtml(user.totalOrderCount)}</p>
        </article>
        <article class="info-card">
          <p class="info-label">总件数</p>
          <p class="info-value">${escapeHtml(user.totalSkuQuantity)}</p>
        </article>
        <article class="info-card">
          <p class="info-label">最早承诺发货时间</p>
          <p class="info-value">${escapeHtml(formatDateTime(user.earliestPromiseLastShipTime))}</p>
        </article>
        <article class="info-card">
          <p class="info-label">最早下单时间</p>
          <p class="info-value">${escapeHtml(formatDateTime(user.earliestOrderTime))}</p>
        </article>
      </div>

      <div class="order-list">${orderCards}</div>
    </section>
  `;

  document.title = `${user.displayNickName} - 用户详情`;
}

async function bootstrap() {
  const userId = getUserIdFromPath();
  if (!userId) {
    renderError("缺少用户 ID");
    return;
  }

  renderLoading();

  try {
    const payload = await fetchJson(`/api/users/${encodeURIComponent(userId)}`);
    renderDetail(payload, getMatchedOrderIds(userId));
  } catch (error) {
    renderError(error instanceof Error ? error.message : String(error));
  }
}

void bootstrap();
