/**
 * ============================================================================
 * WattsOn — Cinema 3D Login & Authentication Controller (auth.js)
 * ============================================================================
 * Strictly uses HttpOnly SameSite=Lax session cookies via FastAPI endpoints.
 * Drives the full-bleed 3D Skyscraper Office cinema backdrop + 6-box OTP flow.
 * ============================================================================
 */

(function () {
  "use strict";

  let pendingOtpEmail = "";
  let cinemaPaused = false;
  let showcaseTimer = null;
  let showcaseStep = 0;

  const SHOWCASE_LOADS = [
    { id: 0, isOn: true,  current: 0.275, power: 65.3 }, // R1 Sock 1: Laptop
    { id: 1, isOn: true,  current: 0.300, power: 71.3 }, // R1 Sock 2: Stand Fan
    { id: 2, isOn: false, current: 0.0,   power: 0.0  }, // R2 Sock 1: Monitor
    { id: 3, isOn: true,  current: 0.245, power: 58.2 }, // R2 Sock 2: Air Purifier
    { id: 4, isOn: true,  current: 0.092, power: 21.8 }, // R1 Ceiling Lamp
    { id: 5, isOn: true,  current: 0.091, power: 21.6 }  // R2 Ceiling Lamp
  ];

  // ===================== THEME ENGINE =====================
  function applyTheme(dark) {
    document.body.classList.toggle("dark", dark);
    document.body.classList.toggle("light", !dark);
    const sun = document.getElementById("login-icon-sun");
    const moon = document.getElementById("login-icon-moon");
    if (sun) sun.style.display = dark ? "block" : "none";
    if (moon) moon.style.display = dark ? "none" : "block";
    try { localStorage.setItem("wattson_theme", dark ? "dark" : "light"); } catch (_) {}
    if (window.WattsOn3D) window.WattsOn3D.setTheme(dark);
  }

  function initTheme() {
    let saved = "dark";
    try { saved = localStorage.getItem("wattson_theme") || "dark"; } catch (_) {}
    applyTheme(saved === "dark");
  }

  // ===================== ALERTS & VIEWS =====================
  function showAlert(msg, kind = "error") {
    const el = document.getElementById("auth-alert");
    if (!el) return;
    el.style.display = "block";
    el.textContent = msg;
    if (kind === "success") {
      el.style.background = "var(--status-ok-soft)";
      el.style.border = "1px solid rgba(50, 215, 75, 0.42)";
      el.style.color = "var(--status-ok)";
    } else {
      el.style.background = "var(--status-danger-soft)";
      el.style.border = "1px solid rgba(255, 69, 58, 0.42)";
      el.style.color = "var(--status-danger)";
    }
  }

  function clearAlert() {
    const el = document.getElementById("auth-alert");
    if (el) el.style.display = "none";
  }

  function switchView(view) {
    clearAlert();
    ["login", "register", "otp", "forgot", "reset"].forEach((name) => {
      const sec = document.getElementById(`${name}-view`);
      if (sec) sec.style.display = name === view ? "block" : "none";
    });
    if (view === "otp") {
      const firstCell = document.querySelector("#otp-boxes .otp-cell");
      if (firstCell) setTimeout(() => firstCell.focus(), 60);
    }
  }

  // ===================== PASSWORD STRENGTH METER =====================
  function evaluateStrength(pwd, barId, textId) {
    let score = 0;
    if (pwd.length >= 8) score++;
    if (/[A-Z]/.test(pwd)) score++;
    if (/[a-z]/.test(pwd)) score++;
    if (/[0-9]/.test(pwd)) score++;
    if (/[^A-Za-z0-9]/.test(pwd)) score++;

    const bar = document.getElementById(barId);
    const txt = document.getElementById(textId);
    if (!bar || !txt) return;

    bar.style.width = `${(score / 5) * 100}%`;
    if (!pwd) {
      bar.style.width = "0%";
      txt.textContent = "";
    } else if (score <= 2) {
      bar.style.background = "var(--status-danger)";
      txt.textContent = "Weak — add uppercase, digit & symbol";
    } else if (score <= 4) {
      bar.style.background = "var(--status-warn)";
      txt.textContent = "Almost there — include all 4 character types";
    } else {
      bar.style.background = "var(--status-ok)";
      txt.textContent = "Strong password ready";
    }
  }

  // ===================== 6-BOX OTP INPUT UX =====================
  function initOtpBoxes() {
    const cells = Array.from(document.querySelectorAll("#otp-boxes .otp-cell"));
    cells.forEach((cell, idx) => {
      cell.addEventListener("input", () => {
        const clean = cell.value.replace(/\D/g, "");
        cell.value = clean.slice(-1);
        if (cell.value && idx < cells.length - 1) {
          cells[idx + 1].focus();
        }
      });

      cell.addEventListener("keydown", (e) => {
        if (e.key === "Backspace" && !cell.value && idx > 0) {
          cells[idx - 1].focus();
        }
      });

      cell.addEventListener("paste", (e) => {
        e.preventDefault();
        const pasted = (e.clipboardData || window.clipboardData).getData("text").replace(/\D/g, "").slice(0, 6);
        pasted.split("").forEach((ch, i) => {
          if (cells[i]) cells[i].value = ch;
        });
        const focusIdx = Math.min(pasted.length, cells.length - 1);
        cells[focusIdx]?.focus();
      });
    });
  }

  function readOtpValue() {
    return Array.from(document.querySelectorAll("#otp-boxes .otp-cell"))
      .map((c) => c.value.trim())
      .join("");
  }

  function clearOtpBoxes() {
    document.querySelectorAll("#otp-boxes .otp-cell").forEach((c) => { c.value = ""; });
  }

  // ===================== LIVE 3D SKYSCRAPER CINEMA SHOWCASE =====================
  function initCinemaBackdrop() {
    if (!window.WattsOn3D) return;
    const ok = window.WattsOn3D.init("login-3d-stage");
    if (!ok) return;

    window.WattsOn3D.setCinemaMode(true);
    // Equip sleek appliances inside the 2-room skyscraper for living background motion
    window.WattsOn3D.setSocketAppliance(0, "laptop");
    window.WattsOn3D.setSocketAppliance(1, "fan");
    window.WattsOn3D.setSocketAppliance(2, "monitor");
    window.WattsOn3D.setSocketAppliance(3, "purifier");
    window.WattsOn3D.updateState(SHOWCASE_LOADS);

    const patterns = [
      [1, 1, 0, 1, 1, 1],
      [1, 1, 1, 1, 1, 0],
      [0, 1, 1, 0, 1, 1],
      [1, 0, 1, 1, 0, 1]
    ];
    const rated = [0.275, 0.300, 0.420, 0.245, 0.092, 0.091];

    function syncShowcasePills(voltage) {
      const totalP = SHOWCASE_LOADS.reduce((s, l) => s + (l.isOn ? l.power : 0), 0);
      const active = SHOWCASE_LOADS.filter((l) => l.isOn).length;
      const vEl = document.getElementById("showcase-voltage");
      const pEl = document.getElementById("showcase-power");
      const aEl = document.getElementById("showcase-active");
      if (vEl) vEl.textContent = `${voltage.toFixed(1)} V`;
      if (pEl) pEl.textContent = `${totalP.toFixed(1)} VA`;
      if (aEl) aEl.textContent = `${active} / 6 ON`;
    }

    syncShowcasePills(237.5);

    showcaseTimer = setInterval(() => {
      if (cinemaPaused) return;
      showcaseStep = (showcaseStep + 1) % patterns.length;
      const pat = patterns[showcaseStep];
      const voltage = 236.6 + Math.random() * 1.8;
      pat.forEach((on, i) => {
        SHOWCASE_LOADS[i].isOn = !!on;
        SHOWCASE_LOADS[i].current = on ? rated[i] : 0;
        SHOWCASE_LOADS[i].power = on ? rated[i] * voltage : 0;
      });
      window.WattsOn3D.updateState(SHOWCASE_LOADS);
      syncShowcasePills(voltage);
    }, 3600);
  }

  function toggleCinemaPause() {
    cinemaPaused = !cinemaPaused;
    if (window.WattsOn3D) window.WattsOn3D.setCinemaPaused(cinemaPaused);
    const btn = document.getElementById("cinema-pause-btn");
    const icon = document.getElementById("cinema-pause-icon");
    if (btn) btn.setAttribute("aria-pressed", cinemaPaused ? "true" : "false");
    if (icon) {
      icon.innerHTML = cinemaPaused
        ? `<polygon points="6 4 20 12 6 20 6 4"></polygon>`
        : `<rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect>`;
    }
  }

  // ===================== API HELPER =====================
  async function postJson(url, body, submitBtn = null) {
    const prevText = submitBtn ? submitBtn.textContent : "";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Please wait...";
    }
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(body)
      });
      let data = {};
      try { data = await res.json(); } catch (_) {}
      if (!res.ok) {
        const msg = data.error || data.detail || data.message || `Request failed (${res.status})`;
        throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
      }
      return data;
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevText;
      }
    }
  }

  // ===================== BOOTSTRAP =====================
  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    initOtpBoxes();
    initCinemaBackdrop();

    const yr = document.getElementById("copyright-year");
    if (yr) yr.textContent = String(new Date().getFullYear());

    document.getElementById("theme-toggle-btn")?.addEventListener("click", () => {
      applyTheme(!document.body.classList.contains("dark"));
    });
    document.getElementById("cinema-pause-btn")?.addEventListener("click", toggleCinemaPause);

    document.querySelectorAll("[data-switch-view]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.switchView));
    });

    document.getElementById("reg-password")?.addEventListener("input", (e) => {
      evaluateStrength(e.target.value, "reg-strength-bar", "reg-strength-text");
    });
    document.getElementById("reset-new-password")?.addEventListener("input", (e) => {
      evaluateStrength(e.target.value, "reset-strength-bar", "reset-strength-text");
    });

    // 1. Login Form
    document.getElementById("login-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearAlert();
      const email = document.getElementById("login-email").value.trim();
      const password = document.getElementById("login-password").value;
      const btn = document.getElementById("login-submit-btn");
      try {
        await postJson("/api/v1/auth/login", { email, password }, btn);
        showAlert("Signed in! Opening WattsOn dashboard...", "success");
        setTimeout(() => { window.location.href = "/"; }, 600);
      } catch (err) {
        if (err.message.toLowerCase().includes("verify")) {
          pendingOtpEmail = email;
          const targetEl = document.getElementById("otp-target-email");
          if (targetEl) targetEl.textContent = email;
          clearOtpBoxes();
          switchView("otp");
        }
        showAlert(err.message);
      }
    });

    // 2. Register Form (triggers real Resend 6-digit OTP email!)
    document.getElementById("register-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearAlert();
      const full_name = document.getElementById("reg-name").value.trim();
      const email = document.getElementById("reg-email").value.trim();
      const password = document.getElementById("reg-password").value;
      const btn = document.getElementById("reg-submit-btn");
      try {
        await postJson("/api/v1/auth/register", { full_name, email, password }, btn);
        pendingOtpEmail = email;
        const targetEl = document.getElementById("otp-target-email");
        if (targetEl) targetEl.textContent = email;
        clearOtpBoxes();
        switchView("otp");
        showAlert("Verification code sent to your email via Resend!", "success");
      } catch (err) {
        showAlert(err.message);
      }
    });

    // 3. Verify 6-Digit OTP Form
    document.getElementById("otp-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearAlert();
      const code = readOtpValue();
      if (code.length !== 6) {
        showAlert("Please enter all 6 digits of your verification code.");
        return;
      }
      const btn = document.getElementById("otp-submit-btn");
      try {
        await postJson("/api/v1/auth/verify-otp", { email: pendingOtpEmail, code }, btn);
        showAlert("Email verified! Entering WattsOn dashboard...", "success");
        setTimeout(() => { window.location.href = "/"; }, 650);
      } catch (err) {
        showAlert(err.message);
      }
    });

    document.getElementById("resend-otp-btn")?.addEventListener("click", async () => {
      if (!pendingOtpEmail) return;
      clearAlert();
      try {
        await postJson("/api/v1/auth/resend-otp", { email: pendingOtpEmail });
        showAlert("A fresh 6-digit OTP has been dispatched to your email.", "success");
      } catch (err) {
        showAlert(err.message);
      }
    });

    // 4. Forgot Password Form
    document.getElementById("forgot-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearAlert();
      const email = document.getElementById("forgot-email").value.trim();
      const btn = document.getElementById("forgot-submit-btn");
      try {
        await postJson("/api/v1/auth/forgot-password", { email }, btn);
        document.getElementById("reset-email-hidden").value = email;
        switchView("reset");
        showAlert("If that email exists, a 6-digit recovery code has been sent.", "success");
      } catch (err) {
        showAlert(err.message);
      }
    });

    // 5. Reset Password Form
    document.getElementById("reset-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearAlert();
      const email = document.getElementById("reset-email-hidden").value.trim();
      const code = document.getElementById("reset-otp-code").value.trim();
      const new_password = document.getElementById("reset-new-password").value;
      const btn = document.getElementById("reset-submit-btn");
      try {
        await postJson("/api/v1/auth/reset-password", { email, code, new_password }, btn);
        switchView("login");
        showAlert("Password updated! Please sign in with your new password.", "success");
      } catch (err) {
        showAlert(err.message);
      }
    });
  });
})();
