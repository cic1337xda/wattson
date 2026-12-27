/**
 * ============================================================================
 * WattsOn — Main Dashboard Application Controller (app.js)
 * ============================================================================
 * Hybrid Architecture:
 *   - Connects to FastAPI backend (/api/v1/auth/me, /api/v1/devices, /ws/telemetry)
 *     when deployed in Docker/production with HttpOnly session cookies.
 *   - Automatically enables Interactive Live Demo Mode when previewed standalone
 *     or before an ESP32 node is paired, using real calibrated WattsOn readings
 *     (237.5 V grid, Fujibin fan 0.300 A, AMG 10W LEDs 0.092 A).
 * ============================================================================
 */

(function () {
  "use strict";

  // ===================== SWAPPABLE SOCKET APPLIANCE CATALOG =====================
  const APPLIANCE_PRESETS = {
    none:      { label: "General Power Outlet",     ratedCurrent: 0.210 },
    fan:       { label: "Stand Fan",                ratedCurrent: 0.300 },
    laptop:    { label: "Laptop Charger",           ratedCurrent: 0.275 },
    phone:     { label: "Phone Fast Charger",       ratedCurrent: 0.088 },
    monitor:   { label: "Desktop Monitor",          ratedCurrent: 0.420 },
    purifier:  { label: "Air Purifier",             ratedCurrent: 0.245 },
    hairdryer: { label: "Hair Dryer",               ratedCurrent: 4.210 },
    kettle:    { label: "Water Heater / Kettle",    ratedCurrent: 6.315 }
  };

  // ===================== CALIBRATED 6-LOAD MODEL =====================
  const INITIAL_LOADS = [
    {
      id: 0,
      code: "R1-Socket1",
      name: "Room 1 · Socket 1",
      applianceType: "none",
      appliance: "General Power Outlet",
      room: 1,
      type: "socket",
      mux: "C0",
      relay: "R5",
      gpio: 26,
      isOn: false,
      ratedCurrent: 0.210,
      current: 0.0,
      power: 0.0,
      kwhToday: 0.38
    },
    {
      id: 1,
      code: "R1-Socket2",
      name: "Room 1 · Socket 2",
      applianceType: "none",
      appliance: "General Power Outlet",
      room: 1,
      type: "socket",
      mux: "C1",
      relay: "R8",
      gpio: 25,
      isOn: true,
      ratedCurrent: 0.210,
      current: 0.210,
      power: 49.9,
      kwhToday: 0.54
    },
    {
      id: 2,
      code: "R2-Socket1",
      name: "Room 2 · Socket 1",
      applianceType: "none",
      appliance: "General Power Outlet",
      room: 2,
      type: "socket",
      mux: "C2",
      relay: "R3",
      gpio: 18,
      isOn: false,
      ratedCurrent: 0.210,
      current: 0.0,
      power: 0.0,
      kwhToday: 0.21
    },
    {
      id: 3,
      code: "R2-Socket2",
      name: "Room 2 · Socket 2",
      applianceType: "none",
      appliance: "General Power Outlet",
      room: 2,
      type: "socket",
      mux: "C3",
      relay: "R4",
      gpio: 27,
      isOn: false,
      ratedCurrent: 0.210,
      current: 0.0,
      power: 0.0,
      kwhToday: 0.11
    },
    {
      id: 4,
      code: "R1-Lamp",
      name: "Room 1 · Ceiling Lamp",
      applianceType: "lamp",
      appliance: "LED Ceiling Lamp (10W)",
      room: 1,
      type: "lamp",
      mux: "C4",
      relay: "R1",
      gpio: 23,
      isOn: true,
      ratedCurrent: 0.092,
      current: 0.092,
      power: 21.8,
      kwhToday: 0.10
    },
    {
      id: 5,
      code: "R2-Lamp",
      name: "Room 2 · Ceiling Lamp",
      applianceType: "lamp",
      appliance: "LED Ceiling Lamp (10W)",
      room: 2,
      type: "lamp",
      mux: "C5",
      relay: "R2",
      gpio: 19,
      isOn: true,
      ratedCurrent: 0.091,
      current: 0.091,
      power: 21.6,
      kwhToday: 0.08
    }
  ];

  // ===================== APPLICATION STATE =====================
  const state = {
    voltage: 237.5,
    loads: INITIAL_LOADS.map((l) => ({ ...l })),
    selectedLoadIdx: 1,
    inspectorMode: "circuit", // "circuit" | "room"
    selectedRoom: 1,
    peakPower: 114.7,
    overloadEnabled: true,
    overloadLimitVA: 1000,
    demoMode: true,
    backendAvailable: false,
    authenticatedUser: null,
    userDevices: [],
    activeDeviceId: null,
    activeDeviceMac: null,
    deviceOnline: false,
    lastTelemetryAt: 0,
    roomLocks: {
      1: { locked: false, reason: "" },
      2: { locked: false, reason: "" }
    },
    monthlyUsage: null,
    schedules: [
      {
        id: 9001,
        name: "Morning Office Startup",
        target_type: "all",
        target_index: null,
        action: "ON",
        time_myt: "08:30",
        days_of_week: [0, 1, 2, 3, 4],
        enabled: true
      },
      {
        id: 9002,
        name: "After-Hours Auto Shutdown",
        target_type: "all",
        target_index: null,
        action: "OFF",
        time_myt: "19:00",
        days_of_week: [0, 1, 2, 3, 4],
        enabled: true
      }
    ],
    deferredInstallPrompt: null,
    adminAuditFilter: "ALL",
    logPage: 1,
    logPageSize: 10,
    ws: null,
    demoTimer: null,
    eventLogs: []
  };

  // ===================== UTILITIES =====================
  function mytTimeString(date = new Date()) {
    return date.toLocaleTimeString("en-GB", {
      timeZone: "Asia/Kuala_Lumpur",
      hour12: false
    });
  }

  function calculateTnbBillRM(kwh) {
    // TNB Malaysia Domestic Tariff (tiered)
    let remaining = Math.max(0, kwh);
    let cost = 0;
    const tiers = [
      { limit: 200, rate: 0.218 },
      { limit: 100, rate: 0.334 },
      { limit: 300, rate: 0.516 },
      { limit: Infinity, rate: 0.546 }
    ];
    for (const tier of tiers) {
      if (remaining <= 0) break;
      const units = Math.min(remaining, tier.limit);
      cost += units * tier.rate;
      remaining -= units;
    }
    return cost;
  }

  function showToast(message, type = "info") {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const el = document.createElement("div");
    el.className = `liquid-glass wattson-toast toast-${type}`;
    const dotColor =
      type === "success" ? "var(--status-ok)" :
      type === "error" ? "var(--status-danger)" :
      "var(--blue-9)";
    el.innerHTML = `<span style="width:8px;height:8px;border-radius:999px;background:${dotColor};flex-shrink:0;"></span><span>${message}</span>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(-6px)";
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  function mytDateTimeString(date = new Date()) {
    return date.toLocaleString("en-GB", {
      timeZone: "Asia/Kuala_Lumpur",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    });
  }

  function appendEventLog(load, action, source = "Web UI") {
    state.eventLogs.unshift({
      time: mytDateTimeString(),
      circuit: load ? load.name : "All Circuits",
      room: load ? `Room ${load.room}` : "Building",
      roomFilter: load ? `room${load.room}` : "all",
      action,
      voltage: state.voltage.toFixed(1) + " V",
      current: load ? load.current.toFixed(3) + " A" : getTotalCurrent().toFixed(3) + " A",
      power: load ? load.power.toFixed(1) + " VA" : getTotalPower().toFixed(1) + " VA",
      source
    });
    if (state.eventLogs.length > 2000) state.eventLogs.pop();
    renderEventLogTable();
  }

  function buildDemo30DayEvents() {
    const out = [];
    const now = new Date();
    const circuits = [
      { name: "Room 1 · Socket 1",     room: "Room 1", rf: "room1", cur: 0.420, src: "Web UI" },
      { name: "Room 1 · Socket 2",     room: "Room 1", rf: "room1", cur: 0.301, src: "Web UI" },
      { name: "Room 1 · Ceiling Lamp", room: "Room 1", rf: "room1", cur: 0.092, src: "Schedule" },
      { name: "Room 2 · Socket 1",     room: "Room 2", rf: "room2", cur: 0.275, src: "Web UI" },
      { name: "Room 2 · Socket 2",     room: "Room 2", rf: "room2", cur: 0.245, src: "3D Twin" },
      { name: "Room 2 · Ceiling Lamp", room: "Room 2", rf: "room2", cur: 0.091, src: "Schedule" }
    ];
    for (let offset = 0; offset < 30; offset++) {
      const d = new Date(now.getTime() - offset * 86400000);
      const isWknd = d.getDay() === 0 || d.getDay() === 6;
      const slots = isWknd
        ? [[11, 20, 1, true], [14, 40, 2, true], [17, 15, 1, false], [18, 5, 2, false]]
        : [
            [18, 42, 5, false], [18, 15, 2, false], [17, 50, 0, false], [17, 22, 1, false],
            [13, 18, 4, true],  [10, 12, 3, true],  [9, 25, 1, true],   [9, 5, 5, true],
            [8, 32, 0, true],   [8, 10, 2, true]
          ];
      for (const [hr, mn, ci, on] of slots) {
        const ts = new Date(d);
        ts.setHours(hr, mn, (offset * 7 + ci * 11) % 59, 0);
        if (ts > now) continue;
        const c = circuits[ci];
        const v = 236.5 + ((offset + ci) % 5) * 0.4;
        const cur = on ? c.cur : 0;
        const pwr = cur * v;
        out.push({
          time: mytDateTimeString(ts),
          circuit: c.name,
          room: c.room,
          roomFilter: c.rf,
          action: on ? "TURN ON" : "TURN OFF",
          voltage: `${v.toFixed(1)} V`,
          current: `${cur.toFixed(3)} A`,
          power: `${pwr.toFixed(1)} VA`,
          source: c.src
        });
      }
    }
    return out;
  }

  function getTotalPower() {
    return state.loads.reduce((sum, l) => sum + (l.isOn ? l.power : 0), 0);
  }

  function getTotalCurrent() {
    return state.loads.reduce((sum, l) => sum + (l.isOn ? l.current : 0), 0);
  }

  function getTotalKwhToday() {
    return state.loads.reduce((sum, l) => sum + l.kwhToday, 0);
  }

  // ===================== THEME ENGINE =====================
  function applyTheme(dark) {
    document.body.classList.toggle("dark", dark);
    document.body.classList.toggle("light", !dark);
    const sun = document.getElementById("icon-sun");
    const moon = document.getElementById("icon-moon");
    if (sun) sun.style.display = dark ? "block" : "none";
    if (moon) moon.style.display = dark ? "none" : "block";
    try {
      localStorage.setItem("wattson_theme", dark ? "dark" : "light");
    } catch (_) {}
    if (window.WattsOn3D) window.WattsOn3D.setTheme(dark);
    if (window.WattsOnCharts) window.WattsOnCharts.refreshTheme(state.loads);
  }

  function initTheme() {
    let saved = "dark";
    try {
      saved = localStorage.getItem("wattson_theme") || "dark";
    } catch (_) {}
    applyTheme(saved === "dark");
  }

  // ===================== SCROLL-DRIVEN 3D SHRINK (MyoMotion Style) =====================
  function initScrollShrink() {
    const heroFrame = document.getElementById("hero-3d-frame");
    const dock = document.getElementById("studio-bottom-dock");
    const navOffice = document.getElementById("nav-office");
    const navAnalytics = document.getElementById("nav-analytics");
    let ticking = false;

    function updateOnScroll() {
      ticking = false;
      if (window.innerWidth <= 1120) {
        if (heroFrame) {
          heroFrame.style.transform = "";
          heroFrame.style.borderRadius = "";
          heroFrame.style.opacity = "";
        }
        return;
      }

      const y = window.scrollY || 0;
      const vh = window.innerHeight || 900;
      const progress = Math.min(1, Math.max(0, y / (vh * 0.72)));

      if (heroFrame) {
        const scale = 1 - progress * 0.14;
        const translateY = -progress * 44;
        const radius = progress * 28;
        const opacity = 1 - progress * 0.58;
        heroFrame.style.transform = `translate3d(0, ${translateY.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
        heroFrame.style.borderRadius = `${radius.toFixed(1)}px`;
        heroFrame.style.opacity = opacity.toFixed(3);
      }

      if (dock) {
        dock.classList.toggle("is-hidden", progress > 0.25);
      }

      if (navOffice && navAnalytics) {
        const inAnalytics = progress > 0.55;
        navOffice.classList.toggle("active", !inAnalytics);
        navAnalytics.classList.toggle("active", inAnalytics);
      }
    }

    window.addEventListener("scroll", () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(updateOnScroll);
      }
    }, { passive: true });
    window.addEventListener("resize", updateOnScroll);
  }

  // ===================== UI RENDERERS =====================
  function buildSwitchboardLists() {
    const r1Host = document.getElementById("room1-load-list");
    const r2Host = document.getElementById("room2-load-list");
    if (!r1Host || !r2Host) return;
    r1Host.innerHTML = "";
    r2Host.innerHTML = "";

    const lampIcon = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>`;
    const plugIcon = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/></svg>`;

    state.loads.forEach((load) => {
      const row = document.createElement("div");
      row.className = `load-row-item ${load.isOn ? "is-on" : ""} ${load.type === "lamp" ? "is-lamp" : ""} ${state.selectedLoadIdx === load.id ? "is-selected" : ""}`;
      row.dataset.loadId = String(load.id);

      row.innerHTML = `
        <div class="load-row-left">
          <div class="load-icon-badge">${load.type === "lamp" ? lampIcon : plugIcon}</div>
          <div class="load-row-meta">
            <span class="load-row-name">${load.name}</span>
            <span class="load-row-sub mono" id="row-metric-${load.id}">${load.isOn ? `${load.power.toFixed(1)} VA · ${load.current.toFixed(3)} A` : "OFF · 0.0 VA"}</span>
          </div>
        </div>
        <button type="button" class="ios-switch ${load.isOn ? "on" : ""}" id="row-switch-${load.id}" aria-label="Toggle ${load.name}"></button>
      `;

      row.addEventListener("click", (e) => {
        if (e.target.closest(".ios-switch")) return;
        selectLoad(load.id);
      });

      const sw = row.querySelector(".ios-switch");
      sw.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleLoad(load.id);
      });

      if (load.room === 1) r1Host.appendChild(row);
      else r2Host.appendChild(row);
    });
  }

  function renderAllTelemetry() {
    const totalP = getTotalPower();
    const totalI = getTotalCurrent();
    const totalKwh = getTotalKwhToday();
    const todayRM = calculateTnbBillRM(totalKwh);
    const monthlyKwh = totalKwh * 30;
    const monthlyRM = calculateTnbBillRM(monthlyKwh);
    const activeCount = state.loads.filter((l) => l.isOn).length;
    const r1On = state.loads.filter((l) => l.room === 1 && l.isOn).length;
    const r2On = state.loads.filter((l) => l.room === 2 && l.isOn).length;

    if (totalP > state.peakPower) state.peakPower = totalP;

    const r1Power = state.loads.filter((l) => l.room === 1).reduce((s, l) => s + (l.isOn ? l.power : 0), 0);
    const r2Power = state.loads.filter((l) => l.room === 2).reduce((s, l) => s + (l.isOn ? l.power : 0), 0);

    // Left HUD Hero (kW + VA + kWh)
    setText("hud-voltage-badge", `${state.voltage.toFixed(1)} V`);
    setText("hud-total-kw", (totalP / 1000).toFixed(3));
    setText("hud-total-power-va", `${totalP.toFixed(1)} VA`);
    setText("hud-active-count", `${activeCount} / 6 ON`);
    setText("hud-total-current", `${totalI.toFixed(3)} A`);
    setText("hud-today-kwh", `${totalKwh.toFixed(2)} kWh`);
    setText("hud-today-rm", `RM ${todayRM.toFixed(2)}`);
    setText("r1-subtotal", `${(r1Power / 1000).toFixed(3)} kW`);
    setText("r2-subtotal", `${(r2Power / 1000).toFixed(3)} kW`);
    setText("r1-live-kw", `${(r1Power / 1000).toFixed(3)} kW`);
    setText("r2-live-kw", `${(r2Power / 1000).toFixed(3)} kW`);

    // Switchboard Room Header highlight & Room Lock Badges
    document.getElementById("r1-group-header")?.classList.toggle("is-room-selected", state.inspectorMode === "room" && state.selectedRoom === 1);
    document.getElementById("r2-group-header")?.classList.toggle("is-room-selected", state.inspectorMode === "room" && state.selectedRoom === 2);

    const r1SwBadge = document.getElementById("r1-sw-lock-badge");
    const r2SwBadge = document.getElementById("r2-sw-lock-badge");
    if (r1SwBadge) r1SwBadge.style.display = state.roomLocks[1].locked ? "inline-flex" : "none";
    if (r2SwBadge) r2SwBadge.style.display = state.roomLocks[2].locked ? "inline-flex" : "none";

    state.loads.forEach((load) => {
      const roomLocked = !!state.roomLocks[load.room]?.locked;
      const row = document.querySelector(`.load-row-item[data-load-id="${load.id}"]`);
      if (row) {
        row.classList.toggle("is-on", load.isOn && !roomLocked);
        row.classList.toggle("is-selected", state.inspectorMode === "circuit" && state.selectedLoadIdx === load.id);
        row.classList.toggle("is-room-locked", roomLocked);
      }
      const sw = document.getElementById(`row-switch-${load.id}`);
      if (sw) sw.classList.toggle("on", load.isOn && !roomLocked);
      const tagPrefix = (load.type === "socket" && load.applianceType && load.applianceType !== "none")
        ? `${load.appliance} · `
        : "";
      setText(
        `row-metric-${load.id}`,
        roomLocked
          ? "LOCKED BY ADMIN"
          : (load.isOn ? `${tagPrefix}${(load.power / 1000).toFixed(3)} kW` : `${tagPrefix}OFF`)
      );
    });

    // Right HUD Inspector (Room Mode vs Circuit Mode)
    const appWrap = document.getElementById("insp-appliance-wrap");
    const roomBreakdown = document.getElementById("insp-room-breakdown");
    const toggleBtn = document.getElementById("btn-insp-toggle");
    const roomActions = document.getElementById("insp-room-actions");
    const statePill = document.getElementById("insp-state-pill");

    if (state.inspectorMode === "room") {
      const rm = state.selectedRoom === 2 ? 2 : 1;
      const rmLoads = state.loads.filter((l) => l.room === rm);
      const rmLocked = !!state.roomLocks[rm]?.locked;
      const rmPower = rm === 1 ? r1Power : r2Power;
      const rmCurrent = rmLoads.reduce((s, l) => s + (l.isOn ? l.current : 0), 0);
      const rmActiveCount = rmLoads.filter((l) => l.isOn).length;
      const rmTodayKwh = rmLoads.reduce((s, l) => s + l.kwhToday, 0);
      const rmMonthly = state.monthlyUsage ? (rm === 1 ? state.monthlyUsage.room1 : state.monthlyUsage.room2) : null;

      setText("insp-room-label", `ROOM ${rm} · 3D AREA SELECTED`);
      setText("insp-hw-badge", "3 CIRCUITS");
      setText("insp-load-name", rm === 1 ? "Room 1 · Workspace" : "Room 2 · Studio Suite");
      setText(
        "insp-appliance-desc",
        rmLocked
          ? `Locked: ${state.roomLocks[rm].reason || "Admin Penalty"}`
          : `Active circuits: ${rmActiveCount} / 3 · Click a row to drill in`
      );

      if (appWrap) appWrap.style.display = "none";
      if (roomBreakdown) roomBreakdown.style.display = "flex";
      if (toggleBtn) toggleBtn.style.display = "none";
      if (roomActions) roomActions.style.display = "grid";

      setText("insp-m1-lbl", "Room kW");
      setText("insp-power-kw", `${(rmPower / 1000).toFixed(3)} kW`);
      setText("insp-m2-lbl", "Current");
      setText("insp-current", `${rmCurrent.toFixed(3)} A`);
      setText("insp-m3-lbl", "Apparent");
      setText("insp-power", `${rmPower.toFixed(1)} VA`);
      setText("insp-wave-label", `Room ${rm} Live Power Trend`);
      setText("insp-kwh-today", `${rmTodayKwh.toFixed(2)} kWh today · ${state.voltage.toFixed(1)} V`);

      if (statePill) {
        if (rmLocked) {
          statePill.textContent = "LOCKED";
          statePill.className = "pill-badge danger";
        } else {
          statePill.textContent = rmActiveCount > 0 ? `${rmActiveCount}/3 ON` : "OFF";
          statePill.className = `pill-badge ${rmActiveCount > 0 ? "ok" : ""}`;
        }
      }

      if (rmMonthly) {
        setText("insp-room-30d-total", `${rmMonthly.total_kwh.toFixed(1)} kWh · RM ${rmMonthly.est_cost_rm.toFixed(2)}`);
      } else {
        setText("insp-room-30d-total", `${rmTodayKwh.toFixed(2)} kWh today`);
      }

      const chipsHost = document.getElementById("insp-room-circuits");
      if (chipsHost) {
        const s1Idx = rm === 1 ? 0 : 2;
        const s2Idx = rm === 1 ? 1 : 3;
        const lpIdx = rm === 1 ? 4 : 5;
        const items = [
          { idx: s1Idx, label: "Socket 1", kwh30: rmMonthly ? rmMonthly.socket1_kwh : state.loads[s1Idx].kwhToday },
          { idx: s2Idx, label: "Socket 2", kwh30: rmMonthly ? rmMonthly.socket2_kwh : state.loads[s2Idx].kwhToday },
          { idx: lpIdx, label: "Ceiling Lamp", kwh30: rmMonthly ? rmMonthly.lamp_kwh : state.loads[lpIdx].kwhToday }
        ];
        chipsHost.innerHTML = items.map((it) => {
          const ld = state.loads[it.idx];
          const liveKw = ((ld.isOn ? ld.power : 0) / 1000).toFixed(3);
          const statusDot = ld.isOn
            ? `<span style="color:var(--status-ok); font-weight:700;">ON</span>`
            : `<span style="color:var(--gray-11);">OFF</span>`;
          return `
            <button type="button" class="room-insp-chip" data-drill-load="${it.idx}">
              <span>${it.label} &middot; ${statusDot}</span>
              <span class="mono" style="color:var(--gray-12);">${liveKw} kW &middot; ${Number(it.kwh30).toFixed(1)} kWh</span>
            </button>
          `;
        }).join("");
        chipsHost.querySelectorAll("[data-drill-load]").forEach((btn) => {
          btn.addEventListener("click", () => selectLoad(Number(btn.dataset.drillLoad)));
        });
      }

      const btnRoomOn = document.getElementById("btn-insp-room-on");
      const btnRoomOff = document.getElementById("btn-insp-room-off");
      if (btnRoomOn) {
        btnRoomOn.disabled = rmLocked;
        btnRoomOn.textContent = rmLocked ? "Locked" : `Room ${rm} ON`;
      }
      if (btnRoomOff) {
        btnRoomOff.disabled = rmLocked;
        btnRoomOff.textContent = `Room ${rm} OFF`;
      }
    } else {
      const sel = state.loads[state.selectedLoadIdx];
      if (sel) {
        const selLocked = !!state.roomLocks[sel.room]?.locked;
        setText("insp-room-label", sel.room === 1 ? "Room 1 · Workspace" : "Room 2 · Studio Suite");
        setText("insp-hw-badge", `${sel.mux} · ${sel.relay} · GPIO${sel.gpio}`);
        setText("insp-load-name", sel.name);
        setText("insp-appliance-desc", selLocked ? `Locked: ${state.roomLocks[sel.room].reason || "Admin Penalty"}` : sel.appliance);

        if (roomBreakdown) roomBreakdown.style.display = "none";
        if (roomActions) roomActions.style.display = "none";
        if (toggleBtn) toggleBtn.style.display = "inline-flex";

        setText("insp-m1-lbl", "Power (kW)");
        setText("insp-power-kw", `${((sel.isOn ? sel.power : 0) / 1000).toFixed(3)} kW`);
        setText("insp-m2-lbl", "Current");
        setText("insp-current", `${(sel.isOn ? sel.current : 0).toFixed(3)} A`);
        setText("insp-m3-lbl", "Apparent");
        setText("insp-power", `${(sel.isOn ? sel.power : 0).toFixed(1)} VA`);
        setText("insp-wave-label", "Live Load Waveform");
        setText("insp-kwh-today", `${sel.kwhToday.toFixed(2)} kWh today · ${state.voltage.toFixed(1)} V`);

        if (appWrap) {
          if (sel.type === "socket") {
            appWrap.style.display = "block";
            syncCustomSelect("cs-appliance", sel.applianceType || "none");
          } else {
            appWrap.style.display = "none";
            closeAllCustomSelects();
          }
        }

        if (statePill) {
          if (selLocked) {
            statePill.textContent = "LOCKED";
            statePill.className = "pill-badge danger";
          } else {
            statePill.textContent = sel.isOn ? "ON" : "OFF";
            statePill.className = `pill-badge ${sel.isOn ? (sel.type === "lamp" ? "warn" : "ok") : ""}`;
          }
        }

        if (toggleBtn) {
          if (selLocked) {
            toggleBtn.textContent = `Room ${sel.room} Locked by Admin`;
            toggleBtn.className = "liquid-btn btn-danger";
            toggleBtn.disabled = true;
          } else {
            toggleBtn.disabled = false;
            toggleBtn.textContent = sel.isOn ? `Turn OFF ${sel.code}` : `Turn ON ${sel.code}`;
            toggleBtn.className = `liquid-btn ${sel.isOn ? "btn-danger" : "btn-primary"}`;
          }
        }
      }
    }

    // Overload Guard Progress Bar
    const ratio = Math.min(100, (totalP / Math.max(1, state.overloadLimitVA)) * 100);
    const bar = document.getElementById("hud-load-bar");
    if (bar) {
      bar.style.width = `${ratio.toFixed(1)}%`;
      bar.style.background =
        ratio > 85 ? "var(--status-danger)" :
        ratio > 65 ? "var(--status-warn)" :
        "var(--blue-9)";
    }
    setText("hud-cutoff-val", `${state.overloadLimitVA} VA`);
    const guardPill = document.getElementById("guard-status-pill");
    if (guardPill) {
      guardPill.textContent = state.overloadEnabled ? "Armed" : "Bypassed";
      guardPill.className = `pill-badge ${state.overloadEnabled ? "ok" : "warn"}`;
    }

    // Analytics Sheet Mini Bar & KPIs (30-Day Monthly Totals + Live kW)
    setText("mini-voltage", `${state.voltage.toFixed(1)} V`);
    setText("mini-power", `${(totalP / 1000).toFixed(3)} kW (${totalP.toFixed(1)} VA)`);
    setText("mini-current", `${totalI.toFixed(3)} A`);
    setText("mini-active", `${activeCount} / 6`);

    const m = state.monthlyUsage;
    const displayKwh = m ? m.total_kwh : monthlyKwh;
    const displayBill = m ? m.total_bill_rm : monthlyRM;
    const displayPeak = m ? Math.max(m.peak_power_va, state.peakPower) : state.peakPower;

    setText("kpi-kwh", `${displayKwh.toFixed(1)} kWh`);
    setText("kpi-today-sub", `Live: ${(totalP / 1000).toFixed(3)} kW · Today: ${totalKwh.toFixed(2)} kWh`);
    setText("kpi-cost", `RM ${displayBill.toFixed(2)}`);
    setText("kpi-monthly-proj", displayKwh > 200 ? "Tier 1 + Tier 2 TNB rate" : "Tier 1 domestic rate");
    setText("kpi-peak", `${(displayPeak / 1000).toFixed(3)} kW`);
    setText("kpi-peak-va", `${displayPeak.toFixed(1)} VA max simultaneous`);
    setText("kpi-active", `${activeCount} / 6`);
    const activeSub = document.querySelector("#kpi-active + .kpi-sub");
    if (activeSub) activeSub.textContent = `Room 1 (${r1On}) · Room 2 (${r2On})`;

    setText("tariff-monthly-est", `${displayKwh.toFixed(1)} kWh · RM ${displayBill.toFixed(2)}`);

    // Push to 3D Twin & Inspector Sparkline
    if (window.WattsOn3D) {
      window.WattsOn3D.updateState(state.loads);
      if (state.inspectorMode === "room") {
        window.WattsOn3D.setSelectedRoom(state.selectedRoom);
      } else {
        window.WattsOn3D.setSelectedRoom(null);
        window.WattsOn3D.setSelectedLoad(state.selectedLoadIdx);
      }
    }
    if (window.WattsOnCharts) {
      if (state.inspectorMode === "room") {
        window.WattsOnCharts.drawRoomSparkline(state.selectedRoom);
      } else {
        const sel = state.loads[state.selectedLoadIdx];
        if (sel) window.WattsOnCharts.drawInspectorSparkline(sel.id, sel.type === "lamp");
      }
    }
  }

  function renderEventLogTable() {
    const tbody = document.getElementById("event-log-tbody");
    const mobList = document.getElementById("mobile-log-list");
    const filter = document.getElementById("cs-log-filter")?.dataset.value || "all";
    const rows = state.eventLogs.filter((r) => filter === "all" || r.roomFilter === filter);

    const total = rows.length;
    const perPage = Math.max(1, Number(state.logPageSize) || 10);
    const totalPages = Math.max(1, Math.ceil(total / perPage));
    if (state.logPage > totalPages) state.logPage = totalPages;
    if (state.logPage < 1) state.logPage = 1;

    const startIdx = (state.logPage - 1) * perPage;
    const endIdx = Math.min(total, startIdx + perPage);
    const slice = rows.slice(startIdx, endIdx);

    setText(
      "log-page-summary",
      total === 0 ? "Showing 0 of 0 events" : `Showing ${startIdx + 1}–${endIdx} of ${total} events`
    );
    setText("log-page-indicator", `Page ${state.logPage} / ${totalPages}`);
    const prevBtn = document.getElementById("btn-log-prev");
    const nextBtn = document.getElementById("btn-log-next");
    if (prevBtn) prevBtn.disabled = state.logPage <= 1;
    if (nextBtn) nextBtn.disabled = state.logPage >= totalPages;

    if (total === 0) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; color:var(--gray-11); padding:24px;">No switch events recorded yet.</td></tr>`;
      if (mobList) mobList.innerHTML = `<div style="text-align:center; color:var(--gray-11); padding:20px; font-size:12.5px;">No switch events recorded yet.</div>`;
      return;
    }

    if (tbody) {
      tbody.innerHTML = slice.map((r) => {
        const badgeClass =
          r.action.includes("TRIP") || (r.action.includes("LOCK") && !r.action.includes("UNLOCK")) ? "danger" :
          r.action.includes("ON") || r.action.includes("UNLOCK") ? "ok" : "";
        return `
          <tr>
            <td class="mono">${r.time}</td>
            <td><strong>${r.circuit}</strong></td>
            <td>${r.room}</td>
            <td><span class="pill-badge ${badgeClass}">${r.action}</span></td>
            <td class="mono">${r.voltage}</td>
            <td class="mono">${r.current}</td>
            <td class="mono">${r.power}</td>
            <td style="color:var(--gray-11);">${r.source}</td>
          </tr>
        `;
      }).join("");
    }

    if (mobList) {
      mobList.innerHTML = slice.map((r) => {
        const badgeClass =
          r.action.includes("TRIP") || (r.action.includes("LOCK") && !r.action.includes("UNLOCK")) ? "danger" :
          r.action.includes("ON") || r.action.includes("UNLOCK") ? "ok" : "";
        return `
          <article class="mobile-log-card">
            <div class="mobile-log-top">
              <span class="mobile-log-circuit">${r.circuit}</span>
              <span class="pill-badge ${badgeClass}">${r.action}</span>
            </div>
            <div class="mobile-log-metrics">
              <div class="mobile-log-pill">
                <span>Voltage</span>
                <strong class="mono">${r.voltage}</strong>
              </div>
              <div class="mobile-log-pill">
                <span>Current</span>
                <strong class="mono">${r.current}</strong>
              </div>
              <div class="mobile-log-pill">
                <span>Power</span>
                <strong class="mono">${r.power}</strong>
              </div>
            </div>
            <div class="mobile-log-meta">
              <span class="mono">${r.time} MYT</span>
              <span>${r.room} &middot; ${r.source}</span>
            </div>
          </article>
        `;
      }).join("");
    }
  }

  function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  }

  // ===================== BESPOKE LIQUID GLASS CUSTOM SELECT =====================
  function closeAllCustomSelects(exceptEl = null) {
    document.querySelectorAll(".custom-select.open").forEach((el) => {
      if (el !== exceptEl) {
        el.classList.remove("open");
        el.querySelector(".custom-select-trigger")?.setAttribute("aria-expanded", "false");
      }
    });
  }

  function syncCustomSelect(id, value) {
    const root = document.getElementById(id);
    if (!root) return;
    root.dataset.value = value;
    let activeLabel = "";
    root.querySelectorAll(".custom-select-option").forEach((opt) => {
      const match = opt.dataset.val === value;
      opt.classList.toggle("selected", match);
      opt.setAttribute("aria-selected", match ? "true" : "false");
      if (match) {
        activeLabel = opt.querySelector(".cs-opt-left")?.textContent?.trim() || opt.textContent.trim();
      }
    });
    const lbl = root.querySelector(".cs-label");
    if (lbl && activeLabel) lbl.textContent = activeLabel;
  }

  function initCustomSelect(id, onChange) {
    const root = document.getElementById(id);
    if (!root) return;
    const trigger = root.querySelector(".custom-select-trigger");
    trigger?.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = !root.classList.contains("open");
      closeAllCustomSelects(root);
      root.classList.toggle("open", willOpen);
      trigger.setAttribute("aria-expanded", willOpen ? "true" : "false");
    });

    root.querySelectorAll(".custom-select-option").forEach((opt) => {
      opt.addEventListener("click", (e) => {
        e.stopPropagation();
        const val = opt.dataset.val;
        syncCustomSelect(id, val);
        closeAllCustomSelects();
        if (typeof onChange === "function") onChange(val);
      });
    });
  }

  // ===================== SOCKET APPLIANCE SELECTOR =====================
  function getApplianceStorageKey() {
    const uid = state.authenticatedUser?.id ? `u${state.authenticatedUser.id}` : "guest";
    const dev = state.activeDeviceMac ? state.activeDeviceMac.replace(/:/g, "") : "demo";
    return `wattson_socket_appliances_${uid}_${dev}`;
  }

  function applySocketAppliance(idx, applianceType, persist = true) {
    const load = state.loads[idx];
    if (!load || load.type !== "socket") return;
    const preset = APPLIANCE_PRESETS[applianceType] || APPLIANCE_PRESETS.none;
    load.applianceType = APPLIANCE_PRESETS[applianceType] ? applianceType : "none";
    load.appliance = preset.label;
    load.ratedCurrent = preset.ratedCurrent;

    if (load.isOn && state.demoMode) {
      load.current = load.ratedCurrent * (0.985 + Math.random() * 0.03);
      load.power = load.current * state.voltage;
    }

    if (window.WattsOn3D) {
      window.WattsOn3D.setSocketAppliance(idx, load.applianceType);
    }

    if (persist) {
      try {
        const saved = {};
        state.loads.slice(0, 4).forEach((l) => { saved[l.id] = l.applianceType; });
        localStorage.setItem(getApplianceStorageKey(), JSON.stringify(saved));
      } catch (_) {}
      showToast(`${load.name}: set to ${preset.label}`, "info");
    }

    renderAllTelemetry();
    if (load.isOn) checkOverloadGuard();
  }

  function restoreSavedSocketAppliances() {
    // First reset all 4 sockets cleanly so switching accounts never leaks appliances
    for (let i = 0; i < 4; i++) {
      applySocketAppliance(i, "none", false);
    }
    try {
      const raw = localStorage.getItem(getApplianceStorageKey());
      if (!raw) return;
      const saved = JSON.parse(raw);
      for (let i = 0; i < 4; i++) {
        if (saved[i] && APPLIANCE_PRESETS[saved[i]]) {
          applySocketAppliance(i, saved[i], false);
        }
      }
    } catch (_) {}
  }

  // ===================== 30-DAY MONTHLY ROOM USAGE ENGINE =====================
  function buildDemoMonthlyUsage() {
    const daily = [];
    const now = new Date();
    let r1s1 = 0, r1s2 = 0, r1lp = 0, r2s1 = 0, r2s2 = 0, r2lp = 0, peak = 0;

    for (let offset = 29; offset >= 0; offset--) {
      const d = new Date(now.getTime() - offset * 86400000);
      const dayOfWeek = d.getDay();
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
      const wave = 1.0 + 0.14 * Math.sin((29 - offset) * 0.45);
      const spike = (!isWeekend && [2, 7, 14, 21].includes(offset)) ? 1.38 : 1.0;

      const s1 = isWeekend ? 0.92 : Number((2.58 * wave * spike).toFixed(2));
      const s2 = isWeekend ? 0.84 : Number((2.36 * wave * spike).toFixed(2));
      const lp1 = isWeekend ? 0.12 : 0.25;

      const s3 = isWeekend ? 0.68 : Number((1.84 * wave).toFixed(2));
      const s4 = isWeekend ? 0.56 : Number((1.52 * wave).toFixed(2));
      const lp2 = isWeekend ? 0.10 : 0.23;

      const pk = isWeekend ? 265 : Number((610 * (spike > 1 ? 1.35 : 1.0) + (offset % 5) * 32).toFixed(1));
      if (pk > peak) peak = pk;

      r1s1 += s1; r1s2 += s2; r1lp += lp1;
      r2s1 += s3; r2s2 += s4; r2lp += lp2;

      daily.push({
        date: d.toISOString().slice(0, 10),
        label: d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }),
        room1_kwh: Number((s1 + s2 + lp1).toFixed(2)),
        room2_kwh: Number((s3 + s4 + lp2).toFixed(2)),
        total_kwh: Number((s1 + s2 + lp1 + s3 + s4 + lp2).toFixed(2)),
        peak_power_va: pk
      });
    }

    const r1Total = r1s1 + r1s2 + r1lp;
    const r2Total = r2s1 + r2s2 + r2lp;
    const grand = r1Total + r2Total;
    const bill = calculateTnbBillRM(grand);
    const r1Share = grand > 0 ? r1Total / grand : 0.5;
    const r2Share = grand > 0 ? r2Total / grand : 0.5;

    return {
      days: 30,
      total_kwh: Number(grand.toFixed(2)),
      total_bill_rm: Number(bill.toFixed(2)),
      peak_power_va: Number(peak.toFixed(1)),
      room1: {
        total_kwh: Number(r1Total.toFixed(2)),
        share_pct: Number((r1Share * 100).toFixed(1)),
        est_cost_rm: Number((bill * r1Share).toFixed(2)),
        socket1_kwh: Number(r1s1.toFixed(2)),
        socket2_kwh: Number(r1s2.toFixed(2)),
        lamp_kwh: Number(r1lp.toFixed(2)),
        locked: state.roomLocks[1].locked,
        lock_reason: state.roomLocks[1].reason
      },
      room2: {
        total_kwh: Number(r2Total.toFixed(2)),
        share_pct: Number((r2Share * 100).toFixed(1)),
        est_cost_rm: Number((bill * r2Share).toFixed(2)),
        socket1_kwh: Number(r2s1.toFixed(2)),
        socket2_kwh: Number(r2s2.toFixed(2)),
        lamp_kwh: Number(r2lp.toFixed(2)),
        locked: state.roomLocks[2].locked,
        lock_reason: state.roomLocks[2].reason
      },
      daily
    };
  }

  function renderRoomUsageCards() {
    const m = state.monthlyUsage;
    if (!m) return;

    [1, 2].forEach((rm) => {
      const data = rm === 1 ? m.room1 : m.room2;
      const locked = !!state.roomLocks[rm].locked;
      const reason = state.roomLocks[rm].reason || "Excessive energy consumption penalty";
      const total = Math.max(0.01, data.total_kwh);

      const s1Pct = (data.socket1_kwh / total) * 100;
      const s2Pct = (data.socket2_kwh / total) * 100;
      const lpPct = (data.lamp_kwh / total) * 100;

      const card = document.getElementById(`room${rm}-usage-card`);
      if (card) card.classList.toggle("is-locked", locked);

      const pill = document.getElementById(`r${rm}-lock-pill`);
      if (pill) {
        pill.textContent = locked ? "LOCKED BY ADMIN" : "Active";
        pill.className = `pill-badge ${locked ? "danger" : "ok"}`;
      }
      setText(`r${rm}-lock-reason-text`, `Room ${rm} powered off & locked: ${reason}`);

      setText(`r${rm}-m-kwh`, `${data.total_kwh.toFixed(1)} kWh`);
      setText(`r${rm}-m-rm`, `RM ${data.est_cost_rm.toFixed(2)}`);
      setText(`r${rm}-m-share`, `${data.share_pct.toFixed(1)}%`);

      setText(`r${rm}-s1-val`, `${data.socket1_kwh.toFixed(1)} kWh (${s1Pct.toFixed(0)}%)`);
      setText(`r${rm}-s2-val`, `${data.socket2_kwh.toFixed(1)} kWh (${s2Pct.toFixed(0)}%)`);
      setText(`r${rm}-lp-val`, `${data.lamp_kwh.toFixed(1)} kWh (${lpPct.toFixed(0)}%)`);

      const b1 = document.getElementById(`r${rm}-s1-bar`);
      const b2 = document.getElementById(`r${rm}-s2-bar`);
      const bl = document.getElementById(`r${rm}-lp-bar`);
      if (b1) b1.style.width = `${Math.min(100, s1Pct).toFixed(1)}%`;
      if (b2) b2.style.width = `${Math.min(100, s2Pct).toFixed(1)}%`;
      if (bl) bl.style.width = `${Math.min(100, lpPct).toFixed(1)}%`;

      const lockBtn = document.getElementById(`btn-lock-room${rm}`);
      if (lockBtn) {
        lockBtn.textContent = locked ? `Unlock Room ${rm}` : `Power Off & Lock Room ${rm}`;
        lockBtn.className = `liquid-btn btn-sm ${locked ? "btn-ok" : "btn-danger"}`;
      }
    });

    if (window.WattsOnCharts && Array.isArray(m.daily)) {
      window.WattsOnCharts.setMonthlyData(m.daily, m);
    }
  }

  async function loadMonthlyUsage(deviceId) {
    if (!deviceId || !state.backendAvailable) {
      state.monthlyUsage = buildDemoMonthlyUsage();
      renderRoomUsageCards();
      renderAllTelemetry();
      return;
    }
    try {
      const res = await fetch(`/api/v1/devices/${deviceId}/usage/monthly?days=30`, { credentials: "same-origin" });
      if (!res.ok) throw new Error("Monthly load failed");
      const body = await res.json();
      state.monthlyUsage = body.data;
      if (body.data?.room1) {
        state.roomLocks[1] = { locked: !!body.data.room1.locked, reason: body.data.room1.lock_reason || "" };
      }
      if (body.data?.room2) {
        state.roomLocks[2] = { locked: !!body.data.room2.locked, reason: body.data.room2.lock_reason || "" };
      }
      renderRoomUsageCards();
      renderAllTelemetry();
    } catch (_) {
      state.monthlyUsage = buildDemoMonthlyUsage();
      renderRoomUsageCards();
      renderAllTelemetry();
    }
  }

  async function toggleRoomLock(roomNumber, targetDeviceId = null) {
    if (!state.authenticatedUser?.is_admin) {
      showToast("Only Admins can power off & lock rooms.", "error");
      return;
    }
    const devId = targetDeviceId || state.activeDeviceId;
    const isCurrentDevice = !targetDeviceId || targetDeviceId === state.activeDeviceId;
    const currentlyLocked = isCurrentDevice ? !!state.roomLocks[roomNumber]?.locked : false;
    const nextLocked = !currentlyLocked;

    let reason = "Excessive energy consumption penalty";
    if (nextLocked) {
      const entered = window.prompt(`Lock & power off all circuits in Room ${roomNumber}?\nEnter penalty reason:`, reason);
      if (entered === null) return;
      if (entered.trim()) reason = entered.trim();
    }

    if (state.backendAvailable && devId) {
      try {
        const res = await fetch(`/api/v1/admin/devices/${devId}/rooms/${roomNumber}/lock`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ locked: nextLocked, reason })
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || body.detail || "Failed to update room lock");
        showToast(body.message || `Room ${roomNumber} updated`, nextLocked ? "error" : "success");
        if (isCurrentDevice) {
          applyLocalRoomLock(roomNumber, nextLocked, reason);
        }
        await loadUserDevices();
      } catch (err) {
        showToast(err.message, "error");
      }
    } else {
      applyLocalRoomLock(roomNumber, nextLocked, reason);
      showToast(`Room ${roomNumber} ${nextLocked ? "powered off & locked" : "unlocked"}`, nextLocked ? "error" : "success");
    }
  }

  function applyLocalRoomLock(roomNumber, locked, reason) {
    state.roomLocks[roomNumber] = { locked: !!locked, reason: locked ? (reason || "Admin Penalty") : "" };
    if (locked) {
      state.loads.forEach((l) => {
        if (l.room === roomNumber) {
          l.isOn = false;
          l.current = 0;
          l.power = 0;
        }
      });
      appendEventLog(null, `ROOM ${roomNumber} LOCKED`, "Admin Penalty");
    } else {
      appendEventLog(null, `ROOM ${roomNumber} UNLOCKED`, "Admin");
    }
    renderRoomUsageCards();
    renderAllTelemetry();
  }

  // ===================== LOAD & ROOM ACTIONS =====================
  function selectLoad(idx) {
    if (idx < 0 || idx >= state.loads.length) return;
    state.inspectorMode = "circuit";
    state.selectedLoadIdx = idx;
    renderAllTelemetry();
  }

  function selectRoom(roomNum) {
    const rm = roomNum === 2 ? 2 : 1;
    state.inspectorMode = "room";
    state.selectedRoom = rm;
    renderAllTelemetry();
  }

  async function switchRoomLoads(roomNum, turnOn) {
    const rm = roomNum === 2 ? 2 : 1;
    if (turnOn && state.roomLocks[rm]?.locked) {
      showToast(`Room ${rm} is locked by Admin (${state.roomLocks[rm].reason || "Penalty"}).`, "error");
      return;
    }
    state.loads.forEach((l) => {
      if (l.room !== rm) return;
      l.isOn = turnOn;
      if (turnOn) {
        l.current = l.ratedCurrent * (0.98 + Math.random() * 0.04);
        l.power = l.current * state.voltage;
      } else {
        l.current = 0;
        l.power = 0;
      }
    });
    appendEventLog(null, `ROOM ${rm} ${turnOn ? "ALL ON" : "ALL OFF"}`, "Room Inspector");
    renderAllTelemetry();
    if (turnOn) checkOverloadGuard();
    showToast(`Room ${rm} circuits switched ${turnOn ? "ON" : "OFF"}`, turnOn ? "success" : "info");

    if (state.backendAvailable && state.activeDeviceId && !state.demoMode) {
      try {
        const res = await fetch(`/api/v1/devices/${state.activeDeviceId}/rooms/${rm}/switch`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ state: turnOn })
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody.error || errBody.detail || `Room ${rm} switch failed`);
        }
      } catch (err) {
        showToast(err.message, "error");
      }
    }
  }

  async function toggleLoad(idx, desiredState = null, source = "Web UI") {
    const load = state.loads[idx];
    if (!load) return;
    const nextState = desiredState === null ? !load.isOn : !!desiredState;

    // Enforce Admin Room Lock!
    if (nextState && state.roomLocks[load.room]?.locked) {
      showToast(`Room ${load.room} is locked by Admin (${state.roomLocks[load.room].reason || "Penalty"}).`, "error");
      return;
    }

    load.isOn = nextState;

    if (nextState) {
      load.current = load.ratedCurrent * (0.98 + Math.random() * 0.04);
      load.power = load.current * state.voltage;
    } else {
      load.current = 0;
      load.power = 0;
    }

    state.selectedLoadIdx = idx;
    appendEventLog(load, nextState ? "TURN ON" : "TURN OFF", source);
    renderAllTelemetry();
    checkOverloadGuard();

    // Dispatch to real FastAPI + MQTT backend if paired
    if (state.backendAvailable && state.activeDeviceId && !state.demoMode) {
      try {
        const res = await fetch(`/api/v1/devices/${state.activeDeviceId}/loads/${idx}/switch`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ state: nextState })
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          if (res.status === 423) {
            load.isOn = false;
            load.current = 0;
            load.power = 0;
            renderAllTelemetry();
          }
          throw new Error(errBody.error || errBody.detail || "Command failed");
        }
      } catch (err) {
        showToast(err.message || `Failed to send MQTT command for ${load.code}`, "error");
      }
    }
  }

  async function switchAllLoads(turnOn) {
    if (turnOn && state.roomLocks[1].locked && state.roomLocks[2].locked) {
      showToast("Both rooms are locked by Admin.", "error");
      return;
    }
    state.loads.forEach((l) => {
      if (turnOn && state.roomLocks[l.room]?.locked) return;
      l.isOn = turnOn;
      if (turnOn) {
        l.current = l.ratedCurrent * (0.98 + Math.random() * 0.04);
        l.power = l.current * state.voltage;
      } else {
        l.current = 0;
        l.power = 0;
      }
    });
    appendEventLog(null, turnOn ? "ALL ON" : "ALL OFF", "Master Switch");
    renderAllTelemetry();
    if (turnOn) checkOverloadGuard();
    showToast(turnOn ? "Unlocked circuits switched ON" : "All 6 circuits switched OFF", turnOn ? "success" : "info");

    if (state.backendAvailable && state.activeDeviceId && !state.demoMode) {
      try {
        await fetch(`/api/v1/devices/${state.activeDeviceId}/switch-all`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ state: turnOn })
        });
      } catch (_) {}
    }
  }

  function checkOverloadGuard() {
    if (!state.overloadEnabled) return;
    const totalP = getTotalPower();
    if (totalP > state.overloadLimitVA) {
      state.loads.forEach((l) => {
        l.isOn = false;
        l.current = 0;
        l.power = 0;
      });
      appendEventLog(null, `OVERLOAD TRIP (>${state.overloadLimitVA} VA)`, "Safety Guard");
      renderAllTelemetry();
      showToast(`Overload protection tripped! Total power exceeded ${state.overloadLimitVA} VA.`, "error");
    }
  }

  // ===================== TELEMETRY ENGINE (DEMO + LIVE WS) =====================
  function startDemoTicker() {
    if (state.demoTimer) clearInterval(state.demoTimer);
    state.demoTimer = setInterval(() => {
      if (!state.demoMode) return;
      // Realistic Malaysian grid jitter around 237.5 V
      state.voltage = 236.4 + Math.random() * 2.2;
      state.loads.forEach((l) => {
        if (l.isOn) {
          const jitter = 0.985 + Math.random() * 0.03;
          l.current = l.ratedCurrent * jitter;
          l.power = l.current * state.voltage;
          // Integrate kWh for 1.5s interval
          l.kwhToday += (l.power / 1000) * (1.5 / 3600);
        } else {
          l.current = 0;
          l.power = 0;
        }
      });
      if (window.WattsOnCharts) {
        window.WattsOnCharts.pushSample(state.loads, mytTimeString());
      }
      renderAllTelemetry();
      checkOverloadGuard();
    }, 1500);
  }

  function updateConnectionBadge() {
    const dot = document.getElementById("device-status-dot");
    const lbl = document.getElementById("device-status-text");
    if (state.demoMode) {
      if (dot) dot.className = "status-dot demo";
      if (lbl) lbl.textContent = "Interactive Demo";
      return;
    }
    if (state.activeDeviceMac) {
      const shortMac = state.activeDeviceMac.slice(-5);
      if (state.deviceOnline) {
        if (dot) dot.className = "status-dot online";
        if (lbl) lbl.textContent = `ESP32 · ${shortMac} (Online)`;
      } else {
        if (dot) dot.className = "status-dot offline";
        if (lbl) lbl.textContent = `ESP32 · ${shortMac} (Offline)`;
      }
    } else {
      if (dot) dot.className = "status-dot offline";
      if (lbl) lbl.textContent = "No ESP32 Paired";
    }
  }

  function setDemoMode(enabled) {
    state.demoMode = enabled;
    const btn = document.getElementById("btn-demo-toggle");
    if (btn) {
      btn.textContent = enabled ? "Demo: ON" : "Demo: OFF";
      btn.classList.toggle("demo-on", enabled);
    }
    updateConnectionBadge();
  }

  function startClientHeartbeatWatchdog() {
    setInterval(() => {
      if (state.demoMode || !state.activeDeviceId) return;
      if (state.deviceOnline && state.lastTelemetryAt > 0 && (Date.now() - state.lastTelemetryAt) > 10500) {
        state.deviceOnline = false;
        state.voltage = 0;
        state.loads.forEach((l) => { l.current = 0; l.power = 0; });
        updateConnectionBadge();
        renderAllTelemetry();
        showToast("ESP32 heartbeat lost — controller is Offline", "error");
      }
    }, 2500);
  }

  async function initBackendSession() {
    try {
      const healthRes = await fetch("/api/v1/health", { credentials: "same-origin" });
      if (!healthRes.ok) return;
      state.backendAvailable = true;

      const meRes = await fetch("/api/v1/auth/me", { credentials: "same-origin" });
      if (meRes.status === 401) {
        // Backend is live, user not signed in -> keep demo preview or allow login
        return;
      }
      if (meRes.ok) {
        const payload = await meRes.json();
        const user = payload.data;
        state.authenticatedUser = user;

        // Role-Based Access Control: reveal Admin Panel & Room Lock buttons ONLY for admins!
        const isAdmin = !!user?.is_admin;
        document.body.classList.toggle("is-admin-user", isAdmin);
        const navAdmin = document.getElementById("nav-admin");
        const mobAdmin = document.getElementById("mob-nav-admin");
        if (navAdmin) navAdmin.style.display = isAdmin ? "inline-flex" : "none";
        if (mobAdmin) mobAdmin.style.display = isAdmin ? "flex" : "none";

        setText("settings-account-email", `${user.full_name} (${user.email})${isAdmin ? " · Admin" : ""}`);
        const avatar = document.getElementById("user-avatar");
        if (avatar && user?.full_name) {
          avatar.textContent = user.full_name.trim().charAt(0).toUpperCase();
          avatar.title = `${user.email}${isAdmin ? " (Admin)" : ""}`;
        }
        const authBtn = document.getElementById("btn-auth-action");
        const authLbl = document.getElementById("auth-action-label");
        if (authBtn && authLbl) {
          authLbl.textContent = "Sign Out";
          authBtn.href = "#logout";
          authBtn.classList.add("danger");
          authBtn.addEventListener("click", async (e) => {
            e.preventDefault();
            await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" });
            window.location.href = "/login";
          });
        }
        await loadUserDevices();
      }
    } catch (_) {
      // Static local preview mode — stay cleanly in Interactive Demo Mode
      state.backendAvailable = false;
    }
  }

  function renderPairedDevicesList() {
    const host = document.getElementById("paired-devices-list");
    if (!host) return;
    if (!state.authenticatedUser) {
      host.innerHTML = `<div style="font-size:12px; color:var(--gray-11);">Sign in via <a href="/login" style="color:var(--blue-11); text-decoration:underline;">/login</a> to manage your personal ESP32 controllers.</div>`;
      return;
    }
    if (state.userDevices.length === 0) {
      setText("paired-devices-summary", "No ESP32 controller paired to your account yet. Enter your ESP32 MAC above.");
      host.innerHTML = "";
      return;
    }

    setText("paired-devices-summary", `${state.userDevices.length} controller(s) linked to ${state.authenticatedUser.email}`);
    host.innerHTML = state.userDevices.map((dev) => {
      const isSelected = dev.id === state.activeDeviceId;
      const sharedBadge = dev.shared_users_count > 1
        ? ` &middot; Shared (${dev.shared_users_count} accounts)`
        : "";
      return `
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; padding:10px 12px; border-radius:14px; background:var(--gray-3); border:1px solid ${isSelected ? "var(--blue-8)" : "var(--gray-6)"};">
          <div>
            <div style="font-size:13px; font-weight:600; color:var(--gray-12);">${dev.name} ${isSelected ? '<span class="pill-badge blue" style="margin-left:6px;">Active</span>' : ''}</div>
            <div class="mono" style="font-size:11.5px; color:var(--gray-11); margin-top:2px;">MAC: ${dev.mac_address} &middot; ${dev.is_online ? "Online" : "Waiting for MQTT"}${sharedBadge}</div>
          </div>
          <div style="display:flex; align-items:center; gap:6px;">
            ${!isSelected ? `<button type="button" class="liquid-btn btn-sm" data-select-dev="${dev.id}">Switch</button>` : ""}
            <button type="button" class="liquid-btn btn-danger btn-sm" data-unpair-dev="${dev.id}">Unpair</button>
          </div>
        </div>
      `;
    }).join("");

    host.querySelectorAll("[data-select-dev]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const dev = state.userDevices.find((d) => d.id === Number(btn.dataset.selectDev));
        if (dev) activateUserDevice(dev);
      });
    });

    host.querySelectorAll("[data-unpair-dev]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.dataset.unpairDev);
        try {
          const res = await fetch(`/api/v1/devices/${id}`, { method: "DELETE", credentials: "same-origin" });
          if (!res.ok) throw new Error("Failed to unpair controller");
          showToast("ESP32 controller unpaired from your account", "info");
          await loadUserDevices();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  }

  async function activateUserDevice(dev) {
    state.activeDeviceId = dev.id;
    state.activeDeviceMac = dev.mac_address;
    state.deviceOnline = !!dev.is_online;
    state.lastTelemetryAt = state.deviceOnline ? Date.now() : 0;
    state.overloadEnabled = !!dev.overload_enabled;
    state.overloadLimitVA = Number(dev.overload_limit_va) || 1000;
    state.roomLocks[1] = { locked: !!dev.room1_locked, reason: dev.room1_lock_reason || "" };
    state.roomLocks[2] = { locked: !!dev.room2_locked, reason: dev.room2_lock_reason || "" };

    const slider = document.getElementById("cutoff-slider");
    if (slider) slider.value = String(state.overloadLimitVA);
    setText("cutoff-slider-label", `${state.overloadLimitVA} VA`);
    document.getElementById("toggle-overload-guard")?.classList.toggle("on", state.overloadEnabled);

    // Hydrate this user's own ESP32 channel states & readings
    if (Array.isArray(dev.channels) && dev.channels.length === 6) {
      state.voltage = Number(dev.last_voltage) || 0;
      dev.channels.forEach((ch) => {
        const target = state.loads[ch.channel_index];
        if (target) {
          target.isOn = !!ch.is_on;
          target.current = Number(ch.last_current_a) || 0;
          target.power = Number(ch.last_power_va) || 0;
          target.kwhToday = Number(ch.today_kwh) || 0;
        }
      });
    }

    // Switch out of Demo Mode into Live Hardware Mode for this paired ESP32
    setDemoMode(false);
    restoreSavedSocketAppliances();
    renderPairedDevicesList();
    renderAllTelemetry();

    // Load this device's full 30-day switch event history from PostgreSQL
    try {
      const evRes = await fetch(`/api/v1/devices/${dev.id}/events?limit=1000`, { credentials: "same-origin" });
      if (evRes.ok) {
        const evBody = await evRes.json();
        const items = evBody.data || [];
        state.eventLogs = items.map((r) => ({
          time: mytDateTimeString(new Date(r.created_at)),
          circuit: r.circuit_name,
          room: r.channel_index === null ? "Building" : (r.channel_index === 0 || r.channel_index === 1 || r.channel_index === 4 ? "Room 1" : "Room 2"),
          roomFilter: r.channel_index === null ? "all" : (r.channel_index === 0 || r.channel_index === 1 || r.channel_index === 4 ? "room1" : "room2"),
          action: r.action,
          voltage: `${Number(r.voltage_v || 0).toFixed(1)} V`,
          current: `${Number(r.current_a || 0).toFixed(3)} A`,
          power: `${Number(r.power_va || 0).toFixed(1)} VA`,
          source: r.source || "Web UI"
        }));
        state.logPage = 1;
        renderEventLogTable();
      }
    } catch (_) {}

    // Load this device's 30-day room/socket monthly usage & automated schedules from PostgreSQL
    await loadMonthlyUsage(dev.id);
    await loadSchedules();
    connectWebSocket();
  }

  async function loadUserDevices() {
    try {
      const res = await fetch("/api/v1/devices", { credentials: "same-origin" });
      if (!res.ok) return;
      const body = await res.json();
      const list = body.data || [];
      state.userDevices = list;
      if (list.length > 0) {
        const current = list.find((d) => d.id === state.activeDeviceId) || list[0];
        await activateUserDevice(current);
      } else {
        state.activeDeviceId = null;
        state.activeDeviceMac = null;
        setDemoMode(true);
        restoreSavedSocketAppliances();
        renderPairedDevicesList();
      }
    } catch (_) {}
  }

  function connectWebSocket() {
    if (state.ws) return;
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/telemetry`);
    state.ws = ws;
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === "device_status") {
          if (state.activeDeviceId && msg.device_id !== state.activeDeviceId) return;
          const wasOnline = state.deviceOnline;
          state.deviceOnline = !!msg.is_online;
          if (state.deviceOnline) {
            state.lastTelemetryAt = Date.now();
          } else {
            state.voltage = 0;
            state.loads.forEach((l) => { l.current = 0; l.power = 0; });
          }
          updateConnectionBadge();
          renderPairedDevicesList();
          renderAllTelemetry();
          if (wasOnline !== state.deviceOnline) {
            showToast(
              state.deviceOnline ? `ESP32 (${msg.mac}) is Online` : `ESP32 (${msg.mac}) disconnected (Offline)`,
              state.deviceOnline ? "success" : "error"
            );
          }
          return;
        }
        if (msg.type === "room_lock") {
          if (state.activeDeviceId && msg.device_id !== state.activeDeviceId) return;
          applyLocalRoomLock(1, !!msg.room1_locked, msg.room1_lock_reason || "");
          applyLocalRoomLock(2, !!msg.room2_locked, msg.room2_lock_reason || "");
          showToast("Room power lock updated by Administrator", "info");
          return;
        }
        if (msg.type === "schedule_fired") {
          if (state.activeDeviceId && msg.device_id !== state.activeDeviceId) return;
          showToast(`Schedule fired: ${msg.name} (${msg.action})`, "info");
          loadUserDevices();
          return;
        }
        if (msg.type !== "telemetry") return;
        // Strict per-device isolation: only render telemetry belonging to the active paired ESP32
        if (state.activeDeviceId && msg.device_id !== state.activeDeviceId) return;
        if (state.demoMode) setDemoMode(false);
        const cameOnline = !state.deviceOnline;
        state.deviceOnline = true;
        state.lastTelemetryAt = Date.now();
        updateConnectionBadge();
        if (cameOnline) showToast(`ESP32 (${msg.mac}) connected & streaming`, "success");

        if (typeof msg.voltage === "number") state.voltage = msg.voltage;
        if (Array.isArray(msg.loads)) {
          msg.loads.forEach((item) => {
            const idx = Number(item.id);
            if (state.loads[idx]) {
              state.loads[idx].isOn = !!item.relay;
              state.loads[idx].current = Number(item.current) || 0;
              state.loads[idx].power = Number(item.power) || (state.loads[idx].current * state.voltage);
              if (typeof item.kwh === "number") state.loads[idx].kwhToday = item.kwh;
            }
          });
        }
        if (window.WattsOnCharts) {
          window.WattsOnCharts.pushSample(state.loads, mytTimeString());
        }
        renderAllTelemetry();
      } catch (_) {}
    };
    ws.onclose = () => {
      state.ws = null;
      if (state.backendAvailable && state.authenticatedUser) {
        setTimeout(connectWebSocket, 4000);
      }
    };
  }

  // ===================== ADMIN CONTROL PANEL CONTROLLER =====================
  function formatMytDateTime(iso) {
    if (!iso) return "Never";
    try {
      return new Date(iso).toLocaleString("en-GB", {
        timeZone: "Asia/Kuala_Lumpur",
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
      });
    } catch (_) {
      return iso;
    }
  }

  async function loadAdminPanel() {
    if (!state.authenticatedUser?.is_admin) return;
    try {
      const [ovRes, usrRes, devRes, audRes] = await Promise.all([
        fetch("/api/v1/admin/overview", { credentials: "same-origin" }),
        fetch("/api/v1/admin/users", { credentials: "same-origin" }),
        fetch("/api/v1/admin/devices", { credentials: "same-origin" }),
        fetch(`/api/v1/admin/audit-logs?limit=120&action=${encodeURIComponent(state.adminAuditFilter)}`, { credentials: "same-origin" })
      ]);

      if (ovRes.ok) {
        const ov = (await ovRes.json()).data;
        setText("adm-stat-users", String(ov.total_users));
        setText("adm-stat-admins", String(ov.total_admins));
        setText("adm-stat-locked", String(ov.locked_rooms));
        setText("adm-stat-audits", String(ov.total_audit_logs));
      }

      if (usrRes.ok) {
        const users = (await usrRes.json()).data || [];
        renderAdminUsers(users);
      }

      if (devRes.ok) {
        const devices = (await devRes.json()).data || [];
        renderAdminDevices(devices);
      }

      if (audRes.ok) {
        const logs = (await audRes.json()).data || [];
        renderAdminAuditLogs(logs);
      }
    } catch (_) {
      showToast("Failed loading Admin Control Panel data", "error");
    }
  }

  function renderAdminUsers(users) {
    const host = document.getElementById("admin-users-list");
    if (!host) return;
    if (!users.length) {
      host.innerHTML = `<div style="font-size:13px; color:var(--gray-11); padding:12px;">No registered users found.</div>`;
      return;
    }

    host.innerHTML = users.map((u) => {
      const roleBadge = u.is_super_admin
        ? `<span class="pill-badge blue">Super Admin</span>`
        : (u.is_admin ? `<span class="pill-badge ok">Admin</span>` : `<span class="pill-badge">User</span>`);
      const actionBtn = u.is_super_admin
        ? `<span style="font-size:11.5px; color:var(--gray-11);">Protected Owner</span>`
        : `<button type="button" class="liquid-btn btn-sm ${u.is_admin ? "btn-danger" : "btn-primary"}" data-role-uid="${u.id}" data-role-next="${u.is_admin ? "0" : "1"}">${u.is_admin ? "Remove Admin" : "Make Admin"}</button>`;
      return `
        <div class="admin-row-card">
          <div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <strong style="font-size:13.5px;">${u.full_name}</strong>
              ${roleBadge}
              ${!u.is_verified ? `<span class="pill-badge warn">Unverified</span>` : ""}
            </div>
            <div class="mono" style="font-size:11.5px; color:var(--gray-11); margin-top:3px;">
              ${u.email} &middot; ${u.device_count} ESP32 &middot; Last login: ${formatMytDateTime(u.last_login_at)}
            </div>
          </div>
          <div>${actionBtn}</div>
        </div>
      `;
    }).join("");

    host.querySelectorAll("[data-role-uid]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const uid = Number(btn.dataset.roleUid);
        const makeAdmin = btn.dataset.roleNext === "1";
        try {
          const res = await fetch(`/api/v1/admin/users/${uid}/role`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ is_admin: makeAdmin })
          });
          const body = await res.json();
          if (!res.ok) throw new Error(body.error || body.detail || "Role update failed");
          showToast(body.message, "success");
          await loadAdminPanel();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  }

  function renderAdminDevices(devices) {
    const host = document.getElementById("admin-tab-rooms");
    if (!host) return;
    if (!devices.length) {
      host.innerHTML = `<div style="font-size:13px; color:var(--gray-11); padding:12px;">No ESP32 controllers paired yet. Pair your ESP32 in Settings first.</div>`;
      return;
    }

    host.innerHTML = devices.map((d) => `
      <div class="admin-row-card" style="flex-direction:column; align-items:stretch;">
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
          <div>
            <strong style="font-size:14px;">${d.name}</strong>
            <span class="pill-badge mono" style="margin-left:6px;">${d.mac_address}</span>
            <div style="font-size:11.5px; color:var(--gray-11); margin-top:2px;">Owner: ${d.owner_name} (${d.owner_email}) &middot; ${d.shared_users_count || 1} linked account(s) &middot; ${d.daily_records_count} days stored</div>
          </div>
          <button type="button" class="liquid-btn btn-sm" data-seed-dev="${d.id}">Regenerate 30-Day Data</button>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; padding-top:8px; border-top:1px solid var(--gray-6);">
          <button type="button" class="liquid-btn btn-sm ${d.room1_locked ? "btn-ok" : "btn-danger"}" data-adm-lock-dev="${d.id}" data-adm-lock-room="1" data-adm-lock-next="${d.room1_locked ? "0" : "1"}">
            ${d.room1_locked ? "Unlock Room 1" : "Power Off & Lock Room 1"}
          </button>
          <button type="button" class="liquid-btn btn-sm ${d.room2_locked ? "btn-ok" : "btn-danger"}" data-adm-lock-dev="${d.id}" data-adm-lock-room="2" data-adm-lock-next="${d.room2_locked ? "0" : "1"}">
            ${d.room2_locked ? "Unlock Room 2" : "Power Off & Lock Room 2"}
          </button>
        </div>
      </div>
    `).join("");

    host.querySelectorAll("[data-adm-lock-dev]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const devId = Number(btn.dataset.admLockDev);
        const room = Number(btn.dataset.admLockRoom);
        const nextLocked = btn.dataset.admLockNext === "1";
        let reason = "Excessive energy consumption penalty";
        if (nextLocked) {
          const entered = window.prompt(`Power off & lock Room ${room}? Enter penalty reason:`, reason);
          if (entered === null) return;
          if (entered.trim()) reason = entered.trim();
        }
        try {
          const res = await fetch(`/api/v1/admin/devices/${devId}/rooms/${room}/lock`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ locked: nextLocked, reason })
          });
          const body = await res.json();
          if (!res.ok) throw new Error(body.error || body.detail || "Lock action failed");
          showToast(body.message, nextLocked ? "error" : "success");
          await loadAdminPanel();
          await loadUserDevices();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });

    host.querySelectorAll("[data-seed-dev]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const devId = Number(btn.dataset.seedDev);
        try {
          const res = await fetch(`/api/v1/admin/devices/${devId}/seed-30days`, {
            method: "POST",
            credentials: "same-origin"
          });
          const body = await res.json();
          if (!res.ok) throw new Error(body.error || body.detail || "Seed failed");
          showToast(body.message, "success");
          await loadAdminPanel();
          if (state.activeDeviceId === devId) {
            await loadMonthlyUsage(devId);
          }
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  }

  function renderAdminAuditLogs(logs) {
    const tbody = document.getElementById("admin-audit-tbody");
    if (!tbody) return;
    if (!logs.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:var(--gray-11); padding:20px;">No audit records match this filter.</td></tr>`;
      return;
    }
    tbody.innerHTML = logs.map((r) => {
      const cls =
        r.action.includes("LOCK") && !r.action.includes("UNLOCK") ? "danger" :
        r.action === "LOGIN" || r.action === "VERIFY_OTP" || r.action === "ROOM_UNLOCK" ? "ok" :
        r.action.includes("ADMIN") || r.action.includes("SEED") ? "warn" : "blue";
      return `
        <tr>
          <td class="mono">${formatMytDateTime(r.created_at)}</td>
          <td><strong>${r.user_name}</strong><div class="mono" style="font-size:10.5px; color:var(--gray-11);">${r.user_email}</div></td>
          <td><span class="pill-badge ${cls}">${r.action}</span></td>
          <td>${r.target}</td>
          <td style="color:var(--gray-11); max-width:220px; overflow:hidden; text-overflow:ellipsis;">${r.details || "-"}</td>
          <td class="mono" style="color:var(--gray-11);">${r.ip_address || "-"}</td>
        </tr>
      `;
    }).join("");
  }

  // ===================== AUTOMATED SCHEDULES (MYT GMT+8) =====================
  const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  function formatScheduleTarget(s) {
    if (s.target_type === "all") return "All Circuits (6)";
    if (s.target_type === "room") return `Room ${s.target_index} (All 3 Circuits)`;
    const ld = state.loads[s.target_index];
    return ld ? ld.name : `Channel ${s.target_index}`;
  }

  function formatScheduleDays(days) {
    const arr = Array.isArray(days) ? days : [];
    if (arr.length === 7) return "Every day";
    if (arr.length === 5 && arr.join(",") === "0,1,2,3,4") return "Mon–Fri";
    if (arr.length === 2 && arr.join(",") === "5,6") return "Weekends";
    return arr.map((d) => DAY_NAMES[d] || "").filter(Boolean).join(", ");
  }

  async function loadSchedules() {
    if (state.backendAvailable && state.activeDeviceId) {
      try {
        const res = await fetch(`/api/v1/devices/${state.activeDeviceId}/schedules`, { credentials: "same-origin" });
        if (res.ok) {
          const body = await res.json();
          state.schedules = body.data || [];
        }
      } catch (_) {}
    }
    renderSchedulesList();
  }

  function renderSchedulesList() {
    const host = document.getElementById("schedules-list");
    if (!host) return;
    if (!state.schedules.length) {
      host.innerHTML = `<div style="font-size:12.5px; color:var(--gray-11); text-align:center; padding:18px;">No automated schedules yet. Create one above to turn rooms or sockets ON/OFF automatically in Malaysia Time.</div>`;
      return;
    }

    host.innerHTML = state.schedules.map((s) => {
      const actionCls = s.action === "ON" ? "ok" : "danger";
      return `
        <div class="sched-row-card">
          <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
            <span class="sched-time-badge">${s.time_myt}</span>
            <div>
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <strong style="font-size:13.5px;">${s.name}</strong>
                <span class="pill-badge ${actionCls}">TURN ${s.action}</span>
              </div>
              <div style="font-size:11.5px; color:var(--gray-11); margin-top:3px;">
                ${formatScheduleTarget(s)} &middot; ${formatScheduleDays(s.days_of_week)} (MYT)
              </div>
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <button type="button" class="ios-switch ${s.enabled ? "on" : ""}" data-sched-toggle="${s.id}" aria-label="Toggle ${s.name}"></button>
            <button type="button" class="liquid-btn btn-danger btn-sm" data-sched-del="${s.id}">Delete</button>
          </div>
        </div>
      `;
    }).join("");

    host.querySelectorAll("[data-sched-toggle]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const sid = Number(btn.dataset.schedToggle);
        const item = state.schedules.find((x) => x.id === sid);
        if (!item) return;
        const nextEnabled = !item.enabled;
        if (state.backendAvailable && state.activeDeviceId) {
          try {
            const res = await fetch(`/api/v1/devices/${state.activeDeviceId}/schedules/${sid}/toggle`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              credentials: "same-origin",
              body: JSON.stringify({ enabled: nextEnabled })
            });
            if (!res.ok) throw new Error("Failed updating schedule");
            await loadSchedules();
            showToast(`Schedule "${item.name}" ${nextEnabled ? "enabled" : "paused"}`, "info");
          } catch (err) {
            showToast(err.message, "error");
          }
        } else {
          item.enabled = nextEnabled;
          renderSchedulesList();
          showToast(`Demo schedule "${item.name}" ${nextEnabled ? "enabled" : "paused"}`, "info");
        }
      });
    });

    host.querySelectorAll("[data-sched-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const sid = Number(btn.dataset.schedDel);
        if (state.backendAvailable && state.activeDeviceId) {
          try {
            const res = await fetch(`/api/v1/devices/${state.activeDeviceId}/schedules/${sid}`, {
              method: "DELETE",
              credentials: "same-origin"
            });
            if (!res.ok) throw new Error("Failed deleting schedule");
            showToast("Schedule deleted", "info");
            await loadSchedules();
          } catch (err) {
            showToast(err.message, "error");
          }
        } else {
          state.schedules = state.schedules.filter((x) => x.id !== sid);
          renderSchedulesList();
          showToast("Demo schedule deleted", "info");
        }
      });
    });
  }

  // ===================== ANDROID & iOS PWA INSTALL =====================
  function initPwaInstall() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const installBtn = document.getElementById("btn-install-app");
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);

    if (isIos && !isStandalone && installBtn) {
      installBtn.style.display = "inline-flex";
    }

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      if (installBtn && !isStandalone) installBtn.style.display = "inline-flex";
    });

    window.addEventListener("appinstalled", () => {
      state.deferredInstallPrompt = null;
      if (installBtn) installBtn.style.display = "none";
      showToast("WattsOn installed on your device!", "success");
    });
  }

  async function triggerAppInstall() {
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      const choice = await state.deferredInstallPrompt.userChoice.catch(() => null);
      state.deferredInstallPrompt = null;
      if (choice && choice.outcome === "accepted") {
        const installBtn = document.getElementById("btn-install-app");
        if (installBtn) installBtn.style.display = "none";
      }
      return;
    }
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    if (isStandalone) {
      showToast("WattsOn is already installed as an app.", "success");
      return;
    }
    document.getElementById("ios-install-modal")?.classList.add("open");
  }

  // ===================== CSV EXPORT (Full 30-Day Filtered Dataset) =====================
  function exportEventLogCsv() {
    const filter = document.getElementById("cs-log-filter")?.dataset.value || "all";
    const rows = state.eventLogs.filter((r) => filter === "all" || r.roomFilter === filter);
    const headers = ["DateTime_MYT", "Circuit", "Room", "Action", "Voltage", "Current", "Power", "Source"];
    const lines = [headers.join(",")];
    rows.forEach((r) => {
      lines.push([`"${r.time}"`, `"${r.circuit}"`, r.room, `"${r.action}"`, r.voltage, r.current, r.power, `"${r.source}"`].join(","));
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `wattson-30day-telemetry-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${rows.length} telemetry events to CSV`, "success");
  }

  // ===================== EVENT BINDINGS =====================
  function bindUiControls() {
    // Dynamic copyright year
    setText("copyright-year", String(new Date().getFullYear()));

    // Theme button
    document.getElementById("btn-theme-toggle")?.addEventListener("click", () => {
      applyTheme(!document.body.classList.contains("dark"));
    });

    // Header navigation
    document.getElementById("nav-office")?.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    document.getElementById("nav-analytics")?.addEventListener("click", () => {
      document.getElementById("analytics-sheet")?.scrollIntoView({ behavior: "smooth" });
    });
    document.getElementById("btn-scroll-analytics")?.addEventListener("click", () => {
      document.getElementById("analytics-sheet")?.scrollIntoView({ behavior: "smooth" });
    });
    document.getElementById("btn-expand-3d")?.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    // Master, Room & Inspector Switch buttons
    document.getElementById("btn-all-on")?.addEventListener("click", () => switchAllLoads(true));
    document.getElementById("btn-all-off")?.addEventListener("click", () => switchAllLoads(false));
    document.getElementById("btn-insp-toggle")?.addEventListener("click", () => {
      toggleLoad(state.selectedLoadIdx, null, "Inspector");
    });
    document.getElementById("btn-insp-room-on")?.addEventListener("click", () => switchRoomLoads(state.selectedRoom, true));
    document.getElementById("btn-insp-room-off")?.addEventListener("click", () => switchRoomLoads(state.selectedRoom, false));
    document.getElementById("r1-group-header")?.addEventListener("click", () => selectRoom(1));
    document.getElementById("r2-group-header")?.addEventListener("click", () => selectRoom(2));

    // PWA Install Buttons (Top Bar & Settings Modal)
    document.getElementById("btn-install-app")?.addEventListener("click", triggerAppInstall);
    document.getElementById("btn-settings-install")?.addEventListener("click", triggerAppInstall);
    const iosModal = document.getElementById("ios-install-modal");
    const closeIosModal = () => iosModal?.classList.remove("open");
    document.getElementById("btn-close-ios-install")?.addEventListener("click", closeIosModal);
    iosModal?.addEventListener("click", (e) => {
      if (e.target === iosModal) closeIosModal();
    });

    // Automated Schedules Modal & Form
    initCustomSelect("cs-sched-target");
    initCustomSelect("cs-sched-action");
    document.querySelectorAll("#sched-days-group .day-pill").forEach((pill) => {
      pill.addEventListener("click", () => pill.classList.toggle("active"));
    });

    const schedModal = document.getElementById("schedules-modal");
    const openSchedModal = () => {
      schedModal?.classList.add("open");
      loadSchedules();
    };
    const closeSchedModal = () => schedModal?.classList.remove("open");
    document.getElementById("nav-schedules")?.addEventListener("click", openSchedModal);
    document.getElementById("btn-close-schedules")?.addEventListener("click", closeSchedModal);
    schedModal?.addEventListener("click", (e) => {
      if (e.target === schedModal) closeSchedModal();
    });

    document.getElementById("form-create-schedule")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = document.getElementById("sched-name")?.value.trim();
      const targetRaw = document.getElementById("cs-sched-target")?.dataset.value || "all:0";
      const action = document.getElementById("cs-sched-action")?.dataset.value || "ON";
      const time_myt = document.getElementById("sched-time")?.value || "08:30";
      const days = Array.from(document.querySelectorAll("#sched-days-group .day-pill.active"))
        .map((el) => Number(el.dataset.day));

      if (!name) return;
      if (!days.length) {
        showToast("Please select at least one repeat day.", "error");
        return;
      }

      const [target_type, idxStr] = targetRaw.split(":");
      const target_index = target_type === "all" ? null : Number(idxStr);

      if (state.backendAvailable && state.activeDeviceId) {
        try {
          const res = await fetch(`/api/v1/devices/${state.activeDeviceId}/schedules`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ name, target_type, target_index, action, time_myt, days_of_week: days })
          });
          const body = await res.json();
          if (!res.ok) throw new Error(body.error || body.detail || "Failed creating schedule");
          document.getElementById("sched-name").value = "";
          showToast(`Schedule "${name}" saved (${time_myt} MYT)`, "success");
          await loadSchedules();
        } catch (err) {
          showToast(err.message, "error");
        }
      } else {
        state.schedules.push({
          id: Date.now(),
          name,
          target_type,
          target_index,
          action,
          time_myt,
          days_of_week: days,
          enabled: true
        });
        document.getElementById("sched-name").value = "";
        renderSchedulesList();
        showToast(`Preview schedule "${name}" added (${time_myt} MYT)`, "success");
      }
    });

    // Plugged Appliance, Log Filter & Page Size Bespoke Liquid Glass Dropdowns
    initCustomSelect("cs-appliance", (val) => {
      applySocketAppliance(state.selectedLoadIdx, val, true);
    });
    initCustomSelect("cs-log-filter", () => {
      state.logPage = 1;
      renderEventLogTable();
    });
    initCustomSelect("cs-log-pagesize", (val) => {
      state.logPageSize = Number(val) || 10;
      state.logPage = 1;
      renderEventLogTable();
    });
    document.getElementById("btn-log-prev")?.addEventListener("click", () => {
      if (state.logPage > 1) {
        state.logPage--;
        renderEventLogTable();
      }
    });
    document.getElementById("btn-log-next")?.addEventListener("click", () => {
      state.logPage++;
      renderEventLogTable();
    });
    document.addEventListener("click", () => closeAllCustomSelects());
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeAllCustomSelects();
    });

    // Camera Presets
    document.querySelectorAll("[data-cam]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-cam]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        if (window.WattsOn3D) window.WattsOn3D.setCameraPreset(btn.dataset.cam);
      });
    });

    // Demo Mode toggle
    document.getElementById("btn-demo-toggle")?.addEventListener("click", () => {
      setDemoMode(!state.demoMode);
      showToast(state.demoMode ? "Interactive Demo telemetry resumed" : "Demo paused — listening for live ESP32", "info");
    });

    // Chart mode tabs
    document.querySelectorAll("[data-chart-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-chart-mode]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        if (window.WattsOnCharts) window.WattsOnCharts.setMode(btn.dataset.chartMode, state.loads);
      });
    });

    // Overload Guard controls (syncs to paired ESP32 backend config too!)
    const syncOverloadToBackend = async () => {
      if (!state.backendAvailable || !state.activeDeviceId) return;
      try {
        await fetch(`/api/v1/devices/${state.activeDeviceId}/overload`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            overload_enabled: state.overloadEnabled,
            overload_limit_va: state.overloadLimitVA
          })
        });
      } catch (_) {}
    };

    const slider = document.getElementById("cutoff-slider");
    slider?.addEventListener("input", () => {
      state.overloadLimitVA = Number(slider.value);
      setText("cutoff-slider-label", `${state.overloadLimitVA} VA`);
      renderAllTelemetry();
    });
    slider?.addEventListener("change", syncOverloadToBackend);
    document.getElementById("toggle-overload-guard")?.addEventListener("click", (e) => {
      state.overloadEnabled = !state.overloadEnabled;
      e.currentTarget.classList.toggle("on", state.overloadEnabled);
      renderAllTelemetry();
      syncOverloadToBackend();
    });

    // Export CSV
    document.getElementById("btn-export-csv")?.addEventListener("click", exportEventLogCsv);

    // Settings & Admin Modals
    const modal = document.getElementById("settings-modal");
    const openModal = () => modal?.classList.add("open");
    const closeModal = () => modal?.classList.remove("open");
    document.getElementById("nav-settings")?.addEventListener("click", openModal);
    document.getElementById("btn-node-status")?.addEventListener("click", openModal);
    document.getElementById("btn-close-settings")?.addEventListener("click", closeModal);
    modal?.addEventListener("click", (e) => {
      if (e.target === modal) closeModal();
    });

    const adminModal = document.getElementById("admin-modal");
    const openAdminModal = () => {
      if (!state.authenticatedUser?.is_admin) {
        showToast("Admin access required", "error");
        return;
      }
      adminModal?.classList.add("open");
      loadAdminPanel();
    };
    const closeAdminModal = () => adminModal?.classList.remove("open");
    document.getElementById("nav-admin")?.addEventListener("click", openAdminModal);
    document.getElementById("btn-close-admin")?.addEventListener("click", closeAdminModal);
    document.getElementById("btn-admin-refresh")?.addEventListener("click", loadAdminPanel);
    adminModal?.addEventListener("click", (e) => {
      if (e.target === adminModal) closeAdminModal();
    });

    // Admin modal tab switcher
    document.querySelectorAll("[data-admin-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.adminTab;
        document.querySelectorAll("[data-admin-tab]").forEach((b) => b.classList.toggle("active", b === btn));
        ["users", "rooms", "audit"].forEach((t) => {
          const sec = document.getElementById(`admin-tab-${t}`);
          if (sec) sec.style.display = t === tab ? "flex" : "none";
        });
      });
    });

    // Admin audit log filter pills
    document.querySelectorAll("[data-audit-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.adminAuditFilter = btn.dataset.auditFilter;
        document.querySelectorAll("[data-audit-filter]").forEach((b) => b.classList.toggle("active", b === btn));
        loadAdminPanel();
      });
    });

    // Admin Add / Promote Another Admin Form
    document.getElementById("form-add-admin")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = document.getElementById("add-admin-email")?.value.trim();
      const full_name = document.getElementById("add-admin-name")?.value.trim() || "WattsOn Admin";
      const password = document.getElementById("add-admin-password")?.value || "";
      if (!email) return;
      try {
        const res = await fetch("/api/v1/admin/users/add-admin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ email, full_name, password: password || null })
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || body.detail || "Could not add admin");
        document.getElementById("add-admin-email").value = "";
        document.getElementById("add-admin-name").value = "";
        document.getElementById("add-admin-password").value = "";
        showToast(body.message, "success");
        await loadAdminPanel();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // Dashboard Room 1 & Room 2 Admin Penalty Lock Buttons
    document.getElementById("btn-lock-room1")?.addEventListener("click", () => toggleRoomLock(1));
    document.getElementById("btn-lock-room2")?.addEventListener("click", () => toggleRoomLock(2));

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeModal();
        closeAdminModal();
        closeSchedModal();
        closeIosModal();
      }
    });

    // Mobile Bottom Tab Bar Navigation + Scroll Sync
    const mobTabs = document.querySelectorAll("[data-mob-nav]");
    const setActiveMobTab = (key) => {
      mobTabs.forEach((b) => b.classList.toggle("active", b.dataset.mobNav === key));
    };
    mobTabs.forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.mobNav;
        setActiveMobTab(target);
        if (target === "office") {
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else if (target === "switches") {
          const el = document.getElementById("switchboard-section");
          if (el) {
            const top = el.getBoundingClientRect().top + window.scrollY - 68;
            window.scrollTo({ top, behavior: "smooth" });
          }
        } else if (target === "analytics") {
          document.getElementById("analytics-sheet")?.scrollIntoView({ behavior: "smooth" });
        } else if (target === "schedules") {
          openSchedModal();
        } else if (target === "settings") {
          openModal();
        } else if (target === "admin") {
          openAdminModal();
        }
      });
    });

    window.addEventListener("scroll", () => {
      if (window.innerWidth > 768) return;
      const analyticsEl = document.getElementById("analytics-sheet");
      const switchEl = document.getElementById("switchboard-section");
      const y = window.scrollY || 0;
      if (analyticsEl && y >= analyticsEl.offsetTop - 160) {
        setActiveMobTab("analytics");
      } else if (switchEl && y >= switchEl.offsetTop - 180) {
        setActiveMobTab("switches");
      } else {
        setActiveMobTab("office");
      }
    }, { passive: true });

    // Pair ESP32 Device
    document.getElementById("btn-pair-device")?.addEventListener("click", async () => {
      const name = document.getElementById("input-device-name")?.value.trim();
      const mac = document.getElementById("input-device-mac")?.value.trim().toUpperCase();
      if (!mac || mac.length < 11) {
        showToast("Enter a valid ESP32 MAC address (e.g. AA:BB:CC:DD:EE:FF)", "error");
        return;
      }
      if (!state.backendAvailable) {
        setText("paired-devices-summary", `Saved locally: ${name || "WattsOn DB"} (${mac}) — ready when backend is online.`);
        showToast("ESP32 MAC saved in preview session", "success");
        return;
      }
      try {
        const res = await fetch("/api/v1/devices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ name: name || "WattsOn DB Box", mac_address: mac })
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || body.detail || "Failed to pair device");
        document.getElementById("input-device-mac").value = "";
        showToast(`ESP32 ${body.data.mac_address} paired to your account!`, "success");
        await loadUserDevices();
      } catch (err) {
        showToast(err.message || "Could not pair device (please sign in first)", "error");
      }
    });
  }

  // ===================== BOOTSTRAP =====================
  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    buildSwitchboardLists();
    bindUiControls();
    initScrollShrink();

    // Seed 30 days of realistic presentation logs for Demo Mode (replaced by real DB 30d logs once paired)
    state.eventLogs = buildDemo30DayEvents();
    renderEventLogTable();

    // Initialize 3D Two-Room Office Twin
    if (window.WattsOn3D) {
      window.WattsOn3D.init("office-3d-canvas", {
        onSelect: (idx) => selectLoad(idx),
        onSelectRoom: (rm) => selectRoom(rm),
        onToggle: (idx) => toggleLoad(idx, null, "3D Twin")
      });
    }

    initPwaInstall();

    // Restore any user-selected appliances per socket (default: clean neutral outlets)
    restoreSavedSocketAppliances();

    // Initialize Charts + 30-day realistic presentation dataset
    state.monthlyUsage = buildDemoMonthlyUsage();
    if (window.WattsOnCharts) {
      window.WattsOnCharts.init();
      window.WattsOnCharts.setMonthlyData(state.monthlyUsage.daily, state.monthlyUsage);
      window.WattsOnCharts.pushSample(state.loads, mytTimeString());
    }

    renderRoomUsageCards();
    renderAllTelemetry();
    startDemoTicker();
    startClientHeartbeatWatchdog();
    initBackendSession();
  });
})();
