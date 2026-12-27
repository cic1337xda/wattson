/**
 * ============================================================================
 * WattsOn — Chart.js Analytics & Live Sparkline Engine (charts.js)
 * ============================================================================
 * Modes:
 *   - "monthly": 30-Day Daily kWh Stacked Bar (Room 1 vs Room 2)
 *   - "trend":   Live Real-Time Apparent Power (VA) Line Chart
 *   - "rooms":   Live Room 1 vs Room 2 Circuit Breakdown (VA)
 *   - "loads":   Live 6-Channel Comparison (VA)
 * Plus a lightweight canvas sparkline in the Right Inspector HUD.
 * ============================================================================
 */

(function () {
  "use strict";

  let mainChart = null;
  let currentChartMode = "monthly"; // Default to impressive 30-day Room Usage view!

  const MAX_POINTS = 36;
  const labels = [];
  const totalSeries = [];
  const room1Series = [];
  const room2Series = [];
  let monthlyDaily = [];
  let monthlySummary = null;

  // Per-load sparkline buffers (6 loads x 40 points)
  const loadSparkBuffers = Array.from({ length: 6 }, () => new Array(40).fill(0));

  function getPalette() {
    const dark = document.body.classList.contains("dark");
    return {
      text: dark ? "#b2b3bd" : "#62636c",
      title: dark ? "#eeeef0" : "#1e1f24",
      grid: dark ? "rgba(255,255,255,0.07)" : "rgba(30,31,36,0.08)",
      blue: "#3d63dd",
      blueFill: dark ? "rgba(61, 99, 221, 0.22)" : "rgba(61, 99, 221, 0.14)",
      green: "#32D74B",
      greenFill: dark ? "rgba(50, 215, 75, 0.18)" : "rgba(50, 215, 75, 0.12)",
      amber: "#F59E0B",
      amberFill: dark ? "rgba(245, 158, 11, 0.20)" : "rgba(245, 158, 11, 0.14)",
      teal: "#0EA5E9"
    };
  }

  function initSeedHistory() {
    const now = Date.now();
    for (let i = MAX_POINTS - 1; i >= 0; i--) {
      const ts = new Date(now - i * 2000);
      labels.push(ts.toLocaleTimeString("en-GB", { hour12: false }));
      totalSeries.push(0);
      room1Series.push(0);
      room2Series.push(0);
    }
  }

  function baseChartOptions(p, yLabel) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 220 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          position: "top",
          align: "end",
          labels: {
            color: p.text,
            boxWidth: 10,
            boxHeight: 10,
            usePointStyle: true,
            pointStyle: "circle",
            font: { size: 11.5, weight: "600" }
          }
        },
        tooltip: {
          backgroundColor: "rgba(17, 17, 19, 0.94)",
          titleColor: "#eeeef0",
          bodyColor: "#b2b3bd",
          borderColor: "rgba(255,255,255,0.14)",
          borderWidth: 1,
          padding: 10,
          cornerRadius: 12
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            color: p.text,
            maxTicksLimit: 10,
            font: { family: "JetBrains Mono", size: 10 }
          }
        },
        y: {
          beginAtZero: true,
          grid: { color: p.grid },
          title: { display: true, text: yLabel, color: p.text, font: { size: 11 } },
          ticks: {
            color: p.text,
            font: { family: "JetBrains Mono", size: 11 }
          }
        }
      }
    };
  }

  function buildMainChart() {
    const canvas = document.getElementById("main-energy-chart");
    if (!canvas || typeof Chart === "undefined") return;
    if (mainChart) {
      mainChart.destroy();
      mainChart = null;
    }

    const p = getPalette();
    const ctx = canvas.getContext("2d");

    if (currentChartMode === "monthly") {
      const mLabels = monthlyDaily.map((d) => d.label);
      const r1Data = monthlyDaily.map((d) => Number((d.room1_kwh || 0).toFixed(2)));
      const r2Data = monthlyDaily.map((d) => Number((d.room2_kwh || 0).toFixed(2)));

      mainChart = new Chart(ctx, {
        type: "bar",
        data: {
          labels: mLabels,
          datasets: [
            {
              label: "Room 1 · Workspace (kWh)",
              data: r1Data,
              backgroundColor: p.blue,
              borderRadius: 5,
              maxBarThickness: 18
            },
            {
              label: "Room 2 · Studio Suite (kWh)",
              data: r2Data,
              backgroundColor: p.green,
              borderRadius: 5,
              maxBarThickness: 18
            }
          ]
        },
        options: {
          ...baseChartOptions(p, "Energy (kWh / day)"),
          scales: {
            x: {
              stacked: true,
              grid: { display: false },
              ticks: { color: p.text, maxTicksLimit: 10, font: { family: "JetBrains Mono", size: 10 } }
            },
            y: {
              stacked: true,
              beginAtZero: true,
              grid: { color: p.grid },
              title: { display: true, text: "Daily Energy (kWh)", color: p.text, font: { size: 11 } },
              ticks: { color: p.text, font: { family: "JetBrains Mono", size: 11 } }
            }
          }
        }
      });
    } else if (currentChartMode === "trend") {
      mainChart = new Chart(ctx, {
        type: "line",
        data: {
          labels: [...labels],
          datasets: [
            {
              label: "Total Building (VA)",
              data: [...totalSeries],
              borderColor: p.blue,
              backgroundColor: p.blueFill,
              borderWidth: 2.5,
              fill: true,
              tension: 0.35,
              pointRadius: 0,
              pointHoverRadius: 4
            },
            {
              label: "Room 1 (VA)",
              data: [...room1Series],
              borderColor: p.green,
              backgroundColor: "transparent",
              borderWidth: 1.8,
              borderDash: [4, 3],
              tension: 0.35,
              pointRadius: 0
            },
            {
              label: "Room 2 (VA)",
              data: [...room2Series],
              borderColor: p.amber,
              backgroundColor: "transparent",
              borderWidth: 1.8,
              borderDash: [4, 3],
              tension: 0.35,
              pointRadius: 0
            }
          ]
        },
        options: baseChartOptions(p, "Power (VA)")
      });
    } else if (currentChartMode === "rooms") {
      // 30-Day Room Split (Socket 1 / Socket 2 / Ceiling Lamp in kWh) — ALWAYS rich & never blank!
      const r1 = monthlySummary?.room1 || { socket1_kwh: 0, socket2_kwh: 0, lamp_kwh: 0 };
      const r2 = monthlySummary?.room2 || { socket1_kwh: 0, socket2_kwh: 0, lamp_kwh: 0 };
      mainChart = new Chart(ctx, {
        type: "bar",
        data: {
          labels: ["Room 1 · Workspace", "Room 2 · Studio Suite"],
          datasets: [
            {
              label: "Socket 1 (30d kWh)",
              data: [Number((r1.socket1_kwh || 0).toFixed(1)), Number((r2.socket1_kwh || 0).toFixed(1))],
              backgroundColor: p.blue,
              borderRadius: 10,
              maxBarThickness: 64
            },
            {
              label: "Socket 2 (30d kWh)",
              data: [Number((r1.socket2_kwh || 0).toFixed(1)), Number((r2.socket2_kwh || 0).toFixed(1))],
              backgroundColor: p.green,
              borderRadius: 10,
              maxBarThickness: 64
            },
            {
              label: "Ceiling Lamp (30d kWh)",
              data: [Number((r1.lamp_kwh || 0).toFixed(1)), Number((r2.lamp_kwh || 0).toFixed(1))],
              backgroundColor: p.amber,
              borderRadius: 10,
              maxBarThickness: 64
            }
          ]
        },
        options: {
          ...baseChartOptions(p, "30-Day Energy (kWh)"),
          scales: {
            x: {
              stacked: true,
              grid: { display: false },
              ticks: { color: p.text, font: { size: 12, weight: "600" } }
            },
            y: {
              stacked: true,
              beginAtZero: true,
              grid: { color: p.grid },
              title: { display: true, text: "30-Day Energy (kWh)", color: p.text, font: { size: 11 } },
              ticks: { color: p.text, font: { family: "JetBrains Mono", size: 11 } }
            }
          }
        }
      });
    } else {
      // 6-Load 30-Day kWh Comparison — ALWAYS populated even when relays are OFF!
      const r1 = monthlySummary?.room1 || { socket1_kwh: 0, socket2_kwh: 0, lamp_kwh: 0 };
      const r2 = monthlySummary?.room2 || { socket1_kwh: 0, socket2_kwh: 0, lamp_kwh: 0 };
      mainChart = new Chart(ctx, {
        type: "bar",
        data: {
          labels: ["R1 Sock 1", "R1 Sock 2", "R2 Sock 1", "R2 Sock 2", "R1 Lamp", "R2 Lamp"],
          datasets: [
            {
              label: "30-Day Usage (kWh)",
              data: [
                Number((r1.socket1_kwh || 0).toFixed(1)),
                Number((r1.socket2_kwh || 0).toFixed(1)),
                Number((r2.socket1_kwh || 0).toFixed(1)),
                Number((r2.socket2_kwh || 0).toFixed(1)),
                Number((r1.lamp_kwh || 0).toFixed(1)),
                Number((r2.lamp_kwh || 0).toFixed(1))
              ],
              backgroundColor: [p.blue, p.green, p.blue, p.green, p.amber, p.amber],
              borderRadius: 10,
              maxBarThickness: 52
            }
          ]
        },
        options: baseChartOptions(p, "30-Day Energy (kWh)")
      });
    }
  }

  function setMonthlyData(dailyArray, summaryObj = null) {
    monthlyDaily = Array.isArray(dailyArray) ? dailyArray : [];
    if (summaryObj) monthlySummary = summaryObj;
    if (currentChartMode === "monthly" || currentChartMode === "rooms" || currentChartMode === "loads") {
      buildMainChart();
    }
  }

  function pushSample(loads, timestampLabel) {
    const r1 = (loads[0]?.power || 0) + (loads[1]?.power || 0) + (loads[4]?.power || 0);
    const r2 = (loads[2]?.power || 0) + (loads[3]?.power || 0) + (loads[5]?.power || 0);
    const total = r1 + r2;

    labels.push(timestampLabel);
    totalSeries.push(Number(total.toFixed(1)));
    room1Series.push(Number(r1.toFixed(1)));
    room2Series.push(Number(r2.toFixed(1)));

    if (labels.length > MAX_POINTS) {
      labels.shift();
      totalSeries.shift();
      room1Series.shift();
      room2Series.shift();
    }

    loads.forEach((l, i) => {
      if (loadSparkBuffers[i]) {
        loadSparkBuffers[i].push(Number(l.power) || 0);
        if (loadSparkBuffers[i].length > 40) loadSparkBuffers[i].shift();
      }
    });

    if (!mainChart || currentChartMode !== "trend") return;

    mainChart.data.labels = [...labels];
    mainChart.data.datasets[0].data = [...totalSeries];
    mainChart.data.datasets[1].data = [...room1Series];
    mainChart.data.datasets[2].data = [...room2Series];
    mainChart.update("none");
  }

  function drawInspectorSparkline(loadIdx, isLamp) {
    const canvas = document.getElementById("inspector-sparkline");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 280;
    const h = canvas.clientHeight || 80;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const data = loadSparkBuffers[loadIdx] || [];
    if (data.length < 2) return;

    const maxVal = Math.max(30, ...data) * 1.15;
    const stroke = isLamp ? "#F59E0B" : "#32D74B";
    const fill = isLamp ? "rgba(245, 158, 11, 0.16)" : "rgba(50, 215, 75, 0.16)";

    ctx.strokeStyle = document.body.classList.contains("dark")
      ? "rgba(255,255,255,0.06)"
      : "rgba(30,31,36,0.07)";
    ctx.lineWidth = 1;
    for (let g = 1; g <= 2; g++) {
      const gy = (h / 3) * g;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    ctx.beginPath();
    data.forEach((val, idx) => {
      const x = (idx / (data.length - 1)) * w;
      const y = h - 6 - (val / maxVal) * (h - 14);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.stroke();

    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function drawRoomSparkline(roomNumber) {
    const canvas = document.getElementById("inspector-sparkline");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 280;
    const h = canvas.clientHeight || 80;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const data = roomNumber === 1 ? room1Series : room2Series;
    if (data.length < 2) return;

    const maxVal = Math.max(40, ...data) * 1.15;
    const stroke = roomNumber === 1 ? "#3d63dd" : "#32D74B";
    const fill = roomNumber === 1 ? "rgba(61, 99, 221, 0.18)" : "rgba(50, 215, 75, 0.16)";

    ctx.strokeStyle = document.body.classList.contains("dark")
      ? "rgba(255,255,255,0.06)"
      : "rgba(30,31,36,0.07)";
    ctx.lineWidth = 1;
    for (let g = 1; g <= 2; g++) {
      const gy = (h / 3) * g;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    ctx.beginPath();
    data.forEach((val, idx) => {
      const x = (idx / (data.length - 1)) * w;
      const y = h - 6 - (val / maxVal) * (h - 14);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.stroke();

    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function setMode(mode, loads) {
    currentChartMode = mode;
    buildMainChart();
    if (loads && mode !== "monthly") {
      pushSample(loads, labels[labels.length - 1] || "");
    }
  }

  function refreshTheme(loads) {
    buildMainChart();
    if (loads && mainChart && currentChartMode === "trend") {
      mainChart.update("none");
    }
  }

  function init() {
    initSeedHistory();
    buildMainChart();
  }

  window.WattsOnCharts = {
    init,
    setMonthlyData,
    pushSample,
    drawInspectorSparkline,
    drawRoomSparkline,
    setMode,
    refreshTheme
  };
})();
