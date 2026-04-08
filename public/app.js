const state = {
  meta: {
    updatedAt: null,
    isUpdating: false,
    totalUserCount: 0,
    totalOrderCount: 0,
    totalSkuQuantity: 0,
    lastUpdateResult: null,
    lastErrorSummary: null,
  },
  updateStatus: {
    state: "idle",
    isUpdating: false,
    startedAt: null,
    finishedAt: null,
    capturedOrderCount: 0,
    totalOrderCount: null,
    logs: [],
    lastMessage: "空闲",
    lastErrorSummary: null,
  },
  filters: {
    keywordNickName: "",
    orderId: "",
    skuId: "",
    needShip: "all",
    orderTimeStart: "",
    orderTimeEnd: "",
    promiseStart: "",
    promiseEnd: "",
    promiseQuickRange: "",
    sortSelection: "totalSkuQuantity:desc",
  },
  searchResult: {
    meta: {
      updatedAt: null,
      isUpdating: false,
    },
    summary: {
      userCount: 0,
      shipUserCount: 0,
      shipSkuQuantity: 0,
      bucketGreaterThanThree: 0,
      bucketTwoToThree: 0,
      bucketEqualsOne: 0,
    },
    items: [],
  },
  selectedUserId: null,
  matchedOrderIds: [],
  detail: null,
  loading: {
    search: false,
    detail: false,
    pdf: false,
    update: false,
  },
};

const dom = {
  metaGrid: document.getElementById("meta-grid"),
  summaryGrid: document.getElementById("summary-grid"),
  statusBadge: document.getElementById("status-badge"),
  statusMessage: document.getElementById("status-message"),
  statusProgress: document.getElementById("status-progress"),
  statusLogs: document.getElementById("status-logs"),
  viewRoot: document.getElementById("view-root"),
  updateButton: document.getElementById("update-button"),
  pdfButton: document.getElementById("pdf-button"),
  queryButton: document.getElementById("query-button"),
  resetButton: document.getElementById("reset-button"),
  filterNickname: document.getElementById("filter-nickname"),
  filterOrderId: document.getElementById("filter-order-id"),
  filterSkuId: document.getElementById("filter-sku-id"),
  filterNeedShip: document.getElementById("filter-need-ship"),
  filterOrderTimeStart: document.getElementById("filter-order-time-start"),
  filterOrderTimeEnd: document.getElementById("filter-order-time-end"),
  filterPromiseStart: document.getElementById("filter-promise-start"),
  filterPromiseEnd: document.getElementById("filter-promise-end"),
  sortSelect: document.getElementById("sort-select"),
  quickButtons: [...document.querySelectorAll(".quick-button")],
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function debounce(fn, wait) {
  let timer = 0;
  return (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), wait);
  };
}

function formatInputDateTime(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

function createDefaultFilters() {
  const end = new Date();
  const start = new Date(end);
  start.setMonth(start.getMonth() - 3);

  return {
    keywordNickName: "",
    orderId: "",
    skuId: "",
    needShip: "all",
    orderTimeStart: formatInputDateTime(start),
    orderTimeEnd: formatInputDateTime(end),
    promiseStart: "",
    promiseEnd: "",
    promiseQuickRange: "",
    sortSelection: "totalSkuQuantity:desc",
  };
}

function buildQuickRangeInputs(range) {
  const start = new Date();
  const end = new Date(start);

  if (range === "today") {
    end.setHours(23, 59, 0, 0);
  } else if (range === "twoDays") {
    end.setDate(end.getDate() + 1);
    end.setHours(23, 59, 0, 0);
  } else if (range === "threeDays") {
    end.setDate(end.getDate() + 2);
    end.setHours(23, 59, 0, 0);
  } else {
    return {
      promiseStart: "",
      promiseEnd: "",
    };
  }

  return {
    promiseStart: formatInputDateTime(start),
    promiseEnd: formatInputDateTime(end),
  };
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

function formatAmount(value) {
  if (!Number.isFinite(value)) return "-";
  return formatPrice(value);
}

function formatPriceSummaryItem(item) {
  if (!item || !Number.isFinite(item.price)) return "-";
  const value = (item.price / 100).toFixed(2).replace(/\.?0+$/, "");
  return item.quantity > 1 ? `${value} * ${item.quantity}` : value;
}

function renderPriceSummaryInline(priceSummary) {
  if (!Array.isArray(priceSummary) || priceSummary.length === 0) return "-";
  return priceSummary
    .map((item) => escapeHtml(formatPriceSummaryItem(item)).replace(/ /g, "&nbsp;"))
    .join("&nbsp;|&nbsp;");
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

function getStatusTone(updateState) {
  if (updateState === "running") return "running";
  if (updateState === "success") return "success";
  if (updateState === "error") return "error";
  return "idle";
}

function getStatusText(updateState) {
  if (updateState === "running") return "采集中";
  if (updateState === "success") return "已完成";
  if (updateState === "error") return "异常";
  return "空闲";
}

function buildChatLink(userId, sellerId) {
  if (!userId || !sellerId) return "";
  return `eva:?type=createChat&customerId=${encodeURIComponent(userId)}&sellerId=${encodeURIComponent(sellerId)}`;
}

function getRouteUserId() {
  if (!window.location.pathname.startsWith("/users/")) return null;
  return decodeURIComponent(window.location.pathname.slice("/users/".length));
}

function getSortPayload() {
  const [sortBy, sortOrder] = state.filters.sortSelection.split(":");
  return { sortBy, sortOrder };
}

function getSearchPayload() {
  const { sortBy, sortOrder } = getSortPayload();
  return {
    keywordNickName: state.filters.keywordNickName,
    orderId: state.filters.orderId,
    skuId: state.filters.skuId,
    needShip: state.filters.needShip,
    orderTimeStart: state.filters.orderTimeStart,
    orderTimeEnd: state.filters.orderTimeEnd,
    promiseStart: state.filters.promiseStart,
    promiseEnd: state.filters.promiseEnd,
    promiseQuickRange: state.filters.promiseQuickRange,
    sortBy,
    sortOrder,
  };
}

function getMatchedOrderIds(userId) {
  const item = state.searchResult.items.find((entry) => entry.userId === userId);
  return item ? item.matchedOrderIds.slice() : [];
}

function openDetailInNewTab(userId) {
  const detailUrl = `/users/${encodeURIComponent(userId)}`;
  try {
    window.localStorage.setItem(`ship-order-detail:matched:${userId}`, JSON.stringify(getMatchedOrderIds(userId)));
  } catch {
    // Ignore storage failures; detail page can still load without match markers.
  }

  const link = document.createElement("a");
  link.href = detailUrl;
  link.target = "_blank";
  link.rel = "noopener";
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
}

function syncFilterControls() {
  dom.filterNickname.value = state.filters.keywordNickName;
  dom.filterOrderId.value = state.filters.orderId;
  dom.filterSkuId.value = state.filters.skuId;
  dom.filterNeedShip.value = state.filters.needShip;
  dom.filterOrderTimeStart.value = state.filters.orderTimeStart;
  dom.filterOrderTimeEnd.value = state.filters.orderTimeEnd;
  dom.filterPromiseStart.value = state.filters.promiseStart;
  dom.filterPromiseEnd.value = state.filters.promiseEnd;
  dom.sortSelect.value = state.filters.sortSelection;
  for (const button of dom.quickButtons) {
    button.dataset.active = button.dataset.range === state.filters.promiseQuickRange ? "true" : "false";
  }
}

function renderMeta() {
  const lastUpdate = state.meta.updatedAt ? formatDateTime(new Date(state.meta.updatedAt).getTime()) : "暂无记录";
  dom.metaGrid.innerHTML = `
    <article class="meta-card">
      <p class="meta-label">最近成功更新时间</p>
      <p class="meta-value">${escapeHtml(lastUpdate)}</p>
      <p class="meta-caption">只在 data.json 成功重载后刷新</p>
    </article>
    <article class="meta-card">
      <p class="meta-label">全量用户数</p>
      <p class="meta-value">${escapeHtml(state.meta.totalUserCount)}</p>
      <p class="meta-caption">当前成功载入的用户聚合记录</p>
    </article>
    <article class="meta-card">
      <p class="meta-label">全量订单数</p>
      <p class="meta-value">${escapeHtml(state.meta.totalOrderCount)}</p>
      <p class="meta-caption">服务内存中可搜索的订单总量</p>
    </article>
    <article class="meta-card">
      <p class="meta-label">全量总件数</p>
      <p class="meta-value">${escapeHtml(state.meta.totalSkuQuantity)}</p>
      <p class="meta-caption">所有用户订单数量汇总后的总件数</p>
    </article>
    <article class="meta-card">
      <p class="meta-label">最近结果</p>
      <p class="meta-value">${escapeHtml(state.meta.lastUpdateResult?.message ?? "暂无更新记录")}</p>
      <p class="meta-caption">${escapeHtml(state.meta.lastErrorSummary ?? "无错误摘要")}</p>
    </article>
  `;
}

function renderStatus() {
  const tone = getStatusTone(state.updateStatus.state);
  dom.statusBadge.dataset.tone = tone;
  dom.statusBadge.textContent = getStatusText(state.updateStatus.state);
  dom.statusMessage.textContent = state.updateStatus.lastMessage || "空闲";

  const progressParts = [];
  if (state.updateStatus.capturedOrderCount > 0) {
    if (state.updateStatus.totalOrderCount) {
      progressParts.push(`已采集 ${state.updateStatus.capturedOrderCount}/${state.updateStatus.totalOrderCount} 笔订单`);
    } else {
      progressParts.push(`已采集 ${state.updateStatus.capturedOrderCount} 笔订单`);
    }
  }
  if (state.updateStatus.startedAt) {
    progressParts.push(`开始于 ${formatDateTime(new Date(state.updateStatus.startedAt).getTime())}`);
  }
  if (state.updateStatus.finishedAt) {
    progressParts.push(`结束于 ${formatDateTime(new Date(state.updateStatus.finishedAt).getTime())}`);
  }

  dom.statusProgress.textContent = progressParts.length > 0 ? progressParts.join(" · ") : "尚未开始更新任务";
  dom.statusLogs.innerHTML =
    state.updateStatus.logs.length > 0
      ? state.updateStatus.logs.map((line) => `<div class="log-line">${escapeHtml(line)}</div>`).join("")
      : `<div class="log-line">暂无运行日志</div>`;

  dom.updateButton.disabled = state.updateStatus.isUpdating || state.loading.update;
  dom.pdfButton.disabled = state.loading.pdf;
  dom.queryButton.disabled = state.loading.search;
  dom.updateButton.textContent = state.updateStatus.isUpdating ? "更新进行中" : state.loading.update ? "正在启动" : "更新数据";
  dom.pdfButton.textContent = state.loading.pdf ? "正在导出" : "导出全量 PDF";
  dom.queryButton.textContent = state.loading.search ? "查询中" : "查询";
}

function renderSummary() {
  const { summary } = state.searchResult;
  dom.summaryGrid.innerHTML = `
    <article class="summary-card">
      <p class="summary-label">需发货用户数</p>
      <p class="summary-value">${escapeHtml(summary.shipUserCount)}</p>
      <p class="summary-caption">当前结果中用户级发货状态为真</p>
    </article>
    <article class="summary-card">
      <p class="summary-label">总发货件数</p>
      <p class="summary-value">${escapeHtml(summary.shipSkuQuantity)}</p>
      <p class="summary-caption">当前结果中需发货用户的总件数</p>
    </article>
    <article class="summary-card">
      <p class="summary-label">件数 &gt; 3 的用户数</p>
      <p class="summary-value">${escapeHtml(summary.bucketGreaterThanThree)}</p>
      <p class="summary-caption">按用户总件数分桶</p>
    </article>
    <article class="summary-card">
      <p class="summary-label">件数 2-3 的用户数</p>
      <p class="summary-value">${escapeHtml(summary.bucketTwoToThree)}</p>
      <p class="summary-caption">按用户总件数分桶</p>
    </article>
    <article class="summary-card">
      <p class="summary-label">件数 = 1 的用户数</p>
      <p class="summary-value">${escapeHtml(summary.bucketEqualsOne)}</p>
      <p class="summary-caption">按用户总件数分桶</p>
    </article>
  `;
}

function renderListView() {
  if (state.loading.search) {
    dom.viewRoot.innerHTML = `
      <section class="list-panel">
        <div class="loading-state"><strong>正在刷新列表</strong><p>后端正在按当前条件重新筛选用户和订单。</p></div>
      </section>
    `;
    return;
  }

  if (state.searchResult.items.length === 0) {
    dom.viewRoot.innerHTML = `
      <section class="list-panel">
        <div class="empty-state"><strong>没有匹配结果</strong><p>可以调整筛选条件，或先执行一次数据更新。</p></div>
      </section>
    `;
    return;
  }

  const rows = state.searchResult.items
    .map((item) => {
      const chatLink = buildChatLink(item.userId, item.sellerId);
      const priceSummaryHtml = renderPriceSummaryInline(item.priceSummary);
      return `
        <tr data-user-id="${escapeHtml(item.userId)}">
          <td>
            <div class="nick-cell">
              ${
                chatLink
                  ? `<a class="nick-link" href="${escapeHtml(chatLink)}" data-chat-link="true">${escapeHtml(item.displayNickName)}</a>`
                  : `<span class="nick-link">${escapeHtml(item.displayNickName)}</span>`
              }
            </div>
          </td>
          <td><span class="status-pill" data-tone="${item.needShip ? "ship" : "hold"}">${item.needShip ? "需发货" : "暂不发货"}</span></td>
          <td>${escapeHtml(item.matchedOrderCount)}</td>
          <td>${escapeHtml(item.totalOrderCount)}</td>
          <td>${escapeHtml(item.totalSkuQuantity)}</td>
          <td>
            <div class="amount-cell" tabindex="0">
              <span class="amount-value">${escapeHtml(formatAmount(item.totalAmount))}</span>
              <div class="amount-tooltip">${priceSummaryHtml}</div>
            </div>
          </td>
          <td>${escapeHtml(formatDateTime(item.earliestPromiseLastShipTime))}</td>
          <td>${escapeHtml(formatDateTime(item.earliestOrderTime))}</td>
        </tr>
      `;
    })
    .join("");

  dom.viewRoot.innerHTML = `
    <section class="list-panel">
      <div class="list-head">
        <div>
          <h2>用户列表</h2>
          <p class="list-subtitle">默认按总件数降序展示，可切换承诺发货时间或下单时间排序。</p>
        </div>
        <span class="chip">当前结果 ${escapeHtml(state.searchResult.items.length)} 人</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>昵称</th>
              <th>发货状态</th>
              <th>命中订单数</th>
              <th>总订单数</th>
              <th>总件数</th>
              <th>总金额</th>
              <th>最早承诺发货时间</th>
              <th>最早下单时间</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>
  `;
}

function renderDetailView() {
  if (state.loading.detail || !state.detail) {
    dom.viewRoot.innerHTML = `
      <section class="detail-panel">
        <div class="loading-state"><strong>正在加载详情</strong><p>订单明细、SKU 和备注信息即将就绪。</p></div>
      </section>
    `;
    return;
  }

  const { user, orders } = state.detail;
  const chatLink = buildChatLink(user.userId, user.sellerId);
  const nicknameChips = user.nickNames.length
    ? user.nickNames.map((nick) => `<span class="chip">${escapeHtml(nick)}</span>`).join("")
    : `<span class="chip">无别名</span>`;

  const orderCards = orders
    .map((order) => {
      const matched = state.matchedOrderIds.includes(order.orderId);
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

  dom.viewRoot.innerHTML = `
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
          <p class="detail-subtitle">保留该用户全部订单，并标记当前筛选命中的订单。</p>
        </div>
        <div class="detail-actions">
          <button id="back-button" class="back-button" type="button">返回列表</button>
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
          <strong class="detail-price-total-value">${escapeHtml(formatAmount(user.totalAmount))}</strong>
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
}

function renderView() {
  if (state.selectedUserId) {
    renderDetailView();
    return;
  }
  renderListView();
}

function renderAll() {
  renderMeta();
  renderStatus();
  renderSummary();
  renderView();
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({ message: response.statusText }));
    throw new Error(payload.message || response.statusText);
  }

  return response.json();
}

async function loadState() {
  const payload = await fetchJson("/api/state");
  state.meta = payload.meta;
}

async function loadUpdateStatus() {
  const payload = await fetchJson("/api/update-status");
  state.updateStatus = payload;
}

async function runSearch() {
  state.loading.search = true;
  renderView();

  try {
    const payload = await fetchJson("/api/users/search", {
      method: "POST",
      body: JSON.stringify(getSearchPayload()),
    });
    state.searchResult = payload;
    state.meta.updatedAt = payload.meta.updatedAt;
    state.meta.isUpdating = payload.meta.isUpdating;
    if (state.selectedUserId) {
      state.matchedOrderIds = getMatchedOrderIds(state.selectedUserId);
    }
  } finally {
    state.loading.search = false;
    renderAll();
  }
}

async function loadDetail(userId, pushHistory = true) {
  state.loading.detail = true;
  state.selectedUserId = userId;
  state.matchedOrderIds = getMatchedOrderIds(userId);
  renderView();

  try {
    const payload = await fetchJson(`/api/users/${encodeURIComponent(userId)}`);
    state.detail = payload;
    if (pushHistory) {
      window.history.pushState({ userId }, "", `/users/${encodeURIComponent(userId)}`);
    }
  } catch (error) {
    window.alert(error.message || "加载详情失败");
    goHome(false);
  } finally {
    state.loading.detail = false;
    renderAll();
  }
}

function goHome(pushHistory = true) {
  state.selectedUserId = null;
  state.detail = null;
  state.matchedOrderIds = [];
  if (pushHistory && window.location.pathname !== "/") {
    window.history.pushState({}, "", "/");
  }
  renderAll();
}

async function startUpdate() {
  state.loading.update = true;
  renderStatus();

  try {
    const payload = await fetchJson("/api/update", {
      method: "POST",
      body: JSON.stringify({}),
    });
    state.updateStatus.lastMessage = payload.message;
    await loadUpdateStatus();
  } catch (error) {
    window.alert(error.message || "启动更新失败");
  } finally {
    state.loading.update = false;
    renderStatus();
  }
}

async function downloadPdf() {
  state.loading.pdf = true;
  renderStatus();

  try {
    const response = await fetch("/api/pdf", {
      method: "POST",
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({ message: response.statusText }));
      throw new Error(payload.message || response.statusText);
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ship-order-${Date.now()}.pdf`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (error) {
    window.alert(error.message || "导出 PDF 失败");
  } finally {
    state.loading.pdf = false;
    renderStatus();
  }
}

async function refreshAfterUpdateTransition(nextStatus, previousStatus) {
  const wasRunning = previousStatus.isUpdating;
  const isNowFinished = wasRunning && !nextStatus.isUpdating;
  if (!isNowFinished) return;

  await loadState();
  await runSearch();
  if (state.selectedUserId) {
    await loadDetail(state.selectedUserId, false);
  }
}

async function pollUpdateStatus() {
  const previousStatus = state.updateStatus;
  try {
    await loadUpdateStatus();
    renderStatus();
    await refreshAfterUpdateTransition(state.updateStatus, previousStatus);
  } catch {
    // Ignore polling failures to keep the dashboard usable.
  }
}

function updateFilterValue(key, value) {
  state.filters[key] = value;
}

const runSearchWithAlert = () =>
  runSearch().catch((error) => window.alert(error.message || "搜索失败"));

function attachEvents() {
  dom.updateButton.addEventListener("click", () => {
    void startUpdate();
  });

  dom.pdfButton.addEventListener("click", () => {
    void downloadPdf();
  });

  dom.resetButton.addEventListener("click", () => {
    state.filters = createDefaultFilters();
    syncFilterControls();
    void runSearchWithAlert();
  });

  dom.queryButton.addEventListener("click", () => {
    void runSearchWithAlert();
  });

  dom.filterNickname.addEventListener("input", (event) => updateFilterValue("keywordNickName", event.target.value));
  dom.filterOrderId.addEventListener("input", (event) => updateFilterValue("orderId", event.target.value));
  dom.filterSkuId.addEventListener("input", (event) => updateFilterValue("skuId", event.target.value));
  dom.filterNeedShip.addEventListener("change", (event) => updateFilterValue("needShip", event.target.value));
  dom.filterOrderTimeStart.addEventListener("change", (event) => updateFilterValue("orderTimeStart", event.target.value));
  dom.filterOrderTimeEnd.addEventListener("change", (event) => updateFilterValue("orderTimeEnd", event.target.value));
  dom.filterPromiseStart.addEventListener("change", (event) => {
    state.filters.promiseQuickRange = "";
    state.filters.promiseStart = event.target.value;
    syncFilterControls();
  });
  dom.filterPromiseEnd.addEventListener("change", (event) => {
    state.filters.promiseQuickRange = "";
    state.filters.promiseEnd = event.target.value;
    syncFilterControls();
  });
  dom.sortSelect.addEventListener("change", (event) => updateFilterValue("sortSelection", event.target.value));

  for (const button of dom.quickButtons) {
    button.addEventListener("click", () => {
      const range = button.dataset.range || "";
      const nextRange = state.filters.promiseQuickRange === range ? "" : range;
      const nextInputs = buildQuickRangeInputs(nextRange);
      state.filters.promiseQuickRange = nextRange;
      state.filters.promiseStart = nextInputs.promiseStart;
      state.filters.promiseEnd = nextInputs.promiseEnd;
      syncFilterControls();
    });
  }

  const searchableInputs = [
    dom.filterNickname,
    dom.filterOrderId,
    dom.filterSkuId,
    dom.filterNeedShip,
    dom.filterOrderTimeStart,
    dom.filterOrderTimeEnd,
    dom.filterPromiseStart,
    dom.filterPromiseEnd,
    dom.sortSelect,
  ];
  for (const control of searchableInputs) {
    control.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      void runSearchWithAlert();
    });
  }

  dom.viewRoot.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    if (target.closest("[data-chat-link='true']")) return;

    const backButton = target.closest("#back-button");
    if (backButton) {
      goHome();
      return;
    }

    const row = target.closest("tr[data-user-id]");
    if (row) {
      const userId = row.getAttribute("data-user-id");
      if (userId) openDetailInNewTab(userId);
    }
  });

  window.addEventListener("popstate", () => {
    goHome(false);
  });
}

async function bootstrap() {
  state.filters = createDefaultFilters();
  state.selectedUserId = null;
  syncFilterControls();
  attachEvents();
  renderAll();

  await Promise.all([loadState(), loadUpdateStatus()]);
  await runSearch();

  renderAll();
  window.setInterval(() => {
    void pollUpdateStatus();
  }, 2000);
}

void bootstrap();
