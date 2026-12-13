/* ============================================================
   SECTION C — GLOBAL PILGRIM MINING  (gp-mining.js)
   Manual / automatic / robot mining on the Pilgrim Engine.
   Every solved block mints a wallet address, files it into a
   folder and credits the master administrator $100 profit.
   Runs 24/7 and catches up on time elapsed while away.
   ============================================================ */
(function (global) {
  "use strict";
  const GP = global.GP;
  const U = GP.util;
  const M = (global.GPMine = {});

  const REWARD = 100;            /* USD credited per wallet */
  const MAX_CATCHUP = 60;        /* blocks credited on resume */

  let me = null, isMaster = false;
  let timer = null, uptimeTimer = null;
  let hashes = 0, blocks = 0, sessionStart = null;
  let viewFolder = null;

  function S() { return GP.state.mining; }
  function usdAccount() {
    const owner = GP.accountsOf("CUS-0001").find(function (a) { return a.currency === "USD"; });
    return owner || null;
  }
  function ownerName() { return GP.OWNER.name; }

  /* ---------------------------------------------------------- */
  M.boot = async function () {
    await GP.init();
    const s = GP.getSession();
    if (!s) { location.replace("index.html?next=mining.html"); return; }
    isMaster = s.role === "master";
    me = isMaster ? GP.customer("CUS-0001") : GP.customer(s.customerId);

    GP.shell.mount("mining.html", "Global Pilgrim Mining", "Section C · Pilgrim Engine");
    GP.tabs("#mineTabs");

    ensureFolders();
    bindUI();
    renderAll();
    resumeIfRunning();
    catchUp();

    uptimeTimer = setInterval(renderUptime, 1000);
    GP.on("tx", renderAll);
  };

  /* ---------------------------------------------------------- */
  function ensureFolders() {
    const st = GP.state;
    st.folders = st.folders || [];
    if (!st.folders.length) {
      st.folders.push({ id: "FLD-0001", name: "Owner Master Wallets", ownerId: "CUS-0001", createdAt: U.now(), count: 0 });
    }
    S().wallets = S().wallets || [];
    S().sessions = S().sessions || [];
    S().robot = S().robot || { enabled: false, mode: "AUTOMATIC", startedAt: null, hashes: 0, interval: 8, perTick: 120 };
    st.wallets = st.wallets || [];
    GP.save(true);
  }

  function folderName(id) {
    const f = (GP.state.folders || []).find(function (x) { return x.id === id; });
    return f ? f.name : "Unfiled";
  }

  function recountFolders() {
    (GP.state.folders || []).forEach(function (f) {
      f.count = S().wallets.filter(function (w) { return w.folderId === f.id; }).length;
    });
  }

  /* ---------------------------------------------------------- */
  /* Wallet minting + $100 admin credit                          */
  /* ---------------------------------------------------------- */
  function mintWallet(chain, folderId, by) {
    chain = chain || "PGC";
    folderId = folderId || (GP.state.folders[0] || {}).id || "FLD-0001";

    const serial = "9" + String(Date.now()).slice(-9) + String(Math.floor(Math.random() * 90) + 10);
    const addr = GP.deriveAddresses(serial, chain);
    const wallet = {
      id: "GPW-" + U.uid().slice(0, 10),
      address: addr.receive,
      send: addr.send,
      receive: addr.receive,
      chain: chain,
      network: addr.network,
      status: addr.status,
      folderId: folderId,
      customerId: "CUS-0001",
      createdAt: U.now(),
      credited: REWARD,
      block: "PGC-" + (S().wallets.length + 1).toString().padStart(6, "0")
    };

    S().wallets.unshift(wallet);
    GP.state.wallets.unshift(wallet);
    recountFolders();

    /* Double-entry: mint the asset, recognise mining income */
    GP.ledger.post("Mining reward minted · " + wallet.id + " · " + chain, [
      { account: "1010", dr: REWARD, cr: 0 },
      { account: "4200", dr: 0, cr: REWARD }
    ], { walletId: wallet.id, chain: chain });

    /* Settle the income into the owner's USD account */
    const usd = usdAccount();
    if (usd) {
      GP.transfer({
        from: "4200", to: usd.no, amount: REWARD, currency: "USD",
        type: "MINING_REWARD", channel: "MINING",
        narration: "Mining reward · " + chain + " wallet " + wallet.id,
        actor: by || ownerName()
      });
    }

    S().totalCredited = U.round(Number(S().totalCredited || 0) + REWARD, 2);
    blocks++;

    GP.audit("MINING_REWARD", wallet.id + " · " + chain + " · $100 → " + ownerName(), by || "MINING");
    GP.notify("CUS-0001", "Mining reward credited", U.money(REWARD, "USD") + " credited from " + chain + " wallet " + wallet.id, "credit");

    return wallet;
  }

  /* ---------------------------------------------------------- */
  function addHashes(n) {
    hashes += n;
    S().robot.hashes = (S().robot.hashes || 0) + n;
    const el = document.getElementById("hashCount");
    if (el) el.textContent = U.num(hashes, 0);
  }

  /* ---------------------------------------------------------- */
  function solveBlock(by) {
    addHashes(60 + Math.floor(Math.random() * 240));
    const chain = (document.getElementById("genChain") || {}).value || "PGC";
    const folder = (document.getElementById("genFolder") || {}).value || (GP.state.folders[0] || {}).id;
    const w = mintWallet(chain, folder, by);
    pushFeed(w);
    renderAll();
    U.toast("Block solved · " + w.id + " · $100 credited", "ok");
    return w;
  }

  function pushFeed(w) {
    const host = document.getElementById("mineFeed");
    if (!host) return;
    if (host.querySelector(".empty")) host.innerHTML = "";
    const div = document.createElement("div");
    div.className = "feed-item";
    div.innerHTML = '<div class="fi-ico">⛏</div><div><b>' + U.esc(w.chain) + " · " + U.esc(w.block) + "</b>" +
      '<span class="mono">' + U.esc(w.address) + "</span>" +
      '<span>Filed in ' + U.esc(folderName(w.folderId)) + " · " + U.fmtDate(w.createdAt) + "</span></div>" +
      '<div style="margin-left:auto;text-align:right"><b class="gold">+$100.00</b><div class="tiny muted">' + U.esc(w.id) + "</div></div>";
    host.insertBefore(div, host.firstChild);
    while (host.children.length > 40) host.removeChild(host.lastChild);
    const c = document.getElementById("feedCount");
    if (c) c.textContent = S().wallets.length;
  }

  /* ---------------------------------------------------------- */
  /* Render                                                      */
  /* ---------------------------------------------------------- */
  function renderAll() {
    renderStats();
    renderWallets();
    renderFolders();
    renderRewards();
    renderRobot();
    renderGenPreview();
  }

  function renderStats() {
    const el = document.getElementById("mineStats");
    if (!el) return;
    const st = S();
    const rate = st.robot.enabled ? (st.robot.perTick || 120) : 0;
    el.innerHTML = [
      stat("WALLETS MINTED", U.num(st.wallets.length, 0), "addresses generated"),
      stat("TOTAL CREDITED", U.money(st.totalCredited || 0, "USD"), "to " + ownerName()),
      stat("HASH RATE", U.num(rate, 0) + " H/s", st.robot.enabled ? "robot active" : "idle"),
      stat("FOLDERS", U.num((GP.state.folders || []).length, 0), "wallet vaults")
    ].join("");
    const hc = document.getElementById("hashCount");
    if (hc) hc.textContent = U.num(hashes || st.robot.hashes || 0, 0);
    const ml = document.getElementById("modeLabel");
    if (ml) ml.textContent = st.robot.enabled ? st.robot.mode : "MANUAL";
    const hr = document.getElementById("hashRate");
    if (hr) hr.textContent = U.num(rate, 0) + " H/s";
    const lb = document.getElementById("lastBlock");
    if (lb) lb.textContent = st.wallets[0] ? st.wallets[0].block + " · " + st.wallets[0].chain : "—";
    const fc = document.getElementById("feedCount");
    if (fc) fc.textContent = st.wallets.length;
  }

  function stat(label, value, sub) {
    return '<div class="stat"><div class="stat-l">' + label + '</div><div class="stat-v">' + value +
      '</div><div class="stat-s">' + sub + "</div></div>";
  }

  function renderWallets() {
    const body = document.getElementById("walletBody");
    if (!body) return;
    const q = (document.getElementById("wSearch") || {}).value || "";
    let list = S().wallets.slice();
    if (!isMaster) list = list.filter(function (w) { return w.customerId === me.id; });
    if (q) {
      const t = q.toLowerCase();
      list = list.filter(function (w) {
        return (w.address + w.id + folderName(w.folderId) + w.chain).toLowerCase().indexOf(t) !== -1;
      });
    }
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="7"><div class="empty">No wallets yet. Mine a block or generate an address.</div></td></tr>';
      return;
    }
    body.innerHTML = list.map(function (w) {
      return "<tr>" +
        '<td class="mono tiny">' + U.esc(w.id) + "</td>" +
        '<td class="mono tiny">' + U.esc(w.address) + "</td>" +
        '<td><span class="badge gold">' + U.esc(w.chain) + "</span></td>" +
        "<td>" + U.esc(folderName(w.folderId)) + "</td>" +
        '<td class="tiny">' + U.fmtDate(w.createdAt) + "</td>" +
        '<td class="mono">' + U.money(w.credited || REWARD, "USD") + "</td>" +
        '<td><button class="btn btn-xs btn-ghost" onclick="GPMine.viewWallet(\'' + w.id + '\')">View</button></td>' +
        "</tr>";
    }).join("");
  }

  function renderFolders() {
    const host = document.getElementById("folderList");
    const cnt = document.getElementById("folderCount");
    if (cnt) cnt.textContent = (GP.state.folders || []).length;
    if (!host) return;
    const folders = GP.state.folders || [];
    if (!folders.length) { host.innerHTML = '<div class="empty">No folders yet.</div>'; return; }
    host.innerHTML = folders.map(function (f) {
      const c = S().wallets.filter(function (w) { return w.folderId === f.id; }).length;
      return '<div class="folder-item" onclick="GPMine.openFolder(\'' + f.id + '\')">' +
        '<div><div class="fi-name">📁 ' + U.esc(f.name) + '</div><div class="fi-sub">' +
        U.esc((GP.customer(f.ownerId) || {}).name || "Owner") + " · " + U.fmtDate(f.createdAt, false) + "</div></div>" +
        '<div style="text-align:right"><b>' + c + '</b><div class="tiny muted">wallets</div></div></div>';
    }).join("");
  }

  function renderRewards() {
    const body = document.getElementById("rewardBody");
    if (!body) return;
    const list = S().wallets.slice(0, 60);
    if (!list.length) { body.innerHTML = '<tr><td colspan="6"><div class="empty">No rewards booked yet.</div></td></tr>'; return; }
    body.innerHTML = list.map(function (w) {
      return "<tr>" +
        '<td class="tiny">' + U.fmtDate(w.createdAt) + "</td>" +
        '<td class="mono tiny">' + U.esc(w.block) + "</td>" +
        '<td class="mono tiny">' + U.esc(w.id) + "</td>" +
        '<td><span class="badge gold">' + U.esc(w.chain) + "</span></td>" +
        '<td class="mono">' + U.money(w.credited || REWARD, "USD") + "</td>" +
        '<td><span class="badge ok">CREDITED</span></td></tr>';
    }).join("");
  }

  function renderRobot() {
    const r = S().robot;
    const badge = document.getElementById("robotBadge");
    if (badge) {
      badge.className = "badge " + (r.enabled ? "ok" : "mute");
      badge.innerHTML = r.enabled ? '<span class="dot live"></span> RUNNING' : "IDLE";
    }
    setText("rStatus", r.enabled ? "Running · " + r.mode : "Idle");
    setText("rStarted", r.startedAt ? U.fmtDate(r.startedAt) : "—");
    setText("rBlocks", U.num(blocks, 0));
    setText("rWallets", U.num(S().wallets.length, 0));
    setText("rProfit", U.money(S().totalCredited || 0, "USD"));
    const bar = document.getElementById("rBar");
    if (bar) bar.style.width = Math.min(100, (S().wallets.length % 10) * 10) + "%";
  }

  function renderGenPreview() {
    const chain = (document.getElementById("genChain") || {}).value || "PGC";
    const addr = GP.deriveAddresses("PREVIEW" + chain, chain);
    setText("genWalletId", "GPW-PREVIEW-" + chain);
    setText("genRecv", addr.receive);
    setText("genSend", addr.send);
    setText("genStatus", addr.status + " · " + addr.network);
  }

  function renderUptime() {
    const el = document.getElementById("uptime");
    if (!el) return;
    if (!sessionStart) { el.textContent = "—"; return; }
    const s = Math.floor((Date.now() - sessionStart) / 1000);
    el.textContent = Math.floor(s / 3600) + "h " + Math.floor((s % 3600) / 60) + "m " + (s % 60) + "s";
  }

  function setText(id, v) { const e = document.getElementById(id); if (e) e.textContent = v; }

  /* ---------------------------------------------------------- */
  /* Robot lifecycle                                             */
  /* ---------------------------------------------------------- */
  function startRobot(mode) {
    const r = S().robot;
    r.enabled = true;
    r.mode = mode || (document.getElementById("robotMode") || {}).value || "AUTOMATIC";
    r.interval = Math.max(2, Number((document.getElementById("robotInterval") || {}).value) || 8);
    r.perTick = Math.max(1, Number((document.getElementById("robotHashes") || {}).value) || 120);
    r.startedAt = r.startedAt || U.now();
    r.folderId = (document.getElementById("robotFolder") || {}).value || (GP.state.folders[0] || {}).id;
    if (!sessionStart) sessionStart = Date.now();
    GP.save(true);
    clearInterval(timer);
    timer = setInterval(robotTick, r.interval * 1000);
    renderAll();
    GP.audit("MINING_ROBOT_START", r.mode + " · every " + r.interval + "s", ownerName());
    U.toast("Robot miner started · " + r.mode, "ok");
  }

  function robotTick() {
    const r = S().robot;
    if (!r.enabled) return;
    addHashes(r.perTick || 120);
    if (r.mode === "MANUAL") { renderStats(); return; }
    solveBlock("ROBOT");
  }

  function stopRobot() {
    const r = S().robot;
    r.enabled = false;
    clearInterval(timer);
    timer = null;
    GP.save(true);
    renderAll();
    GP.audit("MINING_ROBOT_STOP", "stopped by operator", ownerName());
    U.toast("Mining stopped", "warn");
  }

  function resumeIfRunning() {
    const r = S().robot;
    if (!r.enabled) return;
    sessionStart = Date.now();
    clearInterval(timer);
    timer = setInterval(robotTick, Math.max(2, r.interval || 8) * 1000);
    const rm = document.getElementById("robotMode");
    if (rm) rm.value = r.mode || "AUTOMATIC";
  }

  /* Credit blocks that would have been solved while the page was closed. */
  function catchUp() {
    const r = S().robot;
    if (!r.enabled || !r.startedAt) return;
    const elapsed = Date.now() - new Date(r.startedAt).getTime();
    const would = Math.floor(elapsed / ((r.interval || 8) * 1000));
    const done = S().wallets.length;
    let missing = Math.max(0, would - done);
    if (missing <= 0) return;
    missing = Math.min(missing, MAX_CATCHUP);
    for (let i = 0; i < missing; i++) mintWallet("PGC", r.folderId || (GP.state.folders[0] || {}).id, "ROBOT · 24/7 catch-up");
    renderAll();
    U.toast(missing + " block(s) credited while you were away", "ok");
  }

  /* ---------------------------------------------------------- */
  /* UI bindings                                                 */
  /* ---------------------------------------------------------- */
  function fillSelects() {
    const folders = GP.state.folders || [];
    ["genFolder", "robotFolder"].forEach(function (id) {
      const el = document.getElementById(id);
      if (!el) return;
      const cur = el.value;
      el.innerHTML = folders.map(function (f) {
        return '<option value="' + f.id + '">' + U.esc(f.name) + "</option>";
      }).join("");
      if (cur) el.value = cur;
    });
    const fo = document.getElementById("folderOwner");
    if (fo) {
      fo.innerHTML = (GP.state.customers || []).map(function (c) {
        return '<option value="' + c.id + '">' + U.esc(c.name) + " · " + c.gpNo + "</option>";
      }).join("");
    }
  }

  function bindUI() {
    fillSelects();

    const manual = document.getElementById("btnManual");
    if (manual) manual.onclick = function () { solveBlock(ownerName()); };

    const gen = document.getElementById("btnGen");
    if (gen) gen.onclick = function () {
      const chain = document.getElementById("genChain").value;
      const folder = document.getElementById("genFolder").value;
      const w = mintWallet(chain, folder, ownerName());
      pushFeed(w);
      renderAll();
      U.toast("Wallet " + w.id + " generated · $100 credited", "ok");
    };

    const gc = document.getElementById("genChain");
    if (gc) gc.onchange = renderGenPreview;

    const auto = document.getElementById("btnAuto");
    if (auto) auto.onclick = function () {
      const rm = document.getElementById("robotMode");
      if (rm) rm.value = "AUTOMATIC";
      startRobot("AUTOMATIC");
    };

    const rs = document.getElementById("btnRobotStart");
    if (rs) rs.onclick = function () {
      const rm = document.getElementById("robotMode");
      if (rm) rm.value = "ROBOT";
      startRobot("ROBOT");
    };

    const ron = document.getElementById("btnRobotOn");
    if (ron) ron.onclick = function () { startRobot(); };

    ["btnStop", "btnRobotOff"].forEach(function (id) {
      const b = document.getElementById(id);
      if (b) b.onclick = stopRobot;
    });

    const bf = document.getElementById("btnFolder");
    if (bf) bf.onclick = function () {
      const name = (document.getElementById("folderName") || {}).value || "";
      if (!name.trim()) { U.toast("Enter a folder name", "warn"); return; }
      const ownerId = (document.getElementById("folderOwner") || {}).value || "CUS-0001";
      GP.state.folders.push({ id: "FLD-" + U.uid().slice(0, 8), name: name.trim(), ownerId: ownerId, createdAt: U.now(), count: 0 });
      GP.save(true);
      document.getElementById("folderName").value = "";
      fillSelects();
      renderFolders();
      U.toast("Folder created", "ok");
    };

    const ws = document.getElementById("wSearch");
    if (ws) ws.oninput = U.debounce(renderWallets, 200);

    const ew = document.getElementById("btnExportWallets");
    if (ew) ew.onclick = function () {
      const rows = [["Wallet ID", "Address", "Send", "Chain", "Network", "Folder", "Created", "Credited USD"]];
      S().wallets.forEach(function (w) {
        rows.push([w.id, w.address, w.send, w.chain, w.network, folderName(w.folderId), w.createdAt, w.credited]);
      });
      U.download("global-pilgrim-wallets.csv", U.csv(rows), "text/csv");
    };

    const er = document.getElementById("btnExportRewards");
    if (er) er.onclick = function () {
      const rows = [["Block", "Wallet ID", "Chain", "Created", "Amount USD", "Status"]];
      S().wallets.forEach(function (w) { rows.push([w.block, w.id, w.chain, w.createdAt, w.credited, "CREDITED"]); });
      U.download("global-pilgrim-mining-rewards.csv", U.csv(rows), "text/csv");
    };
  }

  /* ---------------------------------------------------------- */
  M.viewWallet = function (id) {
    const w = S().wallets.find(function (x) { return x.id === id; });
    if (!w) return;
    const qr = "https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=" + encodeURIComponent(w.address);
    GP.modal.html("Wallet " + U.esc(w.id),
      '<div class="grid g2">' +
      '<div><div class="kv"><span>Address</span><b class="mono tiny">' + U.esc(w.address) + "</b></div>" +
      '<div class="kv"><span>Receive</span><b class="mono tiny">' + U.esc(w.receive) + "</b></div>" +
      '<div class="kv"><span>Send</span><b class="mono tiny">' + U.esc(w.send) + "</b></div>" +
      '<div class="kv"><span>Chain</span><b>' + U.esc(w.chain) + " · " + U.esc(w.network) + "</b></div>" +
      '<div class="kv"><span>Folder</span><b>' + U.esc(folderName(w.folderId)) + "</b></div>" +
      '<div class="kv"><span>Status</span><b>' + U.esc(w.status) + "</b></div>" +
      '<div class="kv"><span>Credited</span><b class="gold">' + U.money(w.credited, "USD") + "</b></div>" +
      '<div class="kv"><span>Created</span><b>' + U.fmtDate(w.createdAt) + "</b></div></div>" +
      '<div class="tc"><img src="' + qr + '" alt="QR" width="150" height="150" style="border-radius:10px;background:#fff;padding:6px"><div class="tiny muted mt1">Scan to receive</div></div>' +
      "</div>",
      '<button class="btn btn-sm btn-ghost" onclick="GP.util.copy(\'' + w.address + '\')">Copy address</button>' +
      '<button class="btn btn-sm btn-primary" onclick="GP.modal.close(\'gp-dyn-modal\')">Close</button>');
  };

  M.openFolder = function (id) {
    viewFolder = id;
    const card = document.getElementById("folderViewCard");
    const title = document.getElementById("folderViewTitle");
    const body = document.getElementById("folderViewBody");
    if (!card || !body) return;
    card.style.display = "";
    title.textContent = "📁 " + folderName(id);
    const list = S().wallets.filter(function (w) { return w.folderId === id; });
    body.innerHTML = list.length ? list.map(function (w) {
      return "<tr>" +
        '<td class="mono tiny">' + U.esc(w.id) + "</td>" +
        '<td class="mono tiny">' + U.esc(w.address) + "</td>" +
        '<td><span class="badge gold">' + U.esc(w.chain) + "</span></td>" +
        '<td class="tiny">' + U.fmtDate(w.createdAt) + "</td>" +
        '<td class="mono">' + U.money(w.credited, "USD") + "</td></tr>";
    }).join("") : '<tr><td colspan="5"><div class="empty">This folder is empty.</div></td></tr>';
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  M.closeFolder = function () {
    viewFolder = null;
    const card = document.getElementById("folderViewCard");
    if (card) card.style.display = "none";
  };

  M.solve = solveBlock;
  M.start = startRobot;
  M.stop = stopRobot;

  document.addEventListener("DOMContentLoaded", function () {
    if (document.getElementById("mineTabs")) M.boot();
  });
})(window);
