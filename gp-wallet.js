/* ============================================================
   SECTION D — GLOBAL PILGRIM WALLET  (gp-wallet.js)
   Multi-chain custody wallet: send, receive, convert crypto ⇄
   cash, linked exchange double-dashboards and master control.
   Every account owns a wallet ID plus send + receive addresses.
   ============================================================ */
(function (global) {
  "use strict";
  const GP = global.GP;
  const U = GP.util;
  const W = (global.GPWallet = {});

  const PROVIDERS = [
    { id: "coinbase", name: "Coinbase Prime", url: "https://prime.coinbase.com/", tint: "#0052ff" },
    { id: "dfns", name: "Dfns", url: "https://www.dfns.co/", tint: "#7c5cff" },
    { id: "binance", name: "Binance", url: "https://www.binance.com/", tint: "#f0b90b" },
    { id: "gate", name: "Gate.io", url: "https://www.gate.io/", tint: "#2354e6" },
    { id: "blockchain", name: "Blockchain.com", url: "https://www.blockchain.com/", tint: "#1652f0" },
    { id: "speed", name: "Speed Wallet", url: "https://speedwallet.io/", tint: "#00c48c" },
    { id: "trust", name: "Trust Wallet", url: "https://trustwallet.com/", tint: "#3375bb" },
    { id: "metamask", name: "MetaMask", url: "https://metamask.io/", tint: "#f6851b" }
  ];

  let me = null, isMaster = false, prices = null;

  function S() { return GP.state; }
  function links() { S().links = S().links || []; return S().links; }
  function walletsOf(cid) { return GP.accountsOf(cid); }
  function acct(no) { return GP.account(no); }

  function usdValue(currency, amount) {
    const p = prices || GP.prices.fallback;
    const rate = p[currency] != null ? p[currency] : 1;
    return Number(amount || 0) * Number(rate);
  }
  function totalUSD(list) {
    return list.reduce(function (s, a) { return s + usdValue(a.currency, a.balance); }, 0);
  }

  /* ---------------------------------------------------------- */
  W.boot = async function () {
    await GP.init();
    const s = GP.getSession();
    if (!s) { location.replace("index.html?next=wallet.html"); return; }
    isMaster = s.role === "master";
    me = isMaster ? GP.customer("CUS-0001") : GP.customer(s.customerId);
    if (!me) { location.replace("index.html"); return; }

    GP.shell.mount("wallet.html", "Global Pilgrim Wallet", "Section D · Multi-chain custody");
    GP.tabs("#walTabs");
    if (!isMaster) {
      const t = document.getElementById("tabOwner");
      if (t) t.style.display = "none";
    }

    prices = await GP.prices.get();
    renderAll();
    bindUI();
    GP.on("tx", renderAll);
  };

  function renderAll() {
    renderOverview();
    renderSend();
    renderReceive();
    renderConvert();
    renderLinks();
    if (isMaster) renderOwner();
  }

  /* ---------------------------------------------------------- */
  function renderOverview() {
    const list = walletsOf(me.id);
    const total = totalUSD(list);
    const p = prices || GP.prices.fallback;
    const ngn = total / (p.NGN || 0.00065);

    setText("portUSD", U.money(total, "USD"));
    setText("portNGN", U.money(ngn, "NGN") + " · ");
    setText("walCount", list.length + " wallets");
    setText("walId", me.gpNo ? "GPW-" + me.gpNo : "—");
    setText("walStatus", me.status || "ACTIVE");

    const stats = document.getElementById("walStats");
    if (stats) {
      const crypto = list.filter(function (a) { return ["USDT", "USDC", "BTC", "ETH", "TRX", "CELO", "PGC"].indexOf(a.currency) !== -1; });
      const cash = list.filter(function (a) { return ["NGN", "USD", "GBP", "EUR", "CNY"].indexOf(a.currency) !== -1; });
      stats.innerHTML = [
        stat("CRYPTO WALLETS", crypto.length, "on-chain assets"),
        stat("CASH WALLETS", cash.length, "bank rails"),
        stat("CRYPTO VALUE", U.money(totalUSD(crypto), "USD"), "marked to market"),
        stat("LINKED VENUES", links().filter(function (l) { return l.customerId === me.id || isMaster; }).length, "double dashboards")
      ].join("");
    }

    const grid = document.getElementById("walGrid");
    if (grid) {
      grid.innerHTML = list.map(function (a) {
        const addr = a.addresses || GP.deriveAddresses(a.no, a.currency);
        return '<div class="wal-card">' +
          '<div class="wc-top"><div class="wc-cur"><span class="wc-ico">' + U.esc(a.currency.slice(0, 3)) + "</span>" + U.esc(a.currency) + "</div>" +
          '<span class="badge ' + (a.status === "ACTIVE" ? "ok" : "bad") + '">' + U.esc(a.status) + "</span></div>" +
          '<div class="wc-bal">' + U.money(a.balance, a.currency) + "</div>" +
          '<div class="wc-ngn">≈ ' + U.money(usdValue(a.currency, a.balance), "USD") + " · " + U.esc(addr.network) + "</div>" +
          '<div class="wc-addr" title="' + U.esc(addr.receive) + '">' + U.esc(addr.receive) + "</div>" +
          '<div class="wc-actions">' +
          '<button class="btn btn-xs btn-primary" onclick="GPWallet.quickSend(\'' + a.no + '\')">Send</button>' +
          '<button class="btn btn-xs btn-ghost" onclick="GPWallet.quickReceive(\'' + a.no + '\')">Receive</button>' +
          '<button class="btn btn-xs btn-ghost" onclick="GPWallet.quickConvert(\'' + a.no + '\')">Convert</button>' +
          "</div></div>";
      }).join("") || '<div class="empty">No wallets yet.</div>';
      setText("walletsBadge", list.length);
    }

    const body = document.getElementById("walTxBody");
    if (body) {
      const nos = list.map(function (a) { return a.no; });
      const txs = (S().transactions || []).filter(function (t) {
        return nos.indexOf(t.from) !== -1 || nos.indexOf(t.to) !== -1;
      }).slice(0, 25);
      body.innerHTML = txs.length ? txs.map(function (t) {
        const dir = nos.indexOf(t.to) !== -1 ? "in" : "out";
        return "<tr>" +
          '<td class="tiny">' + U.fmtDate(t.ts) + "</td>" +
          '<td class="mono tiny">' + U.esc(t.ref) + "</td>" +
          "<td>" + U.esc(t.type) + "</td>" +
          '<td class="mono tiny">' + U.esc(t.from || "—") + "</td>" +
          '<td class="mono tiny">' + U.esc(t.to || "—") + "</td>" +
          '<td class="mono ' + (dir === "in" ? "pos" : "neg") + '">' + (dir === "in" ? "+" : "−") + U.money(t.amount, t.currency) + "</td>" +
          '<td><span class="badge ' + (t.status === "SUCCESS" ? "ok" : t.status === "PENDING" ? "warn" : "bad") + '">' + U.esc(t.status) + "</span></td></tr>";
      }).join("") : '<tr><td colspan="7"><div class="empty">No wallet activity yet.</div></td></tr>';
    }
  }

  function stat(l, v, s) {
    return '<div class="stat"><div class="stat-l">' + l + '</div><div class="stat-v">' + v + '</div><div class="stat-s">' + s + "</div></div>";
  }
  function setText(id, v) { const e = document.getElementById(id); if (e) e.textContent = v; }

  /* ---------------------------------------------------------- */
  function fillWalletSelect(id, selected) {
    const el = document.getElementById(id);
    if (!el) return;
    const list = walletsOf(me.id);
    el.innerHTML = list.map(function (a) {
      return '<option value="' + a.no + '">' + a.currency + " · " + U.money(a.balance, a.currency) + " · " + a.no + "</option>";
    }).join("");
    if (selected) el.value = selected;
  }

  function renderSend() {
    fillWalletSelect("sFrom");
    renderDestFields();
    quoteSend();
  }

  function renderDestFields() {
    const kind = (document.getElementById("sDest") || {}).value || "INTERNAL";
    const host = document.getElementById("sFields");
    if (!host) return;
    if (kind === "INTERNAL") {
      host.innerHTML = '<label class="field"><span>Recipient account number or Global Pilgrim No.</span>' +
        '<input id="sTo" placeholder="1000001010 or 1001" list="gpAccts"></label>' +
        '<datalist id="gpAccts">' + (S().accounts || []).slice(0, 40).map(function (a) {
          const c = GP.customer(a.customerId) || {};
          return '<option value="' + a.no + '">' + U.esc(c.name || "") + " · " + a.currency + "</option>";
        }).join("") + "</datalist>";
    } else if (kind === "EXTERNAL") {
      host.innerHTML = '<label class="field"><span>Destination wallet address</span><input id="sTo" placeholder="0x… / bc1… / T… / pgc1…"></label>' +
        '<label class="field"><span>Destination network</span><select id="sNet">' +
        ["BEP20", "TRC20", "ERC20", "Celo", "Bitcoin", "Tron", "Pilgrim Engine", "Polygon"].map(function (n) {
          return '<option value="' + n + '">' + n + "</option>";
        }).join("") + "</select></label>";
    } else {
      host.innerHTML = '<label class="field"><span>Beneficiary account number</span><input id="sTo" placeholder="0123456789"></label>' +
        '<label class="field"><span>Bank</span><select id="sBank">' + GP.BANKS.map(function (b) {
          return '<option value="' + b.code + '">' + U.esc(b.name) + "</option>";
        }).join("") + "</select></label>" +
        '<div class="kv"><span>Name enquiry</span><b id="sEnq">Enter an account number</b></div>';
    }
    const to = document.getElementById("sTo");
    if (to && kind === "BANK") {
      to.oninput = U.debounce(function () {
        const bank = document.getElementById("sBank").value;
        const r = GP.identity.nameEnquiry(to.value, bank);
        setText("sEnq", r && r.name ? r.name : "Account not found");
      }, 350);
    }
    renderRoute();
  }

  function feeFor(kind, amount) {
    if (kind === "INTERNAL") return 0;
    if (kind === "EXTERNAL") return Math.max(0.5, amount * 0.004);
    return Math.max(50, amount * 0.006);
  }

  function quoteSend() {
    const from = acct((document.getElementById("sFrom") || {}).value);
    const kind = (document.getElementById("sDest") || {}).value || "INTERNAL";
    const amount = GP.parseAmount((document.getElementById("sAmount") || {}).value);
    if (!from) return;
    const fee = feeFor(kind, amount);
    setText("sFee", U.money(fee, from.currency));
    setText("sTotal", U.money(amount + fee, from.currency));
  }

  function renderRoute() {
    const host = document.getElementById("routePreview");
    if (!host) return;
    const kind = (document.getElementById("sDest") || {}).value || "INTERNAL";
    const from = acct((document.getElementById("sFrom") || {}).value);
    if (!from) { host.className = "empty"; host.textContent = "Choose a wallet."; return; }
    host.className = "";
    const route = kind === "INTERNAL"
      ? ["Global Pilgrim ledger", "Instant settlement", "Fee ₦0 / $0", "No approval required"]
      : kind === "EXTERNAL"
        ? ["Global Pilgrim custody (2100)", "Network broadcast", "Maker/checker approval", "On-chain confirmation required"]
        : ["Global Pilgrim custody (2100)", "NIP / SWIFT rail", "Maker/checker approval", "Beneficiary bank credit"];
    host.innerHTML = '<div class="route">' + route.map(function (r, i) {
      return '<div class="route-step"><span class="rs-n">' + (i + 1) + "</span><div><b>" + U.esc(r) + "</b></div></div>";
    }).join("") + '<div class="alert info mt1">Sending from <b>' + U.esc(from.currency) + "</b> wallet " + U.esc(from.no) + ".</div></div>";
  }

  /* ---------------------------------------------------------- */
  function renderReceive() {
    const el = document.getElementById("rWallet");
    if (!el) return;
    const cur = el.value;
    fillWalletSelect("rWallet", cur);
    paintReceive();
  }

  function paintReceive() {
    const a = acct((document.getElementById("rWallet") || {}).value);
    if (!a) return;
    const addr = a.addresses || GP.deriveAddresses(a.no, a.currency);
    setText("rAddr", addr.receive);
    setText("rNet", addr.network);
    setText("rSend", addr.send);
    setText("rStatus", addr.status + " · " + a.currency);
    const qr = document.getElementById("rQr");
    if (qr) qr.src = "https://api.qrserver.com/v1/create-qr-code/?size=170x170&data=" + encodeURIComponent(addr.receive);

    const book = document.getElementById("addrBook");
    if (book) {
      const list = walletsOf(me.id);
      book.innerHTML = list.map(function (x) {
        const ad = x.addresses || GP.deriveAddresses(x.no, x.currency);
        return '<div class="folder-item" onclick="GP.util.copy(\'' + ad.receive + '\')">' +
          '<div><div class="fi-name">' + U.esc(x.currency) + " · " + U.esc(x.no) + '</div>' +
          '<div class="fi-sub mono">' + U.esc(ad.receive) + "</div></div>" +
          '<div class="tiny muted">' + U.esc(ad.network) + "</div></div>";
      }).join("");
    }
  }

  /* ---------------------------------------------------------- */
  function renderConvert() {
    const fromEl = document.getElementById("cFrom");
    const toEl = document.getElementById("cTo");
    if (!fromEl || !toEl) return;
    const list = walletsOf(me.id);
    const opt = function (sel) {
      return list.map(function (a) {
        return '<option value="' + a.no + '">' + a.currency + " · " + U.money(a.balance, a.currency) + "</option>";
      }).join("");
    };
    const f = fromEl.value, t = toEl.value;
    fromEl.innerHTML = opt();
    toEl.innerHTML = opt();
    if (f) fromEl.value = f;
    if (t) toEl.value = t;
    if (list.length > 1 && fromEl.value === toEl.value) toEl.selectedIndex = 1;

    const board = document.getElementById("rateBoard");
    if (board) {
      const p = prices || GP.prices.fallback;
      board.innerHTML = ["BTC", "ETH", "USDT", "USDC", "TRX", "CELO", "PGC", "NGN"].map(function (c) {
        return '<div class="rate-row"><span>' + c + " / USD</span><b>" + U.money(p[c] || 0, "USD") + "</b></div>";
      }).join("");
    }
    quoteConvert();
  }

  function quoteConvert() {
    const a = acct((document.getElementById("cFrom") || {}).value);
    const b = acct((document.getElementById("cTo") || {}).value);
    const amt = GP.parseAmount((document.getElementById("cAmount") || {}).value);
    if (!a || !b) return;
    const p = prices || GP.prices.fallback;
    const ra = p[a.currency] != null ? p[a.currency] : 1;
    const rb = p[b.currency] != null ? p[b.currency] : 1;
    const rate = ra / rb;
    const fee = amt * 0.005;
    const out = Math.max(0, (amt - fee) * rate);
    setText("cRate", "1 " + a.currency + " = " + U.num(rate, 6) + " " + b.currency);
    setText("cFee", U.money(fee, a.currency));
    setText("cOut", U.money(out, b.currency));
  }

  /* ---------------------------------------------------------- */
  function renderLinks() {
    const grid = document.getElementById("linkGrid");
    if (grid) {
      grid.innerHTML = PROVIDERS.map(function (p) {
        const linked = links().filter(function (l) { return l.provider === p.id; }).length;
        return '<div class="link-card">' +
          '<div class="lc-name"><span class="lc-dot" style="background:' + p.tint + '"></span>' + U.esc(p.name) + "</div>" +
          '<div class="lc-url">' + U.esc(p.url) + "</div>" +
          '<div class="tiny ' + (linked ? "gold" : "muted") + '">' + (linked ? linked + " account linked" : "Not linked") + "</div>" +
          '<div class="row" style="gap:.3rem;margin-top:.2rem">' +
          '<button class="btn btn-xs btn-primary" onclick="GPWallet.linkProvider(\'' + p.id + '\')">Link</button>' +
          '<button class="btn btn-xs btn-ghost" onclick="window.open(\'' + p.url + '\',\'_blank\')">Open site</button>' +
          "</div></div>";
      }).join("");
    }

    const body = document.getElementById("linkBody");
    if (body) {
      const list = links().filter(function (l) { return isMaster || l.customerId === me.id; });
      setText("linkCount", list.length);
      body.innerHTML = list.length ? list.map(function (l) {
        const p = PROVIDERS.find(function (x) { return x.id === l.provider; }) || { name: l.provider, url: "#" };
        const c = GP.customer(l.customerId) || {};
        return "<tr>" +
          "<td><b>" + U.esc(p.name) + "</b></td>" +
          "<td>" + U.esc(c.name || "—") + "</td>" +
          '<td class="mono tiny">' + U.esc(l.label) + "</td>" +
          '<td class="mono">' + U.money(l.balance || 0, l.currency || "USD") + "</td>" +
          '<td><span class="badge ' + (l.status === "LINKED" ? "ok" : "warn") + '">' + U.esc(l.status) + "</span></td>" +
          '<td><div class="row" style="gap:.25rem">' +
          '<button class="btn btn-xs btn-ghost" onclick="GPWallet.openDouble(\'' + l.id + '\')">Double dashboard</button>' +
          (isMaster ? '<button class="btn btn-xs btn-gold" onclick="GPWallet.adjustLink(\'' + l.id + '\')">Credit / debit</button>' : "") +
          "</div></td></tr>";
      }).join("") : '<tr><td colspan="6"><div class="empty">No linked accounts yet. Link a venue above.</div></td></tr>';
    }
  }

  /* ---------------------------------------------------------- */
  function renderOwner() {
    const stats = document.getElementById("ownerStats");
    if (stats) {
      const all = S().accounts || [];
      stats.innerHTML = [
        stat("TOTAL WALLETS", all.length, "all customers"),
        stat("CUSTODY VALUE", U.money(totalUSD(all), "USD"), "marked to market"),
        stat("LINKED VENUES", links().length, "owner controlled"),
        stat("PENDING", (S().approvals || []).filter(function (a) { return a.status === "PENDING"; }).length, "awaiting approval")
      ].join("");
    }
    const body = document.getElementById("ownerBody");
    if (!body) return;
    const q = ((document.getElementById("owSearch") || {}).value || "").toLowerCase();
    let list = S().accounts || [];
    if (q) {
      list = list.filter(function (a) {
        const c = GP.customer(a.customerId) || {};
        const ad = a.addresses || {};
        return ((c.name || "") + a.no + a.currency + (ad.receive || "")).toLowerCase().indexOf(q) !== -1;
      });
    }
    body.innerHTML = list.slice(0, 80).map(function (a) {
      const c = GP.customer(a.customerId) || {};
      const ad = a.addresses || GP.deriveAddresses(a.no, a.currency);
      return "<tr>" +
        "<td>" + U.esc(c.name || "—") + '<div class="tiny muted">' + U.esc(c.gpNo || "") + "</div></td>" +
        '<td class="mono tiny">' + U.esc(a.no) + "</td>" +
        '<td><span class="badge gold">' + U.esc(a.currency) + "</span></td>" +
        '<td class="mono">' + U.money(a.balance, a.currency) + "</td>" +
        '<td class="mono tiny">' + U.esc(ad.receive) + "</td>" +
        '<td><div class="row" style="gap:.25rem">' +
        '<button class="btn btn-xs btn-ok" onclick="GPWallet.adjust(\'' + a.no + '\',\'credit\')">Credit</button>' +
        '<button class="btn btn-xs btn-danger" onclick="GPWallet.adjust(\'' + a.no + '\',\'debit\')">Debit</button>' +
        '<button class="btn btn-xs btn-ghost" onclick="GPWallet.quickSend(\'' + a.no + '\')">Send as</button>' +
        "</div></td></tr>";
    }).join("") || '<tr><td colspan="6"><div class="empty">No wallets match.</div></td></tr>';
  }

  /* ---------------------------------------------------------- */
  /* Actions                                                     */
  /* ---------------------------------------------------------- */
  function doSend() {
    const from = acct((document.getElementById("sFrom") || {}).value);
    const kind = (document.getElementById("sDest") || {}).value || "INTERNAL";
    const amount = GP.parseAmount((document.getElementById("sAmount") || {}).value);
    const memo = (document.getElementById("sMemo") || {}).value || "Wallet transfer";
    const to = (document.getElementById("sTo") || {}).value || "";
    if (!from) { U.toast("Choose a wallet", "warn"); return; }
    if (!(amount > 0)) { U.toast("Enter an amount", "warn"); return; }
    if (!to) { U.toast("Enter a destination", "warn"); return; }

    const fee = feeFor(kind, amount);
    try {
      if (kind === "INTERNAL") {
        let dest = GP.account(to);
        if (!dest) {
          const c = GP.customer(to) || (S().customers || []).find(function (x) { return x.gpNo === to; });
          if (c) dest = GP.accountsOf(c.id).find(function (a) { return a.currency === from.currency; }) || GP.accountsOf(c.id)[0];
        }
        if (!dest) { U.toast("Recipient not found", "err"); return; }
        const tx = GP.transfer({
          from: from.no, to: dest.no, amount: amount, currency: from.currency,
          type: "WALLET_SEND", channel: "GLOBAL_PILGRIM", narration: memo, actor: me.name
        });
        if (fee > 0) GP.transfer({ from: from.no, to: "4000", amount: fee, currency: from.currency, type: "FEE", channel: "WALLET", narration: "Wallet fee " + tx.ref, actor: me.name });
        GP.notify(dest.customerId, "Wallet credit", U.money(amount, from.currency) + " received · " + memo, "credit");
        GP.audit("WALLET_SEND", tx.ref + " · " + from.currency + " " + amount + " → " + dest.no, me.name);
        U.toast("Sent · " + tx.ref, "ok");
        receipt(tx, dest);
      } else {
        /* External: hold funds in 2100 and raise a maker/checker approval */
        const bank = kind === "BANK" ? (document.getElementById("sBank") || {}).value : null;
        const net = kind === "EXTERNAL" ? (document.getElementById("sNet") || {}).value : null;
        const enq = kind === "BANK" ? GP.identity.nameEnquiry(to, bank) : null;

        from.available = U.round(from.available - amount - fee, 8);
        from.balance = U.round(from.balance - amount - fee, 8);

        const tx = {
          id: U.uid("TX"), ref: U.ref(), ts: U.now(), type: kind === "BANK" ? "WALLET_BANK" : "WALLET_EXTERNAL",
          from: from.no, to: null, amount: amount, currency: from.currency,
          narration: memo, status: "PENDING", channel: kind === "BANK" ? "NIP" : "CRYPTO",
          actor: me.name, meta: { destination: to, bank: bank, network: net, fee: fee, beneficiary: enq ? enq.name : null }
        };
        S().transactions.unshift(tx);
        GP.ledger.post("Wallet external send " + tx.ref, [
          { account: from.no, dr: amount + fee, cr: 0 },
          { account: "2100", dr: 0, cr: amount + fee }
        ], { txId: tx.id });
        GP.approval.create(kind === "BANK" ? "BANK_PAYOUT" : "CRYPTO_SEND", {
          txId: tx.id, ref: tx.ref, amount: amount, currency: from.currency, fee: fee,
          destination: to, bank: bank, network: net, beneficiary: enq ? enq.name : null
        }, me.name);
        GP.save(true);
        GP.audit("WALLET_EXTERNAL_REQUEST", tx.ref + " · " + to, me.name);
        U.toast("Submitted for approval · " + tx.ref, "ok");
        receipt(tx, null);
      }
      renderAll();
    } catch (e) {
      U.toast(e.message || "Transfer failed", "err");
    }
  }

  function receipt(tx, dest) {
    const html = GP.receiptHTML(tx, {
      receiver: dest ? (GP.customer(dest.customerId) || {}).name : (tx.meta && tx.meta.beneficiary) || tx.meta && tx.meta.destination,
      bank: tx.meta && tx.meta.bank ? GP.bankName(tx.meta.bank) : undefined
    });
    GP.modal.html("Transfer receipt", html,
      '<button class="btn btn-sm btn-primary" onclick="GP.printNode(document.querySelector(\'#gp-dyn-modal .receipt\').outerHTML)">Print</button>' +
      '<button class="btn btn-sm btn-ghost" onclick="GP.modal.close(\'gp-dyn-modal\')">Close</button>');
  }

  function doConvert() {
    const a = acct((document.getElementById("cFrom") || {}).value);
    const b = acct((document.getElementById("cTo") || {}).value);
    const amt = GP.parseAmount((document.getElementById("cAmount") || {}).value);
    if (!a || !b) { U.toast("Choose wallets", "warn"); return; }
    if (a.no === b.no) { U.toast("Choose two different wallets", "warn"); return; }
    if (!(amt > 0)) { U.toast("Enter an amount", "warn"); return; }
    if (a.available < amt) { U.toast("Insufficient balance", "err"); return; }

    const p = prices || GP.prices.fallback;
    const ra = p[a.currency] != null ? p[a.currency] : 1;
    const rb = p[b.currency] != null ? p[b.currency] : 1;
    const fee = U.round(amt * 0.005, 8);
    const out = U.round((amt - fee) * (ra / rb), 8);
    const usdAmt = amt * ra, usdOut = out * rb, usdFee = usdAmt - usdOut;

    try {
      a.available = U.round(a.available - amt, 8);
      a.balance = U.round(a.balance - amt, 8);
      b.available = U.round(b.available + out, 8);
      b.balance = U.round(b.balance + out, 8);

      const tx = {
        id: U.uid("TX"), ref: U.ref(), ts: U.now(), type: "CONVERT",
        from: a.no, to: b.no, amount: amt, currency: a.currency,
        narration: "Convert " + a.currency + " → " + b.currency + " @ " + U.num(ra / rb, 6),
        status: "SUCCESS", channel: "WALLET", actor: me.name,
        meta: { toCurrency: b.currency, out: out, rate: ra / rb, fee: fee }
      };
      S().transactions.unshift(tx);
      GP.ledger.post("Convert " + tx.ref, [
        { account: a.no, dr: U.round(usdAmt, 2), cr: 0 },
        { account: b.no, dr: 0, cr: U.round(usdOut, 2) },
        { account: "4000", dr: 0, cr: U.round(usdFee, 2) }
      ], { txId: tx.id });
      GP.save(true);
      GP.audit("WALLET_CONVERT", tx.ref + " · " + amt + " " + a.currency + " → " + out + " " + b.currency, me.name);
      U.toast("Converted · " + U.money(out, b.currency), "ok");
      renderAll();
    } catch (e) {
      U.toast(e.message || "Conversion failed", "err");
    }
  }

  /* ---------------------------------------------------------- */
  W.quickSend = function (no) {
    W.go("w-send");
    const f = document.getElementById("sFrom");
    if (f) f.value = no;
    renderDestFields();
    quoteSend();
  };
  W.quickReceive = function (no) {
    W.go("w-receive");
    const r = document.getElementById("rWallet");
    if (r) r.value = no;
    paintReceive();
  };
  W.quickConvert = function (no) {
    W.go("w-convert");
    const f = document.getElementById("cFrom");
    if (f) f.value = no;
    quoteConvert();
  };

  W.go = function (tabId) {
    document.querySelectorAll("#walTabs .tab").forEach(function (t) {
      t.classList.toggle("active", t.getAttribute("data-tab") === tabId);
    });
    document.querySelectorAll(".panel").forEach(function (p) {
      p.classList.toggle("active", p.id === tabId);
    });
  };

  /* ---------------------------------------------------------- */
  W.linkProvider = function (id) {
    const p = PROVIDERS.find(function (x) { return x.id === id; });
    if (!p) return;
    GP.modal.html("Link " + U.esc(p.name),
      '<p class="muted">Link this venue to your Global Pilgrim master account. The owner will see a mirrored dashboard and can credit, debit, transfer and exchange on it.</p>' +
      '<label class="field"><span>Account label</span><input id="lkLabel" placeholder="e.g. Prime Main"></label>' +
      '<label class="field"><span>API key</span><input id="lkKey" placeholder="Paste API key"></label>' +
      '<label class="field"><span>API secret</span><input id="lkSecret" type="password" placeholder="Paste API secret"></label>' +
      '<label class="field"><span>Base currency</span><select id="lkCur">' +
      ["USD", "USDT", "BTC", "ETH", "NGN"].map(function (c) { return '<option>' + c + "</option>"; }).join("") +
      "</select></label>" +
      '<div class="alert warn">Credentials are stored only in this browser vault and masked after saving. Live order routing requires a signed server-side adapter — until one is connected the link is read-only.</div>',
      '<button class="btn btn-sm btn-gold" onclick="GPWallet.saveLink(\'' + id + '\')">Save link</button>' +
      '<button class="btn btn-sm btn-ghost" onclick="GP.modal.close(\'gp-dyn-modal\')">Cancel</button>');
  };

  W.saveLink = function (providerId) {
    const label = (document.getElementById("lkLabel") || {}).value || "Main";
    const key = (document.getElementById("lkKey") || {}).value || "";
    const secret = (document.getElementById("lkSecret") || {}).value || "";
    const cur = (document.getElementById("lkCur") || {}).value || "USD";
    if (!key) { U.toast("API key required", "warn"); return; }
    links().push({
      id: "LNK-" + U.uid().slice(0, 8),
      provider: providerId,
      label: label,
      customerId: "CUS-0001",
      currency: cur,
      balance: 0,
      keyMask: "••••" + String(key).slice(-4),
      secretMask: secret ? "••••" + String(secret).slice(-4) : "",
      status: "LINKED",
      createdAt: U.now()
    });
    GP.save(true);
    GP.audit("WALLET_LINK", providerId + " · " + label, me.name);
    GP.modal.close("gp-dyn-modal");
    renderLinks();
    U.toast("Venue linked", "ok");
  };

  W.openDouble = function (id) {
    const l = links().find(function (x) { return x.id === id; });
    if (!l) return;
    const p = PROVIDERS.find(function (x) { return x.id === l.provider; }) || { name: l.provider, url: "#" };
    GP.modal.html(p.name + " · double dashboard",
      '<div class="grid g3 mb2">' +
      '<div class="stat"><div class="stat-l">BALANCE</div><div class="stat-v">' + U.money(l.balance || 0, l.currency) + '</div><div class="stat-s">mirrored</div></div>' +
      '<div class="stat"><div class="stat-l">API KEY</div><div class="stat-v mono" style="font-size:.9rem">' + U.esc(l.keyMask) + '</div><div class="stat-s">masked</div></div>' +
      '<div class="stat"><div class="stat-l">STATUS</div><div class="stat-v">' + U.esc(l.status) + '</div><div class="stat-s">owner linked</div></div>' +
      "</div>" +
      '<div class="alert info">This mirror is controlled from your Global Pilgrim master account. Opening the venue itself shows the original dashboard — both run on the same network.</div>' +
      '<div class="row mt1" style="gap:.4rem"><button class="btn btn-sm btn-primary" onclick="window.open(\'' + p.url + '\',\'_blank\')">Open ' + U.esc(p.name) + "</button>" +
      '<button class="btn btn-sm btn-ghost" onclick="GPWallet.adjustLink(\'' + l.id + '\')">Credit / debit mirror</button></div>',
      '<button class="btn btn-sm btn-ghost" onclick="GP.modal.close(\'gp-dyn-modal\')">Close</button>', true);
  };

  W.adjustLink = function (id) {
    const l = links().find(function (x) { return x.id === id; });
    if (!l) return;
    GP.modal.html("Adjust " + U.esc(l.label),
      '<label class="field"><span>Amount</span><input id="alAmt" type="number" step="0.01" placeholder="0.00"></label>' +
      '<label class="field"><span>Direction</span><select id="alDir"><option value="credit">Credit</option><option value="debit">Debit</option></select></label>' +
      '<label class="field"><span>Note</span><input id="alNote" placeholder="Reason"></label>',
      '<button class="btn btn-sm btn-gold" onclick="GPWallet.doAdjustLink(\'' + l.id + '\')">Apply</button>' +
      '<button class="btn btn-sm btn-ghost" onclick="GP.modal.close(\'gp-dyn-modal\')">Cancel</button>');
  };

  W.doAdjustLink = function (id) {
    const l = links().find(function (x) { return x.id === id; });
    const amt = GP.parseAmount((document.getElementById("alAmt") || {}).value);
    const dir = (document.getElementById("alDir") || {}).value;
    const note = (document.getElementById("alNote") || {}).value || "";
    if (!l || !(amt > 0)) { U.toast("Enter an amount", "warn"); return; }
    l.balance = U.round(Number(l.balance || 0) + (dir === "credit" ? amt : -amt), 2);
    GP.audit("WALLET_LINK_ADJUST", l.provider + " " + dir + " " + amt + " · " + note, me.name);
    GP.save(true);
    GP.modal.close("gp-dyn-modal");
    renderLinks();
    U.toast("Mirror " + dir + "ed", "ok");
  };

  /* Master credit / debit on any wallet */
  W.adjust = function (no, dir) {
    const a = acct(no);
    if (!a) return;
    GP.modal.html((dir === "credit" ? "Credit " : "Debit ") + U.esc(a.currency) + " wallet",
      '<div class="kv"><span>Account</span><b class="mono">' + U.esc(a.no) + "</b></div>" +
      '<div class="kv"><span>Holder</span><b>' + U.esc((GP.customer(a.customerId) || {}).name || "—") + "</b></div>" +
      '<div class="kv"><span>Balance</span><b>' + U.money(a.balance, a.currency) + "</b></div>" +
      '<label class="field mt1"><span>Amount</span><input id="adAmt" type="number" step="0.01" placeholder="0.00"></label>' +
      '<label class="field"><span>Reason</span><input id="adNote" placeholder="Reason for adjustment"></label>',
      '<button class="btn btn-sm btn-gold" onclick="GPWallet.doAdjust(\'' + no + '\',\'' + dir + '\')">Apply</button>' +
      '<button class="btn btn-sm btn-ghost" onclick="GP.modal.close(\'gp-dyn-modal\')">Cancel</button>');
  };

  W.doAdjust = function (no, dir) {
    const a = acct(no);
    const amt = GP.parseAmount((document.getElementById("adAmt") || {}).value);
    const note = (document.getElementById("adNote") || {}).value || "Master adjustment";
    if (!a || !(amt > 0)) { U.toast("Enter an amount", "warn"); return; }
    if (dir === "debit" && a.available < amt) { U.toast("Insufficient balance", "err"); return; }
    try {
      const tx = GP.transfer({
        from: dir === "credit" ? "3000" : a.no,
        to: dir === "credit" ? a.no : "5100",
        amount: amt, currency: a.currency, type: "ADJUSTMENT", channel: "MASTER",
        narration: note, actor: me.name, force: true
      });
      GP.notify(a.customerId, "Wallet " + dir, U.money(amt, a.currency) + " " + dir + "ed · " + note, dir === "credit" ? "credit" : "debit");
      GP.audit("WALLET_ADJUST", tx.ref + " · " + dir + " " + amt + " " + a.currency + " · " + no, me.name);
      GP.modal.close("gp-dyn-modal");
      renderAll();
      U.toast("Wallet " + dir + "ed", "ok");
    } catch (e) { U.toast(e.message, "err"); }
  };

  /* ---------------------------------------------------------- */
  function bindUI() {
    const dest = document.getElementById("sDest");
    if (dest) dest.onchange = renderDestFields;
    const from = document.getElementById("sFrom");
    if (from) from.onchange = quoteSend;
    const amt = document.getElementById("sAmount");
    if (amt) amt.oninput = quoteSend;
    const send = document.getElementById("btnSend");
    if (send) send.onclick = doSend;

    const rw = document.getElementById("rWallet");
    if (rw) rw.onchange = paintReceive;
    const ca = document.getElementById("btnCopyAddr");
    if (ca) ca.onclick = function () { U.copy(document.getElementById("rAddr").textContent); };
    const cs = document.getElementById("btnCopySend");
    if (cs) cs.onclick = function () { U.copy(document.getElementById("rSend").textContent); };

    ["cFrom", "cTo"].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.onchange = quoteConvert;
    });
    const camt = document.getElementById("cAmount");
    if (camt) camt.oninput = quoteConvert;
    const bc = document.getElementById("btnConvert");
    if (bc) bc.onclick = doConvert;

    const ow = document.getElementById("owSearch");
    if (ow) ow.oninput = U.debounce(renderOwner, 200);
  }

  document.addEventListener("DOMContentLoaded", function () {
    if (document.getElementById("walTabs")) W.boot();
  });
})(window);
