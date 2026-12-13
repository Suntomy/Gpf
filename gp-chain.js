/* ============================================================
   SECTION E — PILGRIM ENGINE BLOCKCHAIN  (gp-chain.js)
   PGC chain: hash-linked blocks, validators, explorer, supply.
   ============================================================ */
(function (global) {
  "use strict";
  const GP = global.GP;
  const U = GP.util;
  const C = (global.GPChain = {});

  const MAX_SUPPLY = 21000000;
  const BLOCK_REWARD = 50;
  let autoTimer = null;

  function S() {
    GP.state.chain = GP.state.chain || {};
    const c = GP.state.chain;
    if (!c.blocks || !c.blocks.length) genesis(c);
    c.validators = c.validators || defaultValidators();
    return c;
  }

  function hash(str) {
    let h1 = 0x811c9dc5, h2 = 0x1000193, out = "";
    for (let i = 0; i < str.length; i++) {
      h1 ^= str.charCodeAt(i); h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ str.charCodeAt(i), 0x85ebca6b) >>> 0;
    }
    for (let i = 0; i < 8; i++) {
      h1 = Math.imul(h1 ^ (h1 >>> 13), 0x5bd1e995) >>> 0;
      h2 = Math.imul(h2 ^ (h2 >>> 15), 0x27d4eb2f) >>> 0;
      out += (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
    }
    return out.slice(0, 64);
  }

  function genesis(c) {
    c.blocks = [{
      height: 0,
      hash: hash("PGC-GENESIS-GLOBAL-PILGRIM-2026"),
      prev: "0".repeat(64),
      ts: new Date("2026-01-01T00:00:00Z").toISOString(),
      txCount: 0,
      validator: "GENESIS",
      reward: 0,
      size: 0
    }];
  }

  function defaultValidators() {
    return [
      { id: "VAL-LAG", name: "Lagos Head Office", region: "Nigeria · Lagos", role: "Primary", latency: 8, status: "ONLINE" },
      { id: "VAL-ABJ", name: "Abuja Central", region: "Nigeria · Abuja", role: "Validator", latency: 21, status: "ONLINE" },
      { id: "VAL-LON", name: "London Gateway", region: "United Kingdom", role: "Validator", latency: 64, status: "ONLINE" },
      { id: "VAL-DXB", name: "Dubai Relay", region: "UAE", role: "Relay", latency: 88, status: "ONLINE" },
      { id: "VAL-SIN", name: "Singapore Relay", region: "Singapore", role: "Relay", latency: 142, status: "ONLINE" },
      { id: "VAL-NYC", name: "New York Gateway", region: "United States", role: "Validator", latency: 118, status: "ONLINE" }
    ];
  }

  C.boot = async function () {
    await GP.init();
    const s = GP.getSession();
    if (!s) { location.replace("index.html?next=blockchain.html"); return; }
    GP.shell.mount("blockchain.html", "Pilgrim Engine Blockchain", "Section E · PGC");
    GP.tabs("#chainTabs");
    S();
    renderAll();
    bindUI();
  };

  function renderAll() {
    renderHero();
    renderStats();
    renderLatest();
    renderBlocks();
    renderNodes();
    renderSupply();
  }

  function height() { return S().blocks.length - 1; }

  function renderHero() {
    setText("chainHeight", "#" + U.num(height(), 0));
    setText("chainStatus", "SYNCED · " + S().validators.filter(function (v) { return v.status === "ONLINE"; }).length + "/" + S().validators.length + " validators");
    setText("chainSupply", U.num(circulating(), 0) + " PGC");
  }

  function circulating() {
    return S().blocks.reduce(function (s, b) { return s + (b.reward || 0); }, 0);
  }

  function renderStats() {
    const el = document.getElementById("chainStats");
    if (!el) return;
    const txs = S().blocks.reduce(function (s, b) { return s + (b.txCount || 0); }, 0);
    const last = S().blocks[0];
    el.innerHTML = [
      stat("BLOCK HEIGHT", U.num(height(), 0), "hash-linked"),
      stat("TRANSACTIONS", U.num(txs, 0), "settled on chain"),
      stat("CIRCULATING", U.num(circulating(), 0) + " PGC", "mined supply"),
      stat("LAST BLOCK", U.fmtDate(last.ts), last.validator)
    ].join("");
  }

  function stat(l, v, s) {
    return '<div class="stat"><div class="stat-l">' + l + '</div><div class="stat-v">' + v + '</div><div class="stat-s">' + s + "</div></div>";
  }
  function setText(id, v) { const e = document.getElementById(id); if (e) e.textContent = v; }

  function renderLatest() {
    const body = document.getElementById("latestBlocks");
    if (!body) return;
    body.innerHTML = S().blocks.slice(0, 12).map(function (b) {
      return "<tr>" +
        '<td class="mono">#' + U.num(b.height, 0) + "</td>" +
        '<td class="mono tiny">' + b.hash.slice(0, 22) + "…</td>" +
        '<td class="tiny">' + ago(b.ts) + "</td>" +
        "<td>" + U.num(b.txCount || 0, 0) + "</td>" +
        "<td>" + U.esc(b.validator) + "</td>" +
        '<td class="mono">' + U.num(b.reward || 0, 0) + " PGC</td></tr>";
    }).join("");
  }

  function renderBlocks() {
    const body = document.getElementById("blockBody");
    if (!body) return;
    body.innerHTML = S().blocks.slice(0, 80).map(function (b) {
      return "<tr>" +
        '<td class="mono">#' + U.num(b.height, 0) + "</td>" +
        '<td class="mono tiny">' + b.hash.slice(0, 26) + "…</td>" +
        '<td class="mono tiny">' + b.prev.slice(0, 26) + "…</td>" +
        '<td class="tiny">' + U.fmtDate(b.ts) + "</td>" +
        "<td>" + U.num(b.txCount || 0, 0) + "</td>" +
        "<td>" + U.esc(b.validator) + "</td>" +
        '<td class="mono">' + U.num(b.reward || 0, 0) + "</td></tr>";
    }).join("");
  }

  function renderNodes() {
    const body = document.getElementById("nodeBody");
    const topo = document.getElementById("topology");
    const vs = S().validators;
    setText("nodeCount", vs.length);
    if (body) {
      body.innerHTML = vs.map(function (v) {
        return "<tr>" +
          "<td><b>" + U.esc(v.name) + "</b></td>" +
          "<td>" + U.esc(v.region) + "</td>" +
          '<td><span class="badge ' + (v.role === "Primary" ? "gold" : "mute") + '">' + U.esc(v.role) + "</span></td>" +
          '<td class="mono">#' + U.num(height(), 0) + "</td>" +
          '<td class="mono">' + v.latency + " ms</td>" +
          '<td><span class="badge ' + (v.status === "ONLINE" ? "ok" : "bad") + '"><span class="dot ' + (v.status === "ONLINE" ? "live" : "") + '"></span>' + U.esc(v.status) + "</span></td></tr>";
      }).join("");
    }
    if (topo) {
      topo.innerHTML = vs.map(function (v) {
        return '<div class="topo-node ' + (v.status === "ONLINE" ? "on" : "") + '">' +
          '<div class="tn-ico">🛰</div><div class="tn-name">' + U.esc(v.name) + "</div>" +
          '<div class="tn-sub">' + U.esc(v.region) + " · " + v.latency + "ms</div></div>";
      }).join("");
    }
  }

  function renderSupply() {
    const circ = circulating();
    const price = 0.045;
    setText("econCirc", U.num(circ, 0) + " PGC");
    setText("econPrice", U.money(price, "USD"));
    setText("econCap", U.money(circ * price, "USD"));
    const bar = document.getElementById("supplyBar");
    if (bar) bar.style.width = Math.min(100, (circ / MAX_SUPPLY) * 100).toFixed(2) + "%";
    const mined = (GP.state.mining && GP.state.mining.wallets) || [];
    setText("econBlocks", U.num(mined.length, 0));
    setText("econWallets", U.num(mined.length, 0));
    setText("econIncome", U.money((GP.state.mining && GP.state.mining.totalCredited) || 0, "USD"));
  }

  function ago(iso) {
    const d = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
    if (d < 60) return d + "s ago";
    if (d < 3600) return Math.floor(d / 60) + "m ago";
    if (d < 86400) return Math.floor(d / 3600) + "h ago";
    return Math.floor(d / 86400) + "d ago";
  }

  /* ---------------------------------------------------------- */
  function produceBlock() {
    const c = S();
    const prev = c.blocks[0];
    const pending = (GP.state.transactions || []).slice(0, 25);
    const validator = c.validators[c.blocks.length % c.validators.length];
    const reward = BLOCK_REWARD;
    const block = {
      height: prev.height + 1,
      prev: prev.hash,
      ts: U.now(),
      txCount: Math.min(pending.length, 1 + (c.blocks.length % 6)),
      validator: validator.name,
      reward: reward,
      size: 240 + Math.floor(Math.random() * 900)
    };
    block.hash = hash(block.height + "|" + block.prev + "|" + block.ts + "|" + block.txCount + "|" + block.validator);
    c.blocks.unshift(block);
    if (c.blocks.length > 500) c.blocks.length = 500;
    GP.save();
    renderAll();
    U.toast("Block #" + block.height + " produced · " + block.hash.slice(0, 12) + "…", "ok");
    return block;
  }

  function search(q) {
    const host = document.getElementById("searchResult");
    if (!host) return;
    q = String(q || "").trim();
    if (!q) { host.innerHTML = ""; return; }
    const c = S();
    const lower = q.toLowerCase();

    if (/^#?\d+$/.test(q)) {
      const h = Number(q.replace("#", ""));
      const b = c.blocks.find(function (x) { return x.height === h; });
      if (b) { host.innerHTML = blockCard(b); return; }
    }
    const byHash = c.blocks.find(function (x) { return x.hash.indexOf(lower) === 0; });
    if (byHash) { host.innerHTML = blockCard(byHash); return; }

    const tx = (GP.state.transactions || []).find(function (t) { return (t.ref || "").toLowerCase() === lower || (t.id || "").toLowerCase() === lower; });
    if (tx) {
      host.innerHTML = '<div class="card"><div class="card-h"><div class="card-t">Transaction found</div></div>' +
        '<div class="kv"><span>Reference</span><b class="mono">' + U.esc(tx.ref) + "</b></div>" +
        '<div class="kv"><span>Type</span><b>' + U.esc(tx.type) + "</b></div>" +
        '<div class="kv"><span>Amount</span><b>' + U.money(tx.amount, tx.currency) + "</b></div>" +
        '<div class="kv"><span>Status</span><b>' + U.esc(tx.status) + "</b></div>" +
        '<div class="kv"><span>Time</span><b>' + U.fmtDate(tx.ts) + "</b></div></div>";
      return;
    }
    const acct = GP.account(q) || (GP.state.accounts || []).find(function (a) {
      return ((a.addresses || {}).receive || "").toLowerCase() === lower;
    });
    if (acct) {
      const cust = GP.customer(acct.customerId) || {};
      const ad = acct.addresses || GP.deriveAddresses(acct.no, acct.currency);
      host.innerHTML = '<div class="card"><div class="card-h"><div class="card-t">Wallet found</div></div>' +
        '<div class="kv"><span>Holder</span><b>' + U.esc(cust.name || "—") + "</b></div>" +
        '<div class="kv"><span>Account</span><b class="mono">' + U.esc(acct.no) + "</b></div>" +
        '<div class="kv"><span>Currency</span><b>' + U.esc(acct.currency) + "</b></div>" +
        '<div class="kv"><span>Balance</span><b>' + U.money(acct.balance, acct.currency) + "</b></div>" +
        '<div class="kv"><span>Address</span><b class="mono tiny">' + U.esc((ad && ad.receive) || "") + "</b></div></div>";
      return;
    }
    host.innerHTML = '<div class="alert warn">Nothing on chain matches “' + U.esc(q) + '”.</div>';
  }

  function blockCard(b) {
    return '<div class="card"><div class="card-h"><div class="card-t">Block #' + U.num(b.height, 0) + "</div></div>" +
      '<div class="kv"><span>Hash</span><b class="mono tiny">' + b.hash + "</b></div>" +
      '<div class="kv"><span>Previous</span><b class="mono tiny">' + b.prev + "</b></div>" +
      '<div class="kv"><span>Timestamp</span><b>' + U.fmtDate(b.ts) + "</b></div>" +
      '<div class="kv"><span>Transactions</span><b>' + b.txCount + "</b></div>" +
      '<div class="kv"><span>Validator</span><b>' + U.esc(b.validator) + "</b></div>" +
      '<div class="kv"><span>Reward</span><b>' + b.reward + " PGC</b></div></div>";
  }

  /* ---------------------------------------------------------- */
  function bindUI() {
    const p = document.getElementById("btnProduce");
    if (p) p.onclick = produceBlock;
    const a = document.getElementById("btnAutoBlock");
    if (a) a.onclick = function () {
      if (autoTimer) { clearInterval(autoTimer); autoTimer = null; a.textContent = "Auto-produce"; U.toast("Auto-production stopped", "warn"); return; }
      autoTimer = setInterval(produceBlock, 12000);
      a.textContent = "Stop auto";
      U.toast("Producing a block every 12s", "ok");
    };
    const s = document.getElementById("btnSearch");
    if (s) s.onclick = function () { search(document.getElementById("chainSearch").value); };
    const si = document.getElementById("chainSearch");
    if (si) si.onkeydown = function (e) { if (e.key === "Enter") search(si.value); };
    const ex = document.getElementById("btnExportChain");
    if (ex) ex.onclick = function () {
      const rows = [["Height", "Hash", "Previous", "Timestamp", "Txns", "Validator", "Reward"]];
      S().blocks.forEach(function (b) { rows.push([b.height, b.hash, b.prev, b.ts, b.txCount, b.validator, b.reward]); });
      U.download("pgc-chain.csv", U.csv(rows), "text/csv");
    };
  }

  C.produce = produceBlock;
  C.search = search;

  document.addEventListener("DOMContentLoaded", function () {
    if (document.getElementById("chainTabs")) C.boot();
  });
})(window);
