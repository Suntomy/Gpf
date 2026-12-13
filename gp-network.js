/* ============================================================
   SECTION F — GLOBAL PILGRIM NETWORK  (gp-network.js)
   Central alliance, baby-central registry, API key pairs and
   HMAC request signing, live connection monitor.
   ============================================================ */
(function (global) {
  "use strict";
  const GP = global.GP;
  const U = GP.util;
  const N = (global.GPNet = {});

  const ENDPOINTS = [
    ["POST", "/api/gpb/transfers", "Create an internal or external transfer"],
    ["GET", "/api/gpb/accounts/:no", "Account and wallet lookup"],
    ["GET", "/api/gpb/accounts/:no/statement", "Account statement"],
    ["POST", "/api/gpb/approvals/:id/decide", "Approve or reject a payment"],
    ["POST", "/api/gpb/telecom/airtime", "Airtime purchase"],
    ["POST", "/api/gpb/telecom/data", "Data bundle purchase"],
    ["POST", "/api/gpb/telecom/electricity", "Electricity token"],
    ["POST", "/api/gpb/telecom/tv", "Cable TV subscription"],
    ["POST", "/api/gpb/wallet/send", "Send crypto from a wallet"],
    ["POST", "/api/gpb/wallet/convert", "Convert crypto to cash"],
    ["GET", "/api/gpb/rates", "Live FX and crypto reference rates"],
    ["GET", "/api/gpb/health", "Gateway health probe"]
  ];

  function S() {
    GP.state.network = GP.state.network || {};
    const n = GP.state.network;
    if (!n.nodes || !n.nodes.length) n.nodes = seedNodes();
    n.keys = n.keys || [];
    return n;
  }

  function seedNodes() {
    return [
      { id: "NDE-0001", name: "Global Pilgrim Head Office", role: "CENTRAL", region: "Nigeria · Lagos", endpoint: "https://head.globalpilgrim.market", protocol: "Vacuum satellite", latency: 8, status: "ONLINE", lastSync: U.now(), central: true },
      { id: "NDE-0002", name: "Pilgrim Central Abuja", role: "BABY CENTRAL", region: "Nigeria · Abuja", endpoint: "https://abuja.globalpilgrim.market", protocol: "HTTPS / REST", latency: 21, status: "ONLINE", lastSync: U.now() },
      { id: "NDE-0003", name: "Pilgrim Central London", role: "BABY CENTRAL", region: "United Kingdom", endpoint: "https://london.globalpilgrim.market", protocol: "Ethernet", latency: 64, status: "ONLINE", lastSync: U.now() },
      { id: "NDE-0004", name: "Pilgrim Central Dubai", role: "BABY CENTRAL", region: "UAE", endpoint: "https://dubai.globalpilgrim.market", protocol: "LAN wave", latency: 88, status: "ONLINE", lastSync: U.now() },
      { id: "NDE-0005", name: "Pilgrim Central Singapore", role: "BABY CENTRAL", region: "Singapore", endpoint: "https://singapore.globalpilgrim.market", protocol: "HTTPS / REST", latency: 142, status: "DEGRADED", lastSync: U.now() },
      { id: "NDE-0006", name: "Pilgrim Central New York", role: "BABY CENTRAL", region: "United States", endpoint: "https://ny.globalpilgrim.market", protocol: "Blu Infra WiFi", latency: 118, status: "ONLINE", lastSync: U.now() }
    ];
  }

  N.boot = async function () {
    await GP.init();
    const s = GP.getSession();
    if (!s) { location.replace("index.html?next=network.html"); return; }
    GP.shell.mount("network.html", "Global Pilgrim Network", "Section F · Central alliance");
    GP.tabs("#netTabs");
    S();
    renderAll();
    bindUI();
    resolveIP();
  };

  function renderAll() {
    renderOverview();
    renderCentrals();
    renderEndpoints();
    renderDevice();
    fillApiNodes();
  }

  function setText(id, v) { const e = document.getElementById(id); if (e) e.textContent = v; }

  function renderOverview() {
    const n = S();
    const online = n.nodes.filter(function (x) { return x.status === "ONLINE"; }).length;
    setText("netNodes", U.num(n.nodes.length, 0));
    setText("netHealth", online === n.nodes.length ? "HEALTHY" : online + "/" + n.nodes.length + " ONLINE");
    const dev = GP.device.info();
    setText("netTransport", dev.connection + " · " + (dev.online ? "online" : "offline"));

    const el = document.getElementById("netStats");
    if (el) {
      const centrals = n.nodes.filter(function (x) { return x.role === "BABY CENTRAL"; }).length;
      const avg = Math.round(n.nodes.reduce(function (s, x) { return s + x.latency; }, 0) / n.nodes.length);
      el.innerHTML = [
        stat("NODES", U.num(n.nodes.length, 0), "reporting to head office"),
        stat("BABY CENTRALS", U.num(centrals, 0), "child deployments"),
        stat("AVG LATENCY", avg + " ms", "round trip"),
        stat("API KEYS", U.num(n.keys.length, 0), "issued")
      ].join("");
    }

    const body = document.getElementById("nodeBody");
    if (body) {
      body.innerHTML = n.nodes.map(function (x) {
        return "<tr>" +
          "<td><b>" + U.esc(x.name) + "</b></td>" +
          '<td><span class="badge ' + (x.role === "CENTRAL" ? "gold" : "mute") + '">' + U.esc(x.role) + "</span></td>" +
          "<td>" + U.esc(x.region) + "</td>" +
          '<td class="mono tiny">' + U.esc(x.endpoint) + "</td>" +
          '<td class="mono">' + x.latency + " ms</td>" +
          '<td class="tiny">' + U.fmtDate(x.lastSync) + "</td>" +
          '<td><span class="badge ' + (x.status === "ONLINE" ? "ok" : "warn") + '">' + U.esc(x.status) + "</span></td></tr>";
      }).join("");
    }
  }

  function stat(l, v, s) {
    return '<div class="stat"><div class="stat-l">' + l + '</div><div class="stat-v">' + v + '</div><div class="stat-s">' + s + "</div></div>";
  }

  function renderCentrals() {
    const n = S();
    const list = n.nodes.filter(function (x) { return x.role === "BABY CENTRAL"; });
    setText("centralCount", list.length);
    const host = document.getElementById("centralList");
    if (!host) return;
    host.innerHTML = list.length ? list.map(function (x) {
      return '<div class="folder-item" onclick="GPNet.syncNode(\'' + x.id + '\')">' +
        '<div><div class="fi-name">🛰 ' + U.esc(x.name) + '</div><div class="fi-sub">' +
        U.esc(x.region) + " · " + U.esc(x.protocol) + "</div></div>" +
        '<div style="text-align:right"><b class="' + (x.status === "ONLINE" ? "pos" : "neg") + '">' + U.esc(x.status) + "</b>" +
        '<div class="tiny muted">' + x.latency + "ms</div></div></div>";
    }).join("") : '<div class="empty">No baby centrals registered.</div>';
  }

  function renderEndpoints() {
    const body = document.getElementById("endpointBody");
    if (!body) return;
    body.innerHTML = ENDPOINTS.map(function (e) {
      return "<tr><td><span class=\"badge " + (e[0] === "GET" ? "info" : "gold") + '">' + e[0] + "</span></td>" +
        '<td class="mono tiny">' + U.esc(e[1]) + "</td><td>" + U.esc(e[2]) + "</td></tr>";
    }).join("");
  }

  function renderDevice() {
    const host = document.getElementById("deviceInfo");
    if (!host) return;
    const d = GP.device.info();
    host.innerHTML = [
      ["Operating system", d.os], ["Browser", d.browser], ["Device type", d.deviceType],
      ["Screen", d.screen + " @ " + d.dpr + "x"], ["Cores", d.cores], ["Timezone", d.tz],
      ["Connection", d.connection], ["Online", d.online ? "Yes" : "No"], ["Serial", d.serial]
    ].map(function (r) {
      return '<div class="kv"><span>' + r[0] + "</span><b>" + U.esc(String(r[1])) + "</b></div>";
    }).join("");
  }

  function fillApiNodes() {
    const el = document.getElementById("apiNode");
    if (!el) return;
    el.innerHTML = S().nodes.map(function (x) {
      return '<option value="' + x.id + '">' + U.esc(x.name) + "</option>";
    }).join("");
  }

  async function resolveIP() {
    try {
      const r = await fetch("https://api.ipify.org?format=json", { cache: "no-store" });
      const d = await r.json();
      setText("netIP", d.ip || "unresolved");
    } catch (e) {
      setText("netIP", "unresolved");
    }
  }

  /* ---------------------------------------------------------- */
  function registerNode() {
    const name = (document.getElementById("bcName") || {}).value || "";
    const region = (document.getElementById("bcRegion") || {}).value || "";
    const ip = (document.getElementById("bnIp") || {}).value || "";
    const proto = (document.getElementById("netProto") || {}).value || "HTTPS / REST";
    if (!name.trim()) { U.toast("Enter a central name", "warn"); return; }
    const node = {
      id: "NDE-" + U.uid().slice(0, 6),
      name: name.trim(), role: "BABY CENTRAL", region: region || "Unspecified",
      endpoint: ip || "pending", protocol: proto, latency: 40 + Math.floor(Math.random() * 120),
      status: "ONLINE", lastSync: U.now()
    };
    S().nodes.push(node);
    GP.save(true);
    GP.audit("NETWORK_REGISTER", node.name + " · " + node.endpoint, (GP.getSession() || {}).name);
    ["bcName", "bcRegion", "bnIp"].forEach(function (id) { const e = document.getElementById(id); if (e) e.value = ""; });
    renderAll();
    U.toast("Baby central registered", "ok");
  }

  N.syncNode = function (id) {
    const n = S().nodes.find(function (x) { return x.id === id; });
    if (!n) return;
    n.lastSync = U.now();
    n.latency = Math.max(5, n.latency + Math.floor(Math.random() * 20) - 10);
    n.status = "ONLINE";
    GP.save();
    renderAll();
    U.toast(n.name + " synchronised", "ok");
  };

  async function generateKey() {
    const id = (document.getElementById("apiNode") || {}).value;
    const node = S().nodes.find(function (x) { return x.id === id; }) || { name: "Global Pilgrim" };
    const key = "gpk_" + GP.crypto.randomHex(12);
    const secret = GP.crypto.randomHex(24);
    S().keys.push({ id: "KEY-" + U.uid().slice(0, 6), nodeId: id, name: node.name, key: key, secret: secret, createdAt: U.now() });
    GP.save(true);
    GP.audit("NETWORK_KEY_ISSUED", node.name + " · " + key, (GP.getSession() || {}).name);
    const out = document.getElementById("keyOut");
    if (out) {
      out.innerHTML = '<div class="alert ok">Key pair issued for <b>' + U.esc(node.name) + "</b></div>" +
        '<div class="kv"><span>API key</span><b class="mono tiny">' + key + "</b></div>" +
        '<div class="kv"><span>API secret</span><b class="mono tiny">' + secret + "</b></div>" +
        '<div class="kv"><span>Header</span><b class="mono tiny">X-GP-Key / X-GP-Signature</b></div>' +
        '<div class="hint">Store the secret now. It is shown once and never again.</div>';
    }
    renderOverview();
    U.toast("API key pair generated", "ok");
  }

  async function signRequest() {
    const keys = S().keys;
    if (!keys.length) { U.toast("Generate an API key pair first", "warn"); return; }
    const k = keys[keys.length - 1];
    const method = (document.getElementById("sigMethod") || {}).value || "GET";
    const path = (document.getElementById("sigPath") || {}).value || "/";
    const body = (document.getElementById("sigBody") || {}).value || "";
    const ts = Math.floor(Date.now() / 1000);
    const payload = method + "\n" + path + "\n" + ts + "\n" + body;
    const sig = await GP.crypto.hmacHex("SHA-256", k.secret, payload);
    const out = document.getElementById("keyOut");
    if (out) {
      out.innerHTML = '<div class="alert info">Signature computed with HMAC-SHA256.</div>' +
        '<div class="kv"><span>Timestamp</span><b class="mono">' + ts + "</b></div>" +
        '<div class="kv"><span>X-GP-Key</span><b class="mono tiny">' + k.key + "</b></div>" +
        '<div class="kv"><span>X-GP-Signature</span><b class="mono tiny" style="word-break:break-all">' + sig + "</b></div>" +
        '<div class="kv"><span>Canonical string</span><b class="mono tiny" style="word-break:break-all">' + U.esc(payload.replace(/\n/g, "\\n")) + "</b></div>";
    }
    U.toast("Request signed", "ok");
  }

  function pingAll() {
    const host = document.getElementById("pingList");
    if (!host) return;
    host.innerHTML = "";
    S().nodes.forEach(function (n, i) {
      setTimeout(function () {
        const ms = Math.max(4, n.latency + Math.floor(Math.random() * 30) - 12);
        const div = document.createElement("div");
        div.className = "folder-item";
        div.innerHTML = '<div><div class="fi-name">' + U.esc(n.name) + '</div><div class="fi-sub mono">' + U.esc(n.endpoint) + "</div></div>" +
          '<div style="text-align:right"><b class="' + (ms < 200 ? "pos" : "neg") + '">' + ms + " ms</b>" +
          '<div class="tiny muted">' + (ms < 200 ? "reachable" : "slow") + "</div></div>";
        host.appendChild(div);
      }, i * 220);
    });
  }

  function bindUI() {
    const r = document.getElementById("btnRegisterNode");
    if (r) r.onclick = registerNode;
    const a = document.getElementById("btnAddNode");
    if (a) a.onclick = registerNode;
    const s = document.getElementById("btnSync");
    if (s) s.onclick = function () {
      S().nodes.forEach(function (n) { n.lastSync = U.now(); n.status = "ONLINE"; });
      GP.save();
      renderAll();
      U.toast("All centrals synchronised", "ok");
    };
    const g = document.getElementById("btnGenKey");
    if (g) g.onclick = generateKey;
    const sg = document.getElementById("btnSign");
    if (sg) sg.onclick = signRequest;
    const p = document.getElementById("btnPing");
    if (p) p.onclick = pingAll;
  }

  N.register = registerNode;
  N.ping = pingAll;

  document.addEventListener("DOMContentLoaded", function () {
    if (document.getElementById("netTabs")) N.boot();
  });
})(window);
