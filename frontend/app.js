const state = {
  inventory: [],
  orders: [],
  dashboard: {},
  calendar: {
    viewStartDate: startOfToday(),
    visibleDays: 60,
  },
};

const statusText = {
  reserved: "待出库",
  outbound: "已出库",
  returned: "待结算",
  settled: "已结算",
  canceled: "已取消",
};

const calendarStatusText = {
  occupied: "占用中",
  reserved: "预定中",
};

const money = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" });

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseDateKey(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

function daysBetween(startKey, endKey) {
  const start = parseDateKey(startKey);
  const end = parseDateKey(endKey);
  return Math.round((end - start) / 86400000) + 1;
}

function eachDay(startKey, endKey, callback) {
  const total = daysBetween(startKey, endKey);
  const start = parseDateKey(startKey);
  for (let i = 0; i < total; i++) {
    const d = addDays(start, i);
    callback(formatDateKey(d), d, i);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const start = new Date();
  const end = new Date();
  end.setDate(end.getDate() + 2);
  document.querySelector("[name=startDate]").valueAsDate = start;
  document.querySelector("[name=endDate]").valueAsDate = end;
  document.getElementById("refreshBtn").addEventListener("click", loadOverview);
  document.getElementById("statusFilter").addEventListener("change", renderOrders);
  document.getElementById("orderForm").addEventListener("submit", createOrder);

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const name = tab.dataset.tab;
      document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
      document.querySelectorAll(".tab-content").forEach((c) => c.classList.toggle("active", c.id === `tab-${name}`));
      if (name === "calendar") {
        refreshCalendarIfVisible();
      }
    });
  });

  document.getElementById("calPrevBtn").addEventListener("click", () => {
    state.calendar.viewStartDate = addDays(state.calendar.viewStartDate, -7);
    renderCalendar();
  });
  document.getElementById("calNextBtn").addEventListener("click", () => {
    state.calendar.viewStartDate = addDays(state.calendar.viewStartDate, 7);
    renderCalendar();
  });
  document.getElementById("calTodayBtn").addEventListener("click", () => {
    state.calendar.viewStartDate = startOfToday();
    renderCalendar();
  });
  document.getElementById("calScrollLeft").addEventListener("click", () => {
    const el = document.getElementById("calendar");
    if (el) el.scrollBy({ left: -200, behavior: "smooth" });
  });
  document.getElementById("calScrollRight").addEventListener("click", () => {
    const el = document.getElementById("calendar");
    if (el) el.scrollBy({ left: 200, behavior: "smooth" });
  });

  loadOverview();
});

async function loadOverview() {
  const data = await request("/api/overview");
  state.inventory = data.inventory;
  state.orders = data.orders;
  state.dashboard = data.dashboard;
  renderMetrics();
  renderInventoryPicker();
  renderOrders();
  refreshCalendarIfVisible();
}

function refreshCalendarIfVisible() {
  const calTab = document.getElementById("tab-calendar");
  if (calTab && calTab.classList.contains("active")) {
    renderCalendar();
  }
}

function renderMetrics() {
  const metrics = [
    ["进行中订单", state.dashboard.activeOrders || 0],
    ["待结算订单", state.dashboard.toSettle || 0],
    ["应收金额", money.format(state.dashboard.monthlyDue || 0)],
    ["占用押金", money.format(state.dashboard.depositHeld || 0)],
  ];
  document.getElementById("metrics").innerHTML = metrics.map(([label, value]) => `
    <article class="metric"><span>${label}</span><strong>${value}</strong></article>
  `).join("");
}

function renderInventoryPicker() {
  document.getElementById("inventoryPicker").innerHTML = state.inventory.map(item => `
    <div class="equip-row">
      <div>
        <strong>${item.name}</strong>
        <small>可用 ${item.available}/${item.stock}，日租 ${money.format(item.dailyRate)}</small>
      </div>
      <input type="number" min="0" max="${item.available}" value="0" data-equipment="${item.id}" aria-label="${item.name} 数量">
    </div>
  `).join("");
}

function renderOrders() {
  const filter = document.getElementById("statusFilter").value;
  const orders = filter ? state.orders.filter(order => order.status === filter) : state.orders;
  document.getElementById("orders").innerHTML = orders.map(order => {
    const items = order.lines.map(line => {
      const equipment = state.inventory.find(item => item.id === line.equipmentId);
      return `<li>${equipment ? equipment.name : line.equipmentId} × ${line.quantity}</li>`;
    }).join("");
    const events = order.events.slice(-4).reverse().map(event => `<li>${event.action}：${event.note}</li>`).join("");
    return `
      <article class="order">
        <div class="order-head">
          <div>
            <h3>${order.id} · ${order.clientName}</h3>
            <p>${order.eventName}｜${order.startDate} 至 ${order.endDate}</p>
          </div>
          <span class="status">${statusText[order.status] || order.status}</span>
        </div>
        <div class="summary">
          <div><span>应收</span><strong>${money.format(order.payableAmount)}</strong></div>
          <div><span>押金</span><strong>${money.format(order.deposit)}</strong></div>
          <div><span>损耗</span><strong>${money.format(order.damageFee)}</strong></div>
          <div><span>退还</span><strong>${money.format(order.refundAmount)}</strong></div>
        </div>
        <ul class="items">${items}</ul>
        <ul class="events">${events}</ul>
        <div class="actions">${renderActions(order)}</div>
      </article>
    `;
  }).join("") || `<p>没有符合条件的订单。</p>`;
}

function renderActions(order) {
  const actions = [];
  if (order.status === "reserved") {
    actions.push(`<button class="secondary" onclick="outbound('${order.id}')">确认出库</button>`);
    actions.push(`<button class="danger" onclick="cancelOrder('${order.id}')">取消订单</button>`);
  }
  if (order.status === "outbound") {
    actions.push(`<button class="secondary" onclick="returnOrder('${order.id}')">登记归还</button>`);
    actions.push(`<button class="danger" onclick="cancelOrder('${order.id}')">取消并回滚库存</button>`);
  }
  if (order.status === "returned") {
    actions.push(`<button class="primary" onclick="settleOrder('${order.id}')">完成结算</button>`);
  }
  return actions.join("");
}

async function createOrder(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const lines = [...document.querySelectorAll("[data-equipment]")]
    .map(input => ({ equipmentId: input.dataset.equipment, quantity: Number(input.value) }))
    .filter(line => line.quantity > 0);
  await request("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      clientName: form.get("clientName"),
      eventName: form.get("eventName"),
      startDate: form.get("startDate"),
      endDate: form.get("endDate"),
      deposit: Number(form.get("deposit")),
      transportFee: Number(form.get("transportFee")),
      setupFee: Number(form.get("setupFee")),
      discount: Number(form.get("discount")),
      lines,
    }),
  });
  toast("订单已创建，刷新后仍会保留。");
  event.currentTarget.reset();
  loadOverview();
  refreshCalendarIfVisible();
}

async function outbound(id) {
  await request(`/api/orders/${id}/outbound`, { method: "POST" });
  toast("已出库，库存已扣减。");
  loadOverview();
  refreshCalendarIfVisible();
}

async function returnOrder(id) {
  const order = state.orders.find(item => item.id === id);
  const damaged = [];
  for (const line of order.lines) {
    const equipment = state.inventory.find(item => item.id === line.equipmentId);
    const value = prompt(`${equipment ? equipment.name : line.equipmentId} 损坏数量，订单数量 ${line.quantity}`, "0");
    const quantity = Number(value || 0);
    if (quantity > 0) damaged.push({ equipmentId: line.equipmentId, quantity });
  }
  const actualReturn = prompt("实际归还日期，晚于结束日期会产生逾期费", new Date().toISOString().slice(0, 10));
  await request(`/api/orders/${id}/return`, {
    method: "POST",
    body: JSON.stringify({ damagedItems: damaged, actualReturn, note: "前端登记归还" }),
  });
  toast("归还已登记，库存已恢复并重算损耗/逾期。");
  loadOverview();
  refreshCalendarIfVisible();
}

async function settleOrder(id) {
  const note = prompt("结算备注", "财务确认应收和押金退还");
  await request(`/api/orders/${id}/settle`, { method: "POST", body: JSON.stringify({ note }) });
  toast("订单已结算。");
  loadOverview();
  refreshCalendarIfVisible();
}

async function cancelOrder(id) {
  const fee = Number(prompt("取消费，不能超过押金", "300") || 0);
  const reason = prompt("取消原因", "客户调整活动计划");
  await request(`/api/orders/${id}/cancel`, { method: "POST", body: JSON.stringify({ fee, reason }) });
  toast("订单已取消，已出库订单会恢复库存。");
  loadOverview();
  refreshCalendarIfVisible();
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await response.json();
  if (!response.ok) {
    toast(data.error || "请求失败");
    throw new Error(data.error || "request failed");
  }
  return data;
}

function toast(message) {
  const box = document.getElementById("toast");
  box.textContent = message;
  box.hidden = false;
  clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(() => {
    box.hidden = true;
  }, 2600);
}

function buildCalendarMatrix() {
  const { viewStartDate, visibleDays } = state.calendar;
  const viewEndDate = addDays(viewStartDate, visibleDays - 1);
  const viewStartKey = formatDateKey(viewStartDate);
  const viewEndKey = formatDateKey(viewEndDate);

  const dateCols = [];
  eachDay(viewStartKey, viewEndKey, (key, d) => {
    dateCols.push({ key, date: d });
  });

  const equipmentMap = new Map();
  state.inventory.forEach((eq) => {
    equipmentMap.set(eq.id, { ...eq });
  });

  const matrix = {};
  state.inventory.forEach((eq) => {
    matrix[eq.id] = {};
    dateCols.forEach((col) => {
      matrix[eq.id][col.key] = {
        dateKey: col.key,
        occupiedOrders: [],
        reservedOrders: [],
      };
    });
  });

  const relevantStatuses = new Set(["reserved", "outbound"]);
  state.orders.forEach((order) => {
    if (!relevantStatuses.has(order.status)) return;

    const orderStart = order.startDate;
    const orderEnd = order.endDate;

    const effStart = orderStart >= viewStartKey ? orderStart : viewStartKey;
    const effEnd = orderEnd <= viewEndKey ? orderEnd : viewEndKey;
    if (effStart > effEnd) return;

    order.lines.forEach((line) => {
      if (!matrix[line.equipmentId]) return;

      eachDay(effStart, effEnd, (key) => {
        if (!matrix[line.equipmentId][key]) return;
        const cell = matrix[line.equipmentId][key];
        const cellOrder = {
          orderId: order.id,
          clientName: order.clientName,
          eventName: order.eventName,
          quantity: line.quantity,
          status: order.status,
        };
        if (order.status === "outbound") {
          cell.occupiedOrders.push(cellOrder);
        } else if (order.status === "reserved") {
          cell.reservedOrders.push(cellOrder);
        }
      });
    });
  });

  return { dateCols, matrix, equipmentMap };
}

function classifyCell(cell) {
  const occ = cell.occupiedOrders.length;
  const res = cell.reservedOrders.length;
  if (occ === 0 && res === 0) return "empty";
  if (occ > 0 && res > 0) return "conflict";
  if (occ > 1) return "multi-occupied";
  if (res > 1) return "multi-reserved";
  if (occ === 1) return "occupied";
  if (res === 1) return "reserved";
  return "empty";
}

function cellTotalOrders(cell) {
  return cell.occupiedOrders.length + cell.reservedOrders.length;
}

function cellAllOrders(cell) {
  return [...cell.occupiedOrders, ...cell.reservedOrders];
}

function renderCalendar() {
  const container = document.getElementById("calendar");
  if (!container) return;
  if (state.inventory.length === 0) {
    container.innerHTML = `<div class="calendar-empty">暂无设备数据，请刷新重试。</div>`;
    return;
  }

  const { dateCols, matrix, equipmentMap } = buildCalendarMatrix();
  const todayKey = formatDateKey(startOfToday());

  const weekLabels = ["日", "一", "二", "三", "四", "五", "六"];
  let lastMonth = -1;

  let theadHtml = `<thead><tr><th class="equip-col">设备 / 日期</th>`;
  dateCols.forEach((col) => {
    const d = col.date;
    const isToday = col.key === todayKey;
    const dayOfWeek = d.getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const month = d.getMonth();
    let monthHeader = "";
    if (month !== lastMonth) {
      lastMonth = month;
      monthHeader = `<span class="cal-day-label">${d.getMonth() + 1}月</span>`;
    }
    theadHtml += `<th class="${isWeekend ? "weekend" : ""} ${isToday ? "today-col" : ""}">
      ${monthHeader}
      <span class="cal-day-num">${d.getDate()}</span>
      <span class="cal-day-label">${weekLabels[dayOfWeek]}</span>
    </th>`;
  });
  theadHtml += `</tr></thead>`;

  let tbodyHtml = `<tbody>`;
  state.inventory.forEach((eq) => {
    const row = matrix[eq.id];
    tbodyHtml += `<tr><td class="equip-col">
      <span class="equip-name" title="${eq.name}">${eq.name}</span>
      <span class="equip-stock">可用 ${eq.available}/${eq.stock}</span>
    </td>`;

    dateCols.forEach((col) => {
      const cell = row[col.key];
      const cls = classifyCell(cell);
      const total = cellTotalOrders(cell);
      const d = col.date;
      const isToday = col.key === todayKey;
      const isWeekend = d.getDay() === 0 || d.getDay() === 6;

      let cellClasses = ["cal-cell"];
      if (cls === "empty") cellClasses.push("cal-cell-empty");
      if (isWeekend) cellClasses.push("cal-cell-weekend");
      if (isToday) cellClasses.push("cal-cell-today");

      let blockHtml = "";
      let badgeHtml = "";
      let popupHtml = "";

      if (cls !== "empty") {
        let blockClass = "cal-block";
        let blockText = "";
        if (cls === "occupied") {
          blockClass += " occupied";
          blockText = "占用中";
        } else if (cls === "reserved") {
          blockClass += " reserved";
          blockText = "预定中";
        } else if (cls === "conflict") {
          blockClass += " conflict";
          blockText = "冲突";
        } else if (cls === "multi-occupied") {
          blockClass += " multi-occupied";
          blockText = "占用×" + cell.occupiedOrders.length;
        } else if (cls === "multi-reserved") {
          blockClass += " multi-reserved";
          blockText = "预定×" + cell.reservedOrders.length;
        }
        blockHtml = `<div class="${blockClass}">${blockText}</div>`;

        if (total > 1) {
          badgeHtml = `<span class="cal-badge">${total}</span>`;
        }

        popupHtml = renderCellPopup(eq, col.key, cell);
      }

      const clickAttr = cls !== "empty"
        ? `onclick="jumpToOrder('${eq.id}','${col.key}')"`
        : "";

      tbodyHtml += `<td class="${cellClasses.join(" ")}" ${clickAttr}>
        ${blockHtml}
        ${badgeHtml}
        ${popupHtml}
      </td>`;
    });

    tbodyHtml += `</tr>`;
  });
  tbodyHtml += `</tbody>`;

  container.innerHTML = `<table class="calendar-table">${theadHtml}${tbodyHtml}</table>
    <div class="calendar-scroll-hint">← 横向滚动查看更多日期，可点击「下一周」继续向后延伸 →</div>`;

  setTimeout(() => {
    const el = document.getElementById("calendar");
    if (el && el.querySelector(".today-col")) {
      const idx = [...el.querySelectorAll("thead th")].findIndex((th) => th.classList.contains("today-col"));
      if (idx > 2) {
        el.scrollLeft = idx * 42 - 200;
      }
    }
  }, 30);
}

function renderCellPopup(eq, dateKey, cell) {
  const allOrders = cellAllOrders(cell);
  const d = parseDateKey(dateKey);
  const dateStr = `${d.getMonth() + 1}月${d.getDate()}日`;
  const ordersHtml = allOrders.map((o) => {
    const tag = o.status === "outbound"
      ? `<span class="tag occupied">占用中</span>`
      : `<span class="tag reserved">预定中</span>`;
    const equip = state.inventory.find((e) => e.id === eq.id);
    const eqName = equip ? equip.name : eq.id;
    return `<span class="cal-popup-order">${tag}<strong>${o.orderId}</strong> ${o.clientName}｜${o.eventName}<br>　${eqName} × ${o.quantity}</span>`;
  }).join("");
  return `<div class="cal-cell-popup">
    <div class="cal-popup-title">${dateStr}｜${eq.name}</div>
    ${ordersHtml}
  </div>`;
}

function jumpToOrder(equipmentId, dateKey) {
  const row = state.calendar._matrix ? state.calendar._matrix[equipmentId] : null;
  const { matrix } = buildCalendarMatrix();
  const cell = matrix[equipmentId] && matrix[equipmentId][dateKey];
  if (!cell || cellTotalOrders(cell) === 0) return;

  const allOrders = cellAllOrders(cell);
  const orderId = allOrders[0].orderId;

  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === "orders"));
  document.querySelectorAll(".tab-content").forEach((c) => c.classList.toggle("active", c.id === "tab-orders"));
  document.getElementById("statusFilter").value = "";
  renderOrders();

  setTimeout(() => {
    const orderCards = document.querySelectorAll(".order");
    let found = null;
    orderCards.forEach((card) => {
      const h3 = card.querySelector("h3");
      if (h3 && h3.textContent.startsWith(orderId + "·")) {
        found = card;
      } else if (h3 && h3.textContent.includes(orderId)) {
        found = card;
      }
    });
    if (found) {
      found.scrollIntoView({ behavior: "smooth", block: "center" });
      found.style.transition = "box-shadow 0.4s ease";
      found.style.boxShadow = "0 0 0 3px rgba(36,91,107,0.35), 0 8px 24px rgba(0,0,0,0.08)";
      setTimeout(() => {
        found.style.boxShadow = "";
      }, 2200);
    } else {
      toast(`订单 ${orderId} 不在当前筛选条件中，已切换至全部状态。`);
    }
  }, 80);
}
