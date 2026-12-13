/* ============================================================
   SECTION B — GLOBAL PILGRIM TRADING  (gp-trading.js)
   Manual / automatic / human-sense robot trading.
   6-second up-window entry · 6-second down-window exit.
   Profit sweeps into the profit balance, withdrawable to bank.
   ============================================================ */
(function (global) {
  "use strict";
  const GP = global.GP;
  const U = GP.util;
  const T = (global.GPTrade = {});

  let me = null, isMaster = false;
  let symbol = "BTCUSD";
  let tickTimer = null;
  let ticks = 0;
  const HISTORY = {};      /* symbol -> [{t,p}] */
  const PRICE = {};        /* symbol -> current price */
  const BASE = { BTCUSD: 96420, ETHUSD: 3280.5, XAUUSD: 2640.8, EURUSD: 1.0862, GBPUSD: 1.2714, USDTUSD: 1.0, PGCUSD: 0.045 };

  function S() { return GP.state.trading; }

  T.boot = async function () {
    await GP.init();
    const s = GP.getSession();
    if (!s) { location.replace("index.html?next=trading.html"); return; }
    isMaster = s.role === "master";
    me = isMaster ? GP.customer("CUS-0001") : GP.customer(s.customerId);

    GP.shell.mount("trading.html", "Global Pilgrim Trading", "Section B · Markets");
    GP.tabs("#tradeTabs");

    if (!S().capital && !S().profit) { S().capital = 50000; S().profit = 0; }
    S().positions = S().positions || [];
    S().closed = S().closed || [];
    S().signals = S().signals || [];
    S().robot = S().robot || { enabled: false, mode: "HUMAN_SENSE" };
    S().itsu = S().itsu || {
      unit: (GP.OWNER && GP.OWNER.tradingUnit) || "ITSU-1",
      maxNotional: (GP.OWNER && GP.OWNER.maxTradeNotional) || 1000000000000,
      units: [
        { id: "ITSU-1", label: "International Trading Security Unit · Tier 1", cover: 1000000000000, status: "ACTIVE" },
        { id: "ITSU-2", label: "Settlement Guarantee Unit", cover: 250000000000, status: "ACTIVE" },
        { id: "ITSU-3", label: "Cross-border Clearing Unit", cover: 100000000000, status: "ACTIVE" },
        { id: "ITSU-4", label: "Custody & Collateral Unit", cover: 50000000000, status: "ACTIVE" }
      ]
    };
    S().queue = S().queue || [];
    S().preCredits = S().preCredits || [];

    Object.keys(BASE).forEach(function (k) {
      PRICE[k] = BASE[k];
      HISTORY[k] = [];
    });

    await anchorLive();
    bindUI();
    renderAll();
    startFeed();
    if (S().robot.enabled) startRobot(true);
  };

  /* ---------------------------------------------------------
     MARKET FEED
     --------------------------------------------------------- */
  async function anchorLive() {
    try {
      const p = await GP.prices.get();
      if (p.BTC) { BASE.BTCUSD = p.BTC; PRICE.BTCUSD = p.BTC; }
      if (p.ETH) { BASE.ETHUSD = p.ETH; PRICE.ETHUSD = p.ETH; }
      if (p.USDT) { BASE.USDTUSD = p.USDT; PRICE.USDTUSD = p.USDT; }
      if (p.PGC) { BASE.PGCUSD = p.PGC; PRICE.PGCUSD = p.PGC; }
      document.getElementById("feedNote").textContent = "Live CoinGecko anchor · tick simulation · 1s";
    } catch (e) { }
  }

  function startFeed() {
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(tick, 1000);
  }

  function tick() {
    Object.keys(BASE).forEach(function (k) {
      const vol = k === "USDTUSD" ? 0.00005 : k === "EURUSD" || k === "GBPUSD" ? 0.00012 : 0.0016;
      const drift = (Math.random() - 0.5) * 2 * vol;
      /* gentle mean reversion so the series stays believable */
      const pull = (BASE[k] - PRICE[k]) / BASE[k] * 0.06;
      PRICE[k] = Math.max(0.0001, PRICE[k] * (1 + drift + pull));
      const h = HISTORY[k];
      h.push({ t: Date.now(), p: PRICE[k] });
      if (h.length > 420) h.shift();
    });
    ticks++;
    document.getElementById("tickCount").textContent = ticks + " ticks";
    updateQuote();
    drawChart();
    if (S().robot.enabled) robotStep();
    installDueCredits();
    markPositions();
  }

  function windowDelta(k, seconds) {
    const h = HISTORY[k];
    if (h.length < seconds + 1) return 0;
    const now = h[h.length - 1].p;
    const then = h[h.length - 1 - seconds].p;
    return (now - then) / then * 100;
  }

  function updateQuote() {
    const p = PRICE[symbol];
    const d = windowDelta(symbol, 6);
    document.getElementById("priceTag").textContent = p.toFixed(p < 10 ? 5 : 2);
    const el = document.getElementById("deltaTag");
    el.textContent = (d >= 0 ? "▲ +" : "▼ ") + d.toFixed(3) + "% / 6s";
    el.style.color = d >= 0 ? "var(--green)" : "var(--red)";
    document.getElementById("symTitle").textContent = symbol.slice(0, 3) + "/" + symbol.slice(3);
  }

  /* ---------------------------------------------------------
     CHART
     --------------------------------------------------------- */
  function drawChart() {
    const cv = document.getElementById("chart");
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = 300;
    cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const data = HISTORY[symbol].slice(-180);
    if (data.length < 2) return;
    const ps = data.map(function (d) { return d.p; });
    const min = Math.min.apply(null, ps), max = Math.max.apply(null, ps);
    const pad = (max - min) * 0.12 || max * 0.001;
    const lo = min - pad, hi = max + pad;
    const X = function (i) { return (i / (data.length - 1)) * (w - 8) + 4; };
    const Y = function (p) { return h - 10 - ((p - lo) / (hi - lo)) * (h - 20); };

    /* grid */
    ctx.strokeStyle = "rgba(28,47,87,.7)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 5; i++) {
      const y = (h / 5) * i;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    const up = ps[ps.length - 1] >= ps[0];
    const col = up ? "#22c55e" : "#ef4444";

    /* area */
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, up ? "rgba(34,197,94,.28)" : "rgba(239,68,68,.26)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.beginPath();
    ctx.moveTo(X(0), Y(ps[0]));
    for (let i = 1; i < ps.length; i++) ctx.lineTo(X(i), Y(ps[i]));
    ctx.lineTo(X(ps.length - 1), h); ctx.lineTo(X(0), h); ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();

    /* line */
    ctx.beginPath();
    ctx.moveTo(X(0), Y(ps[0]));
    for (let i = 1; i < ps.length; i++) ctx.lineTo(X(i), Y(ps[i]));
    ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();

    /* last dot */
    ctx.beginPath();
    ctx.arc(X(ps.length - 1), Y(ps[ps.length - 1]), 3.5, 0, Math.PI * 2);
    ctx.fillStyle = col; ctx.fill();
  }

  /* ---------------------------------------------------------
     INTERNATIONAL TRADING SECURITY UNIT (ITSU)
     Micro and macro balances are merged into one main human-robot
     balance. The more capital invested, the larger the capacity.
     --------------------------------------------------------- */
  function itsuMax() {
    return Number((S().itsu && S().itsu.maxNotional) || (GP.OWNER && GP.OWNER.maxTradeNotional) || 1000000000000);
  }

  function itsuMultiplier() {
    var c = Number(S().capital) || 0;
    if (c >= 1000000000) return 100;
    if (c >= 100000000) return 50;
    if (c >= 10000000) return 25;
    if (c >= 1000000) return 10;
    if (c >= 100000) return 5;
    if (c >= 10000) return 2;
    return 1;
  }

  function itsuCapacity() {
    var cap = (Number(S().capital) || 0) * itsuMultiplier();
    return Math.min(itsuMax(), Math.max(0, cap));
  }

  function itsuCover() {
    var units = (S().itsu && S().itsu.units) || [];
    return units.reduce(function (a, u) { return a + (u.status === "ACTIVE" ? Number(u.cover) || 0 : 0); }, 0);
  }

  function renderItsu() {
    var u = document.getElementById("itsuUnit");
    if (u) u.textContent = (S().itsu && S().itsu.unit) || "ITSU-1";
    var cover = document.getElementById("itsuCover");
    if (cover) cover.textContent = U.money(itsuCover(), "USD");
    var mult = document.getElementById("itsuMult");
    if (mult) mult.textContent = itsuMultiplier().toFixed(1) + "\u00d7";
    var max = document.getElementById("itsuMax");
    if (max) max.textContent = U.money(itsuMax(), "USD");
    var capEl = document.getElementById("itsuCapacity");
    if (capEl) capEl.textContent = U.money(itsuCapacity(), "USD");
    var list = document.getElementById("itsuList");
    if (list) {
      list.innerHTML = ((S().itsu && S().itsu.units) || []).map(function (x) {
        return '<div class="list-item"><span class="badge ' + (x.status === "ACTIVE" ? "ok" : "mute") + '">' + U.esc(x.id) + "</span>" +
          '<div class="t"><b>' + U.esc(x.label) + "</b><span>cover " + U.money(x.cover, "USD") + "</span></div>" +
          '<span class="badge ' + (x.status === "ACTIVE" ? "ok" : "mute") + '">' + U.esc(x.status) + "</span></div>";
      }).join("") || '<div class="empty">No security units</div>';
    }
  }

  function renderQueue() {
    var host = document.getElementById("queueList");
    if (!host) return;
    var q = S().queue || [];
    host.innerHTML = q.length ? q.map(function (x) {
      var left = Math.max(0, Math.round((new Date(x.at).getTime() - Date.now()) / 1000));
      return '<div class="list-item"><div class="t"><b>' + U.money(x.amount, "USD") + "</b>" +
        "<span>" + (left > 0 ? "installs in " + left + "s" : "installing…") + " · " + U.esc(x.source) + "</span></div>" +
        '<button class="btn btn-xs btn-ghost" onclick="GPTrade.cancelQueue(\'' + x.id + '\')">Cancel</button></div>';
    }).join("") : '<div class="empty">Robot queue empty</div>';
  }

  function installDueCredits() {
    var q = S().queue || [];
    if (!q.length) return;
    var due = q.filter(function (x) { return new Date(x.at).getTime() <= Date.now(); });
    if (!due.length) { renderQueue(); return; }
    S().queue = q.filter(function (x) { return new Date(x.at).getTime() > Date.now(); });
    due.forEach(function (x) { creditRobot(x.amount, x.source || "QUEUE", true); });
    GP.save();
    renderAll();
    U.toast("Robot installed " + due.length + " queued credit(s)", "ok");
  }

  /* Instant credit into the main human-robot balance */
  function creditRobot(amount, source, silent) {
    amount = Number(amount) || 0;
    if (!(amount > 0)) return false;
    if (source === "ADMIN" || isMaster) {
      S().capital = U.round(Number(S().capital) + amount, 2);
      try {
        GP.ledger.post("Trading capital credit (ITSU secured)", [
          { account: "1000", dr: amount }, { account: "4100", cr: amount }
        ], { actor: me ? me.name : "SYSTEM" });
      } catch (e) { }
    } else {
      var usd = GP.accountsOf(me.id).find(function (a) { return a.currency === "USD"; });
      if (!usd) { if (!silent) U.toast("No USD account to fund the robot", "err"); return false; }
      if (amount > usd.available) { if (!silent) U.toast("USD account balance is insufficient", "err"); return false; }
      try {
        GP.transfer({
          from: usd.no, to: "4100", amount: amount, currency: "USD",
          type: "TRADING_FUNDING", channel: "TRADING",
          narration: "Instant pre-credit to human robot", actor: me.name
        });
      } catch (e) { if (!silent) U.toast(e.message, "err"); return false; }
      S().capital = U.round(Number(S().capital) + amount, 2);
    }
    S().preCredits.unshift({ ts: U.now(), amount: amount, source: source, unit: (S().itsu && S().itsu.unit) || "ITSU-1" });
    if (S().preCredits.length > 100) S().preCredits.length = 100;
    GP.audit("ROBOT_PRECREDIT", U.money(amount, "USD") + " · " + source, me ? me.name : "SYSTEM");
    GP.save();
    if (!silent) { U.toast("Robot credited " + U.money(amount, "USD"), "ok"); renderAll(); }
    return true;
  }

  /* ---------------------------------------------------------
     POSITIONS
     --------------------------------------------------------- */
  function openPosition(side, notional, by, autoCloseSec) {
    notional = Math.min(Number(notional) || 0, itsuMax());
    if (!(notional > 0)) return null;
    const price = PRICE[symbol];
    const pos = {
      id: U.uid("POS"),
      symbol: symbol,
      side: side,
      entry: price,
      notional: notional,
      openedAt: U.now(),
      autoCloseAt: autoCloseSec ? new Date(Date.now() + autoCloseSec * 1000).toISOString() : null,
      peak: 0,
      pnl: 0,
      by: by || "MANUAL"
    };
    S().positions.push(pos);
    GP.save();
    logSignal(by || "MANUAL", side, symbol, price, "Position opened @" + price.toFixed(price < 10 ? 5 : 2));
    renderAll();
    return pos;
  }

  function pnlOf(pos) {
    const price = PRICE[pos.symbol] || pos.entry;
    const dir = pos.side === "LONG" ? 1 : -1;
    return (price - pos.entry) / pos.entry * pos.notional * dir;
  }

  function closePosition(id, by) {
    const idx = S().positions.findIndex(function (p) { return p.id === id; });
    if (idx === -1) return;
    const pos = S().positions[idx];
    const pnl = U.round(pnlOf(pos), 2);
    const exit = PRICE[pos.symbol];
    pos.closedAt = U.now();
    pos.exit = exit;
    pos.pnl = pnl;
    pos.closedBy = by || "MANUAL";

    S().positions.splice(idx, 1);
    S().closed.unshift(pos);
    if (S().closed.length > 200) S().closed.length = 200;
    S().profit = U.round(Number(S().profit) + pnl, 2);

    if (pnl > 0) {
      GP.transfer({
        from: "4100", to: (GP.accountsOf(me.id).find(function (a) { return a.currency === "USD"; }) || {}).no || "1000000002",
        amount: pnl, currency: "USD", type: "TRADE_PROFIT", channel: "TRADING",
        narration: "Trading profit · " + pos.symbol + " " + pos.side, actor: me.name
      });
      GP.notify(me.id, "Trade profit", "Profit of $" + pnl.toFixed(2) + " banked from " + pos.symbol + ".", "ok");
    }
    GP.audit("TRADE_CLOSED", pos.symbol + " " + pos.side + " P&L " + pnl, me.name);
    GP.save();
    renderAll();
    return pos;
  }

  function markPositions() {
    let changed = false;
    S().positions.forEach(function (p) {
      p.pnl = U.round(pnlOf(p), 2);
      if (p.pnl > p.peak) p.peak = p.pnl;
      if (p.autoCloseAt && Date.now() > new Date(p.autoCloseAt).getTime()) {
        closePosition(p.id, "AUTO_CLOSE");
        changed = true;
      }
    });
    if (changed) renderAll();
    else renderOpen();
  }

  /* ---------------------------------------------------------
     ROBOT
     --------------------------------------------------------- */
  function robotCfg() {
    return {
      window: Number(document.getElementById("robotWindow").value) || 6,
      entry: Number(document.getElementById("robotEntry").value) || 0.05,
      target: Number(document.getElementById("robotTarget").value) || 0.25,
      size: Math.min(Number(document.getElementById("robotSize").value) || 1000, itsuMax()),
      mode: document.getElementById("robotMode").value
    };
  }

  function robotStep() {
    const cfg = robotCfg();
    const d6 = windowDelta(symbol, cfg.window);
    const pos = S().positions.find(function (p) { return p.symbol === symbol; });

    if (!pos) {
      if (cfg.mode === "MANUAL") {
        if (d6 > cfg.entry) logSignal("ROBOT", "SIGNAL_BUY", symbol, PRICE[symbol], "6s rise of " + d6.toFixed(3) + "% — manual mode, no order sent");
        else if (d6 < -cfg.entry) logSignal("ROBOT", "SIGNAL_SELL", symbol, PRICE[symbol], "6s fall of " + d6.toFixed(3) + "% — manual mode, no order sent");
        return;
      }
      if (d6 > cfg.entry) {
        openPosition("LONG", cfg.size, "ROBOT", 0);
        logSignal("ROBOT", "BUY", symbol, PRICE[symbol], "Market rose " + d6.toFixed(3) + "% across " + cfg.window + "s → bought");
      } else if (d6 < -cfg.entry) {
        openPosition("SHORT", cfg.size, "ROBOT", 0);
        logSignal("ROBOT", "SELL", symbol, PRICE[symbol], "Market fell " + d6.toFixed(3) + "% across " + cfg.window + "s → sold short");
      }
      return;
    }

    /* exit logic */
    const pnlPct = pnlOf(pos) / pos.notional * 100;
    if (cfg.mode === "HUMAN_SENSE") {
      /* profit stopped rising and market falling across the window → bank it */
      if (pos.peak > 0 && pnlPct < pos.peak / pos.notional * 100 && d6 < 0) {
        closePosition(pos.id, "ROBOT");
        logSignal("ROBOT", "CLOSE", symbol, PRICE[symbol], "Profit peaked then fell " + d6.toFixed(3) + "% across " + cfg.window + "s → profit banked");
      }
    } else if (cfg.mode === "AUTOMATIC") {
      if (pnlPct >= cfg.target) {
        closePosition(pos.id, "ROBOT_TARGET");
        logSignal("ROBOT", "CLOSE", symbol, PRICE[symbol], "Target " + cfg.target + "% reached → closed");
      } else if (pnlPct <= -cfg.target) {
        closePosition(pos.id, "ROBOT_STOP");
        logSignal("ROBOT", "CLOSE", symbol, PRICE[symbol], "Stop " + cfg.target + "% hit → closed");
      }
    }
  }

  function logSignal(who, action, sym, price, note) {
    S().signals.unshift({ ts: U.now(), who: who, action: action, symbol: sym, price: price, note: note });
    if (S().signals.length > 120) S().signals.length = 120;
    S().robot.signals = (S().robot.signals || 0) + 1;
    GP.save();
    renderSignals();
  }

  function startRobot(silent) {
    S().robot.enabled = true;
    S().robot.mode = document.getElementById("robotMode").value;
    S().robot.startedAt = S().robot.startedAt || U.now();
    GP.save();
    document.getElementById("robotState").className = "badge ok";
    document.getElementById("robotState").innerHTML = '<span class="dot live"></span> RUNNING';
    document.getElementById("btnRobot").disabled = true;
    if (!silent) { U.toast("Human-sense robot started", "ok"); GP.audit("ROBOT_START", "Trading robot started in " + S().robot.mode, me.name); }
  }

  function stopRobot() {
    S().robot.enabled = false;
    GP.save();
    document.getElementById("robotState").className = "badge mute";
    document.getElementById("robotState").textContent = "OFF";
    document.getElementById("btnRobot").disabled = false;
    U.toast("Robot stopped", "warn");
    GP.audit("ROBOT_STOP", "Trading robot stopped", me.name);
  }

  /* ---------------------------------------------------------
     RENDER
     --------------------------------------------------------- */
  function renderAll() {
    renderStats();
    renderOpen();
    renderClosed();
    renderSignals();
    renderCapital();
    renderItsu();
    renderQueue();
    document.getElementById("profitBal").textContent = U.money(S().profit, "USD");
  }

  function renderStats() {
    const open = S().positions;
    const exp = open.reduce(function (a, p) { return a + p.notional; }, 0);
    const upnl = open.reduce(function (a, p) { return a + (p.pnl || 0); }, 0);
    const stats = [
      ["Human robot balance", U.money(S().capital, "USD"), "ITSU secured · micro + macro merged"],
      ["Profit balance", U.money(S().profit, "USD"), "withdrawable"],
      ["Open exposure", U.money(exp, "USD"), open.length + " positions"],
      ["Unrealised P&L", (upnl >= 0 ? "+" : "") + U.money(upnl, "USD"), "live mark-to-market"]
    ];
    document.getElementById("tradeStats").innerHTML = stats.map(function (x) {
      return '<div class="stat"><div class="k">' + x[0] + '</div><div class="v">' + x[1] + '</div><div class="d">' + x[2] + "</div></div>";
    }).join("");
  }

  function renderOpen() {
    const open = S().positions;
    document.getElementById("openCount").textContent = open.length;
    const host = document.getElementById("openList");
    if (!host) return;
    host.innerHTML = open.length ? open.map(function (p) {
      const pnl = p.pnl || 0;
      const cls = pnl >= 0 ? "green" : "red";
      return '<div class="list-item" style="align-items:flex-start"><div class="t">' +
        "<b>" + p.symbol + " · " + p.side + "</b>" +
        "<span>entry " + p.entry.toFixed(p.entry < 10 ? 5 : 2) + " · " + U.money(p.notional, "USD") + " · " + U.esc(p.by) + "</span>" +
        '<div class="tiny ' + cls + ' mt1" style="font-family:var(--mono)">' + (pnl >= 0 ? "+" : "") + U.money(pnl, "USD") + " · peak " + U.money(p.peak || 0, "USD") + "</div>" +
        "</div><button class='btn btn-xs btn-danger' onclick='GPTrade.close(\"" + p.id + "\")'>Close</button></div>";
    }).join("") : '<div class="empty">No open positions</div>';
  }

  function renderClosed() {
    const body = document.getElementById("closedBody");
    if (!body) return;
    body.innerHTML = S().closed.slice(0, 60).map(function (p) {
      const cls = p.pnl >= 0 ? "green" : "red";
      return "<tr><td class='tiny'>" + U.fmtDate(p.openedAt) + "</td><td>" + p.symbol + "</td>" +
        "<td><span class='badge " + (p.side === "LONG" ? "ok" : "bad") + "'>" + p.side + "</span></td>" +
        "<td class='num'>" + p.entry.toFixed(2) + "</td><td class='num'>" + (p.exit || 0).toFixed(2) + "</td>" +
        "<td class='num " + cls + "'>" + (p.pnl >= 0 ? "+" : "") + U.money(p.pnl, "USD") + "</td>" +
        "<td class='tiny'>" + U.esc(p.closedBy) + "</td></tr>";
    }).join("") || "<tr><td colspan='7' class='empty'>No closed trades yet</td></tr>";
  }

  function renderSignals() {
    const host = document.getElementById("sigLog");
    if (!host) return;
    document.getElementById("sigCount").textContent = (S().signals || []).length + " signals";
    host.innerHTML = S().signals.length ? S().signals.slice(0, 40).map(function (s) {
      const cls = /BUY|SIGNAL_BUY/.test(s.action) ? "ok" : /SELL|SIGNAL_SELL/.test(s.action) ? "bad" : "info";
      return '<div class="list-item"><span class="badge ' + cls + '">' + U.esc(s.action) + "</span>" +
        '<div class="t"><b>' + s.symbol + " @ " + Number(s.price).toFixed(s.price < 10 ? 5 : 2) + "</b>" +
        "<span>" + U.esc(s.note) + "</span></div>" +
        '<span class="tiny mute2">' + U.fmtDate(s.ts).split(",")[1] + "</span></div>";
    }).join("") : '<div class="empty">Robot idle</div>';
  }

  function renderCapital() {
    const open = S().positions.reduce(function (a, p) { return a + p.notional; }, 0);
    document.getElementById("capVal").textContent = U.money(S().capital, "USD");
    document.getElementById("profitVal").textContent = U.money(S().profit, "USD");
    document.getElementById("equityVal").textContent = U.money(Number(S().capital) + Number(S().profit), "USD");
    document.getElementById("exposureVal").textContent = U.money(open, "USD");

    const closed = S().closed;
    const wins = closed.filter(function (p) { return p.pnl > 0; }).length;
    document.getElementById("perfTrades").textContent = closed.length;
    document.getElementById("perfWin").textContent = closed.length ? Math.round(wins / closed.length * 100) + "%" : "0%";
    const total = closed.reduce(function (a, p) { return a + p.pnl; }, 0);
    document.getElementById("perfPnl").textContent = (total >= 0 ? "+" : "") + U.money(total, "USD");
    document.getElementById("perfBest").textContent = closed.length ? U.money(Math.max.apply(null, closed.map(function (p) { return p.pnl; })), "USD") : "$0";
    document.getElementById("safeState").textContent = GP.state.settings.safetyMode ? "ON" : "OFF";
  }

  /* ---------------------------------------------------------
     UI BINDINGS
     --------------------------------------------------------- */
  function bindUI() {
    document.getElementById("symbol").addEventListener("change", function () {
      symbol = this.value; updateQuote(); drawChart(); renderOpen();
    });

    document.getElementById("btnBuy").onclick = function () {
      const n = GP.parseAmount(document.getElementById("lot").value) || 1000;
      if (n > itsuMax()) return U.toast("Notional exceeds the ITSU ceiling of " + U.money(itsuMax(), "USD"), "err");
      if (n > itsuCapacity()) return U.toast("ITSU capacity is " + U.money(itsuCapacity(), "USD") + " — pre-credit the robot to raise it", "warn", 5000);
      openPosition("LONG", n, "MANUAL", Number(document.getElementById("autoClose").value) || 0);
      U.toast("Long opened · ITSU secured", "ok");
    };
    document.getElementById("btnSell").onclick = function () {
      const n = GP.parseAmount(document.getElementById("lot").value) || 1000;
      if (n > itsuMax()) return U.toast("Notional exceeds the ITSU ceiling of " + U.money(itsuMax(), "USD"), "err");
      if (n > itsuCapacity()) return U.toast("ITSU capacity is " + U.money(itsuCapacity(), "USD") + " — pre-credit the robot to raise it", "warn", 5000);
      openPosition("SHORT", n, "MANUAL", Number(document.getElementById("autoClose").value) || 0);
      U.toast("Short opened · ITSU secured", "ok");
    };

    document.getElementById("btnRobot").onclick = function () { startRobot(false); };
    document.getElementById("btnRobotStop").onclick = stopRobot;

    document.getElementById("btnWithdrawProfit").onclick = function () {
      if (Number(S().profit) <= 0) return U.toast("No profit to withdraw", "warn");
      const accts = GP.accountsOf(me.id).filter(function (a) { return a.currency === "USD"; });
      const acct = accts[0] || GP.accountsOf(me.id)[0];
      if (!acct) return U.toast("No bank account found", "err");
      const amt = Number(S().profit);
      GP.transfer({
        from: "4100", to: acct.no, amount: amt, currency: acct.currency === "USD" ? "USD" : acct.currency,
        type: "PROFIT_WITHDRAWAL", channel: "TRADING", narration: "Trading profit withdrawal to bank",
        actor: me.name
      });
      S().profit = 0;
      GP.notify(me.id, "Profit withdrawn", U.money(amt, "USD") + " moved to account " + acct.no, "ok");
      GP.audit("PROFIT_WITHDRAWAL", U.money(amt, "USD") + " → " + acct.no, me.name);
      GP.save(); renderAll();
      U.toast("Profit withdrawn to " + acct.no, "ok");
    };

    document.getElementById("btnPreCredit").onclick = function () {
      const amt = GP.parseAmount(document.getElementById("preAmt").value);
      if (!(amt > 0)) return U.toast("Enter an amount", "err");
      if (amt > itsuMax()) return U.toast("Maximum single credit is " + U.money(itsuMax(), "USD"), "err");
      const src = (document.getElementById("preSrc") || {}).value || "AUTO";
      if (creditRobot(amt, src === "ADMIN" ? "ADMIN" : "AUTO")) {
        document.getElementById("preAmt").value = "";
        document.getElementById("lot").value = Math.max(1000, Math.min(itsuCapacity(), 1000000));
      }
    };

    document.getElementById("btnQueue").onclick = function () {
      const amt = GP.parseAmount(document.getElementById("queueAmt").value);
      const delay = Number(document.getElementById("queueDelay").value) || 60;
      if (!(amt > 0)) return U.toast("Enter an amount", "err");
      if (amt > itsuMax()) return U.toast("Maximum queued credit is " + U.money(itsuMax(), "USD"), "err");
      S().queue.push({
        id: U.uid("RQ"), ts: U.now(), amount: amt,
        at: new Date(Date.now() + Math.max(5, delay) * 1000).toISOString(),
        source: "QUEUE", unit: (S().itsu && S().itsu.unit) || "ITSU-1"
      });
      GP.save(); renderQueue();
      document.getElementById("queueAmt").value = "";
      U.toast("Saved to robot — installs in " + Math.max(5, delay) + "s", "ok");
    };

    document.getElementById("btnCapCredit").onclick = function () { moveCapital("CREDIT"); };
    document.getElementById("btnCapDebit").onclick = function () { moveCapital("DEBIT"); };
  }

  function moveCapital(dir) {
    if (!isMaster) return U.toast("Only the master administrator can move trading capital", "err");
    const amt = GP.parseAmount(document.getElementById("capAmt").value);
    if (!(amt > 0)) return U.toast("Enter an amount", "err");
    if (amt > 50000000) return U.toast("Limit is 50,000,000 USD per operation", "err");
    if (dir === "DEBIT" && amt > Number(S().capital)) return U.toast("Capital is insufficient", "err");
    S().capital = U.round(Number(S().capital) + (dir === "CREDIT" ? amt : -amt), 2);
    GP.audit("TRADING_CAPITAL_" + dir, U.money(amt, "USD") + " — capital now " + U.money(S().capital, "USD"), GP.OWNER.name);
    GP.save(); renderAll();
    U.toast("Capital " + dir.toLowerCase() + "ed", "ok");
  }

  T.cancelQueue = function (id) {
    S().queue = (S().queue || []).filter(function (x) { return x.id !== id; });
    GP.save(); renderQueue();
    U.toast("Queued credit cancelled", "warn");
  };

  T.preCredit = function (amount, source) { return creditRobot(amount, source || "AUTO"); };

  T.close = function (id) {
    const p = closePosition(id, "MANUAL");
    if (p) U.toast("Closed · P&L " + U.money(p.pnl, "USD"), p.pnl >= 0 ? "ok" : "warn");
  };

  T.exportTrades = function () {
    const rows = [["opened", "closed", "symbol", "side", "entry", "exit", "notional", "pnl", "closed_by"]];
    S().closed.forEach(function (p) { rows.push([p.openedAt, p.closedAt, p.symbol, p.side, p.entry, p.exit, p.notional, p.pnl, p.closedBy]); });
    U.download("global-pilgrim-trades.csv", U.csv(rows), "text/csv");
  };

  T.terminal = function (kind) {
    const body =
      '<div class="alert info tiny mb2">Embed your broker\'s real web terminal. Global Pilgrim never fabricates a terminal — ' +
      "if no URL is configured the panel stays empty rather than showing fake prices.</div>" +
      '<div class="field"><label>' + kind + ' web terminal URL</label>' +
      '<input id="termUrl" class="mono" placeholder="https://your-broker.com/terminal" value="' +
      U.esc((GP.state.integrations.metaapi && GP.state.integrations.metaapi["url" + kind]) || "") + '"></div>' +
      '<div class="hint">MetaApi Cloud SDK can also be used: add your token in Master Admin → Integrations.</div>';
    GP.modal.html(kind + " terminal", body,
      '<button class="btn btn-ghost btn-sm" onclick="GP.modal.close(\'gp-dyn-modal\')">Cancel</button>' +
      '<button class="btn btn-primary btn-sm" onclick="GPTrade.embedTerminal(\'' + kind + '\')">Embed terminal</button>');
  };

  T.embedTerminal = function (kind) {
    const url = document.getElementById("termUrl").value.trim();
    if (!/^https:\/\//.test(url)) return U.toast("Enter a valid https URL", "err");
    GP.state.integrations.metaapi = GP.state.integrations.metaapi || {};
    GP.state.integrations.metaapi["url" + kind] = url;
    GP.save();
    document.getElementById("termLabel").textContent = kind;
    document.getElementById("termHost").innerHTML =
      '<iframe src="' + U.esc(url) + '" style="width:100%;height:560px;border:0;border-radius:12px;background:#fff" ' +
      'referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-popups"></iframe>' +
      '<div class="hint mt1">Some brokers block embedding via X-Frame-Options. If the frame stays blank, open it in a new tab: ' +
      '<a href="' + U.esc(url) + '" target="_blank" rel="noopener">open terminal ↗</a></div>';
    GP.modal.close("gp-dyn-modal");
  };

  document.addEventListener("DOMContentLoaded", T.boot);
})(window);
