/* =====================================================================
   GLOBAL PILGRIM — MASTER ADMIN CONTROL CENTRE
   Pure client-side. Master-only. Every action posts to the double-entry
   ledger and is written to the immutable audit trail.
   ===================================================================== */
(function (global) {
  "use strict";

  var GP = global.GP;
  var U = GP.util;
  var ADM = (global.GPAdmin = {});

  var ME = null;
  var isMaster = false;

  function $(id) { return document.getElementById(id); }
  function val(id) { var e = $(id); return e ? String(e.value || "").trim() : ""; }
  function esc(s) { return U.esc(s); }

  /* ------------------------------------------------------------------
     BOOT
     ------------------------------------------------------------------ */
  ADM.boot = async function () {
    await GP.init();
    ME = GP.getSession();
    isMaster = !!(ME && ME.role === "master");

    if (!isMaster) {
      document.body.innerHTML =
        '<div class="wrap-narrow" style="padding:4rem 1.5rem;text-align:center">' +
        '<div class="brand-mark" style="margin:0 auto 1.2rem">GP</div>' +
        '<h1 class="page-title">Master access only</h1>' +
        '<p class="muted">This command centre is restricted to the owner of Global Pilgrim. ' +
        'Sign in on the master cover page with Google authentication and your authenticator code.</p>' +
        '<a class="btn btn-gold" href="index.html">Go to master login</a></div>';
      return;
    }

    GP.shell.mount("admin.html", "Master Control Centre", "Global Pilgrim Market Server");
    wireTabs();
    renderAll();
    setInterval(function () { renderLive(); }, 5000);
  };

  function wireTabs() {
    document.querySelectorAll("#admTabs .tab").forEach(function (t) {
      t.addEventListener("click", function () { ADM.go(t.getAttribute("data-tab")); });
    });
    var cs = $("custSearch");
    if (cs) cs.addEventListener("input", U.debounce(function () { renderCustomers(); }, 180));
    var af = $("aprFilter");
    if (af) af.addEventListener("change", renderApprovals);
  }

  ADM.go = function (id) {
    document.querySelectorAll("#admTabs .tab").forEach(function (t) {
      t.classList.toggle("active", t.getAttribute("data-tab") === id);
    });
    document.querySelectorAll(".panel").forEach(function (p) { p.classList.remove("active"); });
    var p = $(id);
    if (p) p.classList.add("active");
    if (id === "a-integrations") renderIntegrations();
    if (id === "a-accounts") renderAccounts();
    if (id === "a-messages") renderMessages();
    if (id === "a-rails") renderRails();
    if (id === "a-audit") renderAudit();
    if (id === "a-certificates") renderCertificates();
    if (id === "a-approvals") renderApprovals();
  };

  function renderAll() {
    renderHero();
    renderKPIs();
    renderLive();
    renderSections();
    renderPending();
    renderTrialBalance();
    renderApprovals();
    renderCustomers();
    renderAccounts();
    renderMessages();
    renderRails();
    renderIntegrations();
    renderAudit();
    renderCertificates();
    fillSelects();
  }

  /* ------------------------------------------------------------------
     OVERVIEW
     ------------------------------------------------------------------ */
  function renderHero() {
    var totalNGN = 0, totalUSD = 0, accounts = GP.state.accounts || [];
    accounts.forEach(function (a) {
      if (a.currency === "NGN") totalNGN += Number(a.balance || 0);
      if (a.currency === "USD") totalUSD += Number(a.balance || 0);
    });
    var html =
      '<div class="balance-hero">' +
      '<div class="bh-l">' +
      '<div class="bh-lbl">Consolidated customer deposits</div>' +
      '<div class="bh-val">' + U.money(totalNGN, "NGN") + "</div>" +
      '<div class="bh-sub">' + U.money(totalUSD, "USD") + " held in USD sub-wallets · " +
      accounts.length + " accounts across " + (GP.state.customers || []).length + " customers</div>" +
      '<div class="bh-chips"><span class="bh-chip">Master: ' + esc(GP.OWNER.name) + "</span>" +
      '<span class="bh-chip">GP No ' + esc(GP.OWNER.gpNo) + "</span>" +
      '<span class="bh-chip">' + (GP.state.settings.safetyMode ? "Safety mode ON" : "Live mode") + "</span></div>" +
      "</div>" +
      '<div class="bh-r">' +
      '<div class="bh-lbl">Pending approvals</div>' +
      '<div class="bh-val">' + GP.approval.pending().length + "</div>" +
      '<div class="bh-sub">Every payment, whatever the API, waits here first</div>' +
      '<div class="row mt1" style="gap:.5rem">' +
      '<button class="btn btn-sm btn-gold" onclick="GPAdmin.go(\'a-approvals\')">Review queue</button>' +
      '<button class="btn btn-sm btn-ghost" onclick="GPAdmin.go(\'a-integrations\')">Integrations</button>' +
      "</div></div></div>";
    $("masterHero").innerHTML = html;
  }

  function renderKPIs() {
    var txs = GP.state.transactions || [];
    var inflow = 0, outflow = 0;
    txs.forEach(function (t) {
      if (t.status !== "SUCCESS") return;
      if (String(t.from || "").indexOf("1000") === 0) return;
      if (t.to && GP.account(t.to)) inflow += Number(t.amount || 0);
      if (t.from && GP.account(t.from)) outflow += Number(t.amount || 0);
    });
    var kpis = [
      { lbl: "Customers", v: (GP.state.customers || []).length, s: "registered identities" },
      { lbl: "Accounts", v: (GP.state.accounts || []).length, s: "each with wallet + send/receive address" },
      { lbl: "Transaction volume", v: U.money(totalVolume(), "NGN"), s: "all rails, all sections" },
      { lbl: "Awaiting approval", v: (GP.state.approvals || []).filter(function (a) { return a.status === "PENDING"; }).length, s: "maker / checker queue" }
    ];
    $("kpiGrid").innerHTML = kpis.map(function (x) {
      return '<div class="stat"><div class="k">' + esc(x.lbl) + "</div>" +
        '<div class="v">' + esc(String(x.v)) + "</div>" +
        '<div class="d">' + esc(x.s) + "</div></div>";
    }).join("");
  }

  function totalVolume() {
    var n = 0;
    (GP.state.transactions || []).forEach(function (t) {
      if (t.status === "SUCCESS" && t.currency === "NGN") n += Number(t.amount || 0);
    });
    return n;
  }

  function renderLive() {
    var rows = GP.presence.all();
    var body = $("presenceBody");
    if (!body) return;
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="6" class="muted center">No sessions recorded yet.</td></tr>';
      return;
    }
    body.innerHTML = rows.slice(0, 20).map(function (p) {
      var loc = [p.city, p.country].filter(Boolean).join(", ") || "—";
      return "<tr><td><b>" + esc(p.name) + "</b></td>" +
        '<td><span class="badge ' + (p.role === "master" ? "gold" : "info") + '">' + esc(p.role) + "</span></td>" +
        "<td>" + esc((p.device || "—") + " · " + (p.type || "")) + "</td>" +
        "<td>" + esc(p.connection || "—") + "</td>" +
        "<td>" + esc(location) + "</td>" +
        '<td class="tiny muted">' + esc(U.fmtDate(p.ts)) + "</td></tr>";
    }).join("");
  }

  function renderSections() {
    var s = GP.state;
    var rows = [
      { n: "A · Global Pilgrim Bank", d: (GP.state.accounts || []).length + " accounts · " + (GP.state.transactions || []).length + " transactions", ok: true },
      { n: "B · Global Pilgrim Trading", d: (GP.state.trading.positions || []).length + " open · " + U.money(GP.state.trading.profit || 0, "USD") + " profit", ok: true },
      { n: "C · Global Pilgrim Mining", d: (GP.state.mining.wallets || []).length + " wallets · " + U.money(GP.state.mining.totalCredited || 0, "USD") + " credited", ok: true },
      { n: "D · Global Pilgrim Wallet", d: (GP.state.wallets || []).length + " multi-chain wallets", ok: true },
      { n: "E · Pilgrim Engine Blockchain", d: (GP.state.chain ? (GP.state.chain.blocks || []).length : 0) + " blocks · PGC", ok: true },
      { n: "F · Global Pilgrim Network", d: (GP.state.projects || []).length + " baby centrals registered", ok: true },
      { n: "G · Customer Portal", d: "detachable · API/IP linkage only", ok: true }
    ];
    $("sectionHealth").innerHTML = rows.map(function (r) {
      return '<div class="list-item"><div><b>' + esc(r.n) + '</b><div class="tiny muted">' + esc(r.d) + "</div></div>" +
        '<span class="badge ok">online</span></div>';
    }).join("");
  }

  function renderPending() {
    var list = GP.approval.pending().slice(0, 8);
    var body = $("pendBody");
    if (!body) return;
    if (!list.length) { body.innerHTML = '<tr><td colspan="5" class="muted center">Nothing waiting. All payments settled.</td></tr>'; return; }
    body.innerHTML = list.map(function (a) {
      var p = a.payload || {};
      return "<tr><td class=\"tiny\">" + esc(U.fmtDate(a.ts)) + "</td>" +
        '<td><span class="badge warn">' + esc(a.kind) + "</span></td>" +
        "<td>" + esc(p.receiverName || p.destination || p.to || "—") + "</td>" +
        '<td class="num">' + esc(U.money(p.amount || 0, p.currency || "NGN")) + "</td>" +
        "<td>" + esc(a.status) + "</td></tr>";
    }).join("");
  }

  function renderTrialBalance() {
    var tb = GP.ledger.trialBalance();
    var dr = 0, cr = 0;
    tb.forEach(function (r) { dr += r.dr; cr += r.cr; });
    $("tbState").textContent = U.round(dr, 2) === U.round(cr, 2) ? "balanced" : "OUT OF BALANCE";
    $("tbState").className = "badge " + (U.round(dr, 2) === U.round(cr, 2) ? "ok" : "bad");
    $("tbBody").innerHTML = tb.map(function (r) {
      var coa = GP.COA.find(function (c) { return c.code === r.account; });
      return "<tr><td class=\"mono\">" + esc(r.account) + "</td><td>" + esc(coa ? coa.name : "Customer / account") + "</td>" +
        '<td class="num">' + esc(U.num(r.dr)) + '</td><td class="num">' + esc(U.num(r.cr)) + "</td></tr>";
    }).join("") +
      '<tr><td></td><td><b>Total</b></td><td class="num"><b>' + U.num(dr) + '</b></td><td class="num"><b>' + U.num(cr) + "</b></td></tr>";
  }

  /* ------------------------------------------------------------------
     APPROVALS
     ------------------------------------------------------------------ */
  function renderApprovals() {
    var f = val("aprFilter") || "PENDING";
    var list = (GP.state.approvals || []).filter(function (a) {
      return f === "ALL" ? true : a.status === f;
    });
    $("aprCount").textContent = GP.approval.pending().length;
    var host = $("aprList");
    if (!host) return;
    if (!list.length) { $("aprList").innerHTML = '<div class="empty">No ' + esc(f.toLowerCase()) + " approvals.</div>"; return; }
    host.innerHTML = list.slice(0, 40).map(function (a) {
      var p = a.payload || {};
      var btns = a.status === "PENDING"
        ? '<div class="row mt1" style="gap:.5rem">' +
          '<button class="btn btn-sm btn-ok" onclick="GPAdmin.decide(\'' + a.id + '\',\'APPROVED\')">Approve &amp; release</button>' +
          '<button class="btn btn-sm btn-danger" onclick="GPAdmin.decide(\'' + a.id + '\',\'REJECTED\')">Reject &amp; reverse</button></div>'
        : '<div class="tiny muted mt1">' + esc(a.status) + " by " + esc(a.decidedBy || "—") + " · " + esc(U.fmtDate(a.decidedAt)) + "</div>";
      return '<div class="card" style="padding:1rem">' +
        '<div class="row-between"><span class="badge ' + (a.status === "PENDING" ? "warn" : a.status === "APPROVED" ? "ok" : "bad") + '">' + esc(a.kind) + "</span>" +
        '<span class="tiny muted mono">' + esc(a.id) + "</span></div>" +
        '<div style="font-size:1.35rem;font-weight:700;margin:.55rem 0 .2rem">' + esc(U.money(p.amount || 0, p.currency || "NGN")) + "</div>" +
        '<div class="tiny muted">' + esc(p.receiverName || p.customerName || "—") + " · " + esc(p.rail || p.channel || "") + "</div>" +
        '<div class="tiny muted">' + esc(p.destination || p.to || "") + (p.bank ? " · " + esc(p.bank) : "") + "</div>" +
        '<div class="tiny muted mt1">' + esc(p.narration || "") + "</div>" +
        '<div class="tiny muted mt1">Requested by ' + esc(a.requestedBy) + " · " + esc(U.fmtDate(a.ts)) + "</div>" +
        btns + "</div>";
    }).join("");
  }

  ADM.decide = function (id, decision) {
    if (!isMaster) return U.toast("Master only", "err");
    var a = (GP.state.approvals || []).find(function (x) { return x.id === id; });
    if (!a) return;
    if (a.status !== "PENDING") return U.toast("This item was already " + a.status.toLowerCase(), "warn");
    var p = a.payload || {};
    try {
      if (decision === "APPROVED") {
        if (a.kind === "DEPOSIT" || a.kind === "CARD_DEPOSIT" || a.kind === "REMITTANCE") {
          var dest = GP.account(p.to || p.destination);
          if (!dest) throw new Error("Destination account not found");
          GP.transfer({
            from: "1000", to: dest.no, amount: p.amount, currency: dest.currency,
            type: "DEPOSIT", channel: "ADMIN", narration: p.narration || (a.kind + " approved"),
            actor: GP.OWNER.name, force: true, ref: p.ref
          });
          GP.notify(p.customerId, "Deposit approved", U.money(p.amount, dest.currency) + " credited to " + dest.no + ".", "ok");
        } else if (a.kind === "TRADING_CAPITAL") {
          GP.state.trading.capital = U.round(Number(GP.state.trading.capital || 0) + Number(p.amount), 2);
          GP.ledger.post("Trading capital funding " + a.id, [
            { account: "1000", dr: p.amount, cr: 0 },
            { account: "4100", dr: 0, cr: p.amount }
          ], { approval: a.id });
          GP.notify(p.customerId, "Trading capital credited", U.money(p.amount, "USD") + " added to your trading capital.", "ok");
        } else {
          GP.ledger.post("Approved payout " + a.id, [
            { account: "2100", dr: p.amount, cr: 0 },
            { account: "5100", dr: 0, cr: p.amount }
          ], { approval: a.id });
          var tx = (GP.state.transactions || []).find(function (t) { return t.ref === p.ref; });
          if (tx) { tx.status = "SUCCESS"; tx.approvedBy = GP.OWNER.name; }
          GP.notify(p.customerId, "Payment approved", "Your " + (p.rail || "payment") + " of " + U.money(p.amount, p.currency) + " has been released.", "ok");
        }
      } else {
        var acct = GP.account(p.from);
        if (acct) {
          acct.balance = U.round(Number(acct.balance) + Number(p.amount), 8);
          acct.available = U.round(Number(acct.available) + Number(p.amount), 8);
          GP.ledger.post("Rejected payout reversal " + a.id, [
            { account: "2100", dr: 0, cr: p.amount },
            { account: acct.no, dr: p.amount, cr: 0 }
          ], { approval: a.id });
        }
        var tx2 = (GP.state.transactions || []).find(function (t) { return t.ref === p.ref; });
        if (tx2) tx2.status = "REJECTED";
        GP.notify(p.customerId, "Payment rejected", "Your payment of " + U.money(p.amount, p.currency) + " was rejected and reversed.", "bad");
      }
      GP.approval.decide(id, decision, decision === "APPROVED" ? "Released by owner" : "Rejected by owner");
      GP.audit("APPROVAL_" + decision, a.kind + " " + a.id + " — " + U.money(p.amount, p.currency), GP.OWNER.name);
      U.toast("Payment " + decision.toLowerCase(), decision === "APPROVED" ? "ok" : "warn");
      renderAll();
    } catch (e) { U.toast(e.message, "err"); }
  };

  /* ------------------------------------------------------------------
     CUSTOMERS
     ------------------------------------------------------------------ */
  function renderCustomers() {
    var q = val("custSearch").toLowerCase();
    var list = (GP.state.customers || []).filter(function (c) {
      if (!q) return true;
      return [c.name, c.email, c.phone, c.gpNo, c.id].join(" ").toLowerCase().indexOf(q) !== -1;
    });
    var body = $("custBody");
    if (!body) return;
    if (!list.length) { body.innerHTML = '<tr><td colspan="8" class="muted center">No customers yet.</td></tr>'; return; }
    body.innerHTML = list.map(function (c) {
      var accts = GP.accountsOf(c.id);
      var ngn = accts.find(function (a) { return a.currency === "NGN"; }) || { balance: 0 };
      var usd = accts.find(function (a) { return a.currency === "USD"; }) || { balance: 0 };
      return "<tr><td class=\"mono\">" + esc(c.gpNo) + "</td>" +
        "<td><b>" + esc(c.name) + "</b>" + (c.owner ? ' <span class="badge gold">owner</span>' : "") + "</td>" +
        '<td class="tiny">' + esc(c.email) + "<br>" + esc(c.phone) + "</td>" +
        '<td><span class="badge ' + (c.kyc === "APPROVED" ? "ok" : "warn") + '">' + esc(c.kyc || "PENDING") + "</span></td>" +
        '<td class="num">' + esc(U.money(ngn.balance, "NGN")) + "</td>" +
        '<td class="num">' + esc(U.money(usd.balance, "USD")) + "</td>" +
        '<td><span class="badge ' + (c.status === "FROZEN" ? "bad" : "ok") + '">' + esc(c.status) + "</span></td>" +
        '<td class="nowrap">' +
        '<button class="btn btn-xs btn-ok" onclick="GPAdmin.credit(\'' + c.id + '\')">Credit</button> ' +
        '<button class="btn btn-xs btn-danger" onclick="GPAdmin.debit(\'' + c.id + '\')">Debit</button> ' +
        '<button class="btn btn-xs btn-ghost" onclick="GPAdmin.toggleFreeze(\'' + c.id + '\')">' + (c.status === "FROZEN" ? "Unfreeze" : "Freeze") + "</button> " +
        '<button class="btn btn-xs btn-ghost" onclick="GPAdmin.viewCustomer(\'' + c.id + '\')">View</button>' +
        "</td></tr>";
    }).join("");
  }

  ADM.viewCustomer = function (id) {
    var c = GP.customer(id);
    if (!c) return;
    var accts = GP.accountsOf(id);
    var body =
      '<div class="kv-list">' +
      kv("Name", c.name) + kv("GP number", c.gpNo) + kv("Email", c.email) + kv("Phone", c.phone) +
      kv("BVN", c.bvn ? U.mask(c.bvn, 4) : "—") + kv("NIN", c.nin ? U.mask(c.nin, 4) : "—") +
      kv("KYC", c.kyc || "PENDING") + kv("Status", c.status) + kv("Created", U.fmtDate(c.createdAt)) +
      "</div><h4 style=\"margin:1rem 0 .5rem\">Accounts &amp; wallets</h4>" +
      '<div class="table-wrap"><table><thead><tr><th>Account</th><th>Currency</th><th class="num">Balance</th><th>Receive address</th></tr></thead><tbody>' +
      accts.map(function (a) {
        return "<tr><td class=\"mono\">" + esc(a.no) + "</td><td>" + esc(a.currency) + '</td><td class="num">' +
          esc(U.money(a.balance, a.currency)) + '</td><td class="mono tiny">' + esc((a.receiveAddress || a.addresses && a.addresses.receive) || "—") + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    GP.modal.html("Customer — " + c.name, body,
      '<button class="btn btn-ghost btn-sm" onclick="GP.modal.close(\'gp-dyn-modal\')">Close</button>');
  };

  function kv(k, v) { return '<div class="kv"><span>' + esc(k) + "</span><b>" + esc(v == null ? "—" : v) + "</b></div>"; }

  ADM.credit = function (id) { adjust(id, "CREDIT"); };
  ADM.debit = function (id) { adjust(id, "DEBIT"); };

  function adjust(customerId, dir) {
    if (!isMaster) return U.toast("Master only", "err");
    var c = GP.customer(customerId);
    if (!c) return;
    var accts = GP.accountsOf(customerId);
    var body =
      '<div class="alert info tiny mb2">' + (dir === "CREDIT" ? "Credit" : "Debit") + " <b>" + esc(c.name) + "</b>. " +
      (dir === "CREDIT" ? "Posted against 1000 Cash and credited to the customer deposit liability." :
        "Removed from the customer and posted back to 1000 Cash.") + "</div>" +
      '<div class="field"><label>Account</label><select id="adjAcct">' +
      accts.map(function (a) {
        return '<option value="' + a.no + '">' + a.currency + " — " + a.no + " (" + U.money(a.balance, a.currency) + ")</option>";
      }).join("") + "</select></div>" +
      '<div class="field"><label>Amount</label><input id="adjAmt" inputmode="decimal" placeholder="0.00"></div>' +
      '<div class="field"><label>Reason / narration</label><input id="adjNote" placeholder="Administrative adjustment"></div>';
    GP.modal.html(dir === "CREDIT" ? "Credit account" : "Debit account", body,
      '<button class="btn btn-ghost btn-sm" onclick="GP.modal.close(\'gp-dyn-modal\')">Cancel</button>' +
      '<button class="btn ' + (dir === "CREDIT" ? "btn-ok" : "btn-danger") + ' btn-sm" onclick="GPAdmin.doAdjust(\'' + customerId + '\',\'' + dir + '\')">Post ' + dir.toLowerCase() + "</button>");
  }

  ADM.doAdjust = function (customerId, dir) {
    var acct = GP.account(val("adjAcct"));
    var amt = GP.parseAmount(val("adjAmt"));
    var note = val("adjNote") || "Administrative adjustment";
    if (!acct || !(amt > 0)) return U.toast("Enter a valid amount", "err");
    try {
      if (dir === "CREDIT") {
        GP.transfer({ from: "1000", to: acct.no, amount: amt, currency: acct.currency, type: "CREDIT", channel: "ADMIN", narration: note, actor: GP.OWNER.name, force: true });
        GP.notify(customerId, "Credit alert", U.money(amt, acct.currency) + " credited to " + acct.no + ". " + note, "ok");
        ADM.sendSMS(customerId, "Credit alert: " + U.money(amt, acct.currency) + " credited to " + acct.no + ". " + note);
      } else {
        GP.transfer({ from: acct.no, to: "1000", amount: amt, currency: acct.currency, type: "DEBIT", channel: "ADMIN", narration: note, actor: GP.OWNER.name, force: true });
        GP.notify(customerId, "Debit alert", U.money(amt, acct.currency) + " debited from " + acct.no + ". " + note, "bad");
        ADM.sendSMS(customerId, "Debit alert: " + U.money(amt, acct.currency) + " debited from " + acct.no + ". " + note);
      }
      GP.audit("ADMIN_" + dir, U.money(amt, acct.currency) + " on " + acct.no + " — " + note, GP.OWNER.name);
      U.toast(dir + " posted", "ok");
      GP.modal.close("gp-dyn-modal");
      renderAll();
    } catch (e) { U.toast(e.message, "err"); }
  }

  ADM.toggleFreeze = function (customerId) {
    if (!isMaster) return;
    var st = GP.auth.freeze(customerId, "Administrative control from master console");
    GP.notify(customerId, "Account " + st.toLowerCase(), "Your Global Pilgrim profile has been " + st.toLowerCase() + " by the administrator.", st === "FROZEN" ? "bad" : "ok");
    GP.audit("FREEZE_" + st, "Customer " + customerId, GP.OWNER.name);
    U.toast("Account " + st.toLowerCase(), st === "FROZEN" ? "warn" : "ok");
    renderAll();
  };

  ADM.createCustomer = function () {
    var body =
      '<div class="alert info tiny mb2">Create a customer account directly. An NGN and a USD account are opened, ' +
      "each with its own wallet address and send/receive addresses.</div>" +
      '<div class="field-row">' +
      '<div class="field"><label>First name</label><input id="ncFirst" placeholder="First name"></div>' +
      '<div class="field"><label>Middle name</label><input id="ncMiddle" placeholder="Optional"></div>' +
      '<div class="field"><label>Last name</label><input id="ncLast" placeholder="Last name"></div></div>' +
      '<div class="field-row">' +
      '<div class="field"><label>Email</label><input id="ncEmail" placeholder="name@example.com"></div>' +
      '<div class="field"><label>Phone</label><input id="ncPhone" placeholder="0803…"></div></div>' +
      '<div class="field-row">' +
      '<div class="field"><label>BVN</label><input id="ncBvn" placeholder="11 digits"></div>' +
      '<div class="field"><label>NIN</label><input id="ncNin" placeholder="11 digits"></div></div>' +
      '<div class="field-row">' +
      '<div class="field"><label>Date of birth</label><input id="ncDob" type="date"></div>' +
      '<div class="field"><label>State</label><input id="ncState" placeholder="Lagos"></div></div>' +
      '<div class="field"><label>Residential address</label><input id="ncAddr" placeholder="Street, city"></div>' +
      '<div class="field"><label>Temporary password</label><input id="ncPass" placeholder="At least 8 characters"></div>' +
      '<div class="field"><label>Opening balance (NGN, optional)</label><input id="ncBal" inputmode="decimal" placeholder="0.00"></div>';
    GP.modal.html("Create customer account", body,
      '<button class="btn btn-ghost btn-sm" onclick="GP.modal.close(\'gp-dyn-modal\')">Cancel</button>' +
      '<button class="btn btn-gold btn-sm" onclick="GPAdmin.doCreateCustomer()">Create account</button>');
  };

  ADM.doCreateCustomer = async function () {
    var pw = val("ncPass");
    var d = {
      firstName: val("ncFirst"), middleName: val("ncMiddle"), lastName: val("ncLast"),
      email: val("ncEmail"), phone: val("ncPhone"), bvn: val("ncBvn"), nin: val("ncNin"),
      dob: val("ncDob"), state: val("ncState"), address: val("ncAddr"),
      password: pw, confirm: pw, consent: true, source: "MASTER_CONSOLE"
    };
    if (!d.firstName || !d.lastName || !d.email || !d.password) return U.toast("Name, email and password are required", "err");
    try {
      var res = await GP.auth.register(d);
      if (!res || !res.ok) return U.toast((res && res.errors ? res.errors[0] : "Registration failed"), "err");
      var bal = GP.parseAmount(val("ncBal"));
      if (bal > 0) {
        var ngn = GP.accountsOf(res.customer.id).find(function (a) { return a.currency === "NGN"; });
        if (ngn) {
          GP.transfer({ from: "1000", to: ngn.no, amount: bal, currency: "NGN", type: "CREDIT", channel: "ADMIN", narration: "Opening balance", actor: GP.OWNER.name, force: true });
        }
      }
      GP.audit("CUSTOMER_CREATED", res.customer.name + " · " + res.customer.gpNo, GP.OWNER.name);
      GP.modal.close("gp-dyn-modal");
      U.toast("Customer created — " + res.customer.gpNo, "ok");
      renderAll();
    } catch (e) { U.toast(e.message, "err"); }
  };

  /* ------------------------------------------------------------------
     ACCOUNTS
     ------------------------------------------------------------------ */
  function renderAccounts() {
    var list = GP.state.accounts || [];
    $("acctCount").textContent = list.length;
    var body = $("acctBody");
    if (!body) return;
    body.innerHTML = list.map(function (a) {
      var c = GP.customer(a.customerId) || { name: "—" };
      var addr = a.addresses || {};
      return "<tr><td class=\"mono\">" + esc(a.no) + "</td><td>" + esc(c.name) + "</td>" +
        '<td><span class="badge info">' + esc(a.currency) + "</span></td>" +
        '<td class="num">' + esc(U.money(a.balance, a.currency)) + "</td>" +
        '<td class="mono tiny">' + esc(addr.send || a.sendAddress || "—") + "</td>" +
        '<td class="mono tiny">' + esc(addr.receive || a.receiveAddress || "—") + "</td>" +
        '<td class="mono tiny">' + esc(a.walletId || "—") + "</td></tr>";
    }).join("");
  }

  function fillSelects() {
    var opts = (GP.state.customers || []).map(function (c) {
      return '<option value="' + c.id + '">' + esc(c.name) + " · " + esc(c.gpNo) + "</option>";
    }).join("");
    ["depCust", "remCust"].forEach(function (id) { if ($(id)) $(id).innerHTML = opts; });

    var accts = (GP.state.accounts || []).map(function (a) {
      var c = GP.customer(a.customerId) || { name: "—" };
      return '<option value="' + a.no + '">' + esc(a.no) + " · " + esc(c.name) + " (" + esc(U.money(a.balance, a.currency)) + ")</option>";
    }).join("");
    if ($("billAcct")) $("billAcct").innerHTML = accts;
  }

  ADM.adminDeposit = function () {
    var cid = val("depCust");
    var dest = val("depDest");
    var amt = GP.parseAmount(val("depAmt"));
    var limit = Number(GP.state.settings.depositLimitUSD || 50000000);
    if (!cid) return U.toast("Select a customer", "err");
    if (!(amt > 0)) return U.toast("Enter a valid amount", "err");
    if (amt > limit) return U.toast("Above the " + U.money(limit, "USD") + " administrative limit", "err");
    try {
      if (dest === "TRADING") {
        GP.state.trading.capital = U.round(Number(GP.state.trading.capital || 0) + amt, 2);
        GP.ledger.post("Admin trading capital deposit", [
          { account: "1000", dr: amt, cr: 0 },
          { account: "4100", dr: 0, cr: amt }
        ], { customerId: cid });
        GP.notify(cid, "Trading capital credited", U.money(amt, "USD") + " added to your trading capital by the administrator.", "ok");
      } else if (dest === "MINING") {
        GP.state.mining.totalCredited = U.round(Number(GP.state.mining.totalCredited || 0) + amt, 2);
        GP.ledger.post("Admin mining balance deposit", [
          { account: "1000", dr: amt, cr: 0 },
          { account: "4200", dr: 0, cr: amt }
        ], { customerId: cid });
        GP.notify(cid, "Mining balance credited", U.money(amt, "USD") + " added to your mining balance.", "ok");
      } else {
        var usd = GP.accountsOf(cid).find(function (a) { return a.currency === "USD"; });
        if (!usd) throw new Error("Customer has no USD account");
        GP.transfer({ from: "1000", to: usd.no, amount: amt, currency: "USD", type: "DEPOSIT", channel: "ADMIN", narration: "Administrative USD deposit", actor: GP.OWNER.name, force: true });
        GP.notify(cid, "Deposit credited", U.money(amt, "USD") + " credited to " + usd.no + ".", "ok");
      }
      GP.audit("ADMIN_DEPOSIT", U.money(amt, "USD") + " → " + dest + " for " + cid, GP.OWNER.name);
      U.toast("Deposit posted", "ok");
      $("depAmt").value = "";
      renderAll();
    } catch (e) { U.toast(e.message, "err"); }
  };

  /* ------------------------------------------------------------------
     MESSAGES
     ------------------------------------------------------------------ */
  function renderMessages() {
    var inbox = (GP.state.messages || []).filter(function (m) { return m.direction === "IN"; });
    $("msgCount").textContent = inbox.filter(function (m) { return !m.read; }).length;
    $("inboxCount").textContent = inbox.length;
    var host = $("inboxList");
    if (!host) return;
    if (!inbox.length) { host.innerHTML = '<div class="empty">No customer messages yet.</div>'; return; }
    host.innerHTML = inbox.slice(0, 30).map(function (m) {
      var c = GP.customer(m.customerId) || { name: m.name || "Customer" };
      return '<div class="msg in"><div class="m-meta">' + esc(c.name) + " · " + esc(U.fmtDate(m.ts)) +
        '</div><div class="m-sub">' + esc(m.subject || "") + "</div><div>" + esc(m.body || "") + "</div>" +
        '<div class="row mt1" style="gap:.4rem"><button class="btn btn-xs btn-ghost" onclick="GPAdmin.reply(\'' + m.customerId + '\')">Reply</button></div></div>';
    }).join("");
  }

  ADM.reply = function (customerId) {
    var c = GP.customer(customerId) || { name: "Customer" };
    var body =
      '<div class="field"><label>To</label><input value="' + esc(c.name) + '" disabled></div>' +
      '<div class="field"><label>Subject</label><input id="rpSubject" placeholder="Re: your message"></div>' +
      '<div class="field"><label>Message</label><textarea id="rpBody" rows="5"></textarea></div>';
    GP.modal.html("Reply to " + c.name, body,
      '<button class="btn btn-ghost btn-sm" onclick="GP.modal.close(\'gp-dyn-modal\')">Cancel</button>' +
      '<button class="btn btn-gold btn-sm" onclick="GPAdmin.doReply(\'' + customerId + '\')">Send</button>');
  };

  ADM.doReply = function (customerId) {
    var subject = val("rpSubject") || "Message from Global Pilgrim";
    var body = val("rpBody");
    if (!body) return U.toast("Write a message first", "err");
    GP.state.messages.unshift({
      id: U.uid("MSG"), ts: U.now(), customerId: customerId, name: GP.OWNER.name,
      direction: "OUT", subject: subject, body: body, read: false
    });
    GP.notify(customerId, subject, body, "info");
    GP.audit("ADMIN_REPLY", subject + " → " + customerId, GP.OWNER.name);
    GP.save();
    GP.modal.close("gp-dyn-modal");
    U.toast("Reply sent", "ok");
    renderMessages();
  };

  ADM.broadcast = function () {
    var subject = val("bcSubject") || "Global Pilgrim service notice";
    var body = val("bcBody");
    if (!body) return U.toast("Write the message first", "err");
    (GP.state.customers || []).forEach(function (c) {
      GP.state.messages.unshift({
        id: U.uid("MSG"), ts: U.now(), customerId: c.id, name: GP.OWNER.name,
        direction: "OUT", subject: subject, body: body, read: false
      });
      GP.notify(c.id, subject, body, "info");
    });
    GP.audit("BROADCAST", subject + " → " + (GP.state.customers || []).length + " customers", GP.OWNER.name);
    GP.save();
    $("bcBody").value = "";
    U.toast("Broadcast sent to all customers", "ok");
  };

  /* ------------------------------------------------------------------
     NOTIFICATIONS — SMS + EMAIL ADAPTERS
     ------------------------------------------------------------------ */
  ADM.sendSMS = async function (customerId, message) {
    var c = GP.customer(customerId);
    if (!c) return { ok: false, reason: "no customer" };
    var cfg = GP.state.integrations.termii || {};
    var rec = { id: U.uid("SMS"), ts: U.now(), to: c.phone, body: message, provider: "Termii", status: "QUEUED" };
    GP.state.notifications.unshift(rec);
    if (!cfg.enabled || !cfg.apiKey) {
      rec.status = "NOT_CONFIGURED";
      GP.save();
      return { ok: false, reason: "Termii not configured" };
    }
    try {
      var res = await fetch("https://api.ng.termii.com/api/sms/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: String(c.phone || "").replace(/^0/, "234"),
          from: cfg.sender || "GlobalPilgm",
          sms: message,
          type: "plain",
          channel: "generic",
          api_key: cfg.apiKey
        })
      });
      rec.status = res.ok ? "SENT" : "FAILED";
    } catch (e) { rec.status = "FAILED"; rec.error = e.message; }
    GP.save();
    return { ok: rec.status === "SENT", status: rec.status };
  };

  ADM.sendEmail = async function (to, subject, message) {
    var cfg = GP.state.integrations.emailjs || {};
    var rec = { id: U.uid("EML"), ts: U.now(), to: to, subject: subject, body: message, provider: "EmailJS", status: "QUEUED" };
    GP.state.notifications.unshift(rec);
    if (!cfg.enabled || !cfg.serviceId || !cfg.templateId || !cfg.publicKey) {
      rec.status = "NOT_CONFIGURED";
      GP.save();
      return { ok: false, reason: "EmailJS not configured" };
    }
    try {
      var res = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          service_id: cfg.serviceId,
          template_id: cfg.templateId,
          user_id: cfg.publicKey,
          template_params: { to_email: to, subject: subject, message: message, from_name: "Global Pilgrim" }
        })
      });
      rec.status = res.ok ? "SENT" : "FAILED";
    } catch (e) { rec.status = "FAILED"; rec.error = e.message; }
    GP.save();
    return { ok: rec.status === "SENT", status: rec.status };
  };

  ADM.notifyTest = async function () {
    var c = GP.customer(val("remCust")) || (GP.state.customers || [])[0];
    if (!c) return U.toast("No customer to test with", "err");
    var s = await ADM.sendSMS(c.id, "Global Pilgrim test alert: your notification channel is working.");
    var e = await ADM.sendEmail(c.email, "Global Pilgrim test alert", "This is a test message from your Global Pilgrim master console.");
    U.toast("SMS: " + s.status + " · Email: " + e.status, s.ok || e.ok ? "ok" : "warn", 6000);
  };

  /* ------------------------------------------------------------------
     RAILS & CARDS
     ------------------------------------------------------------------ */
  function renderRails() {
    var list = (GP.state.approvals || []).filter(function (a) {
      return ["CARD_DEPOSIT", "CARD_PAYOUT", "REMITTANCE", "BILL"].indexOf(a.kind) !== -1;
    });
    $("railCount").textContent = list.length;
    var body = $("railBody");
    if (!body) return;
    if (!list.length) { body.innerHTML = '<tr><td colspan="5" class="muted center">No card or remittance activity yet.</td></tr>'; return; }
    body.innerHTML = list.slice(0, 30).map(function (a) {
      var p = a.payload || {};
      return '<tr><td class="tiny">' + esc(U.fmtDate(a.ts)) + "</td><td>" + esc(a.kind) + "</td>" +
        "<td>" + esc(p.receiverName || p.customerName || p.destination || "—") + "</td>" +
        '<td class="num">' + esc(U.money(p.amount || 0, p.currency || "NGN")) + "</td>" +
        '<td><span class="badge ' + (a.status === "PENDING" ? "warn" : a.status === "APPROVED" ? "ok" : "bad") + '">' + esc(a.status) + "</span></td></tr>";
    }).join("");
  }

  ADM.cardSubmit = function () {
    var no = val("crdNo").replace(/\s/g, "");
    var amt = GP.parseAmount(val("crdAmt"));
    var cur = val("crdCur") || "NGN";
    var dir = val("crdDir");
    var cid = val("depCust");
    if (no.length < 12) return U.toast("Enter a valid card number", "err");
    if (!(amt > 0)) return U.toast("Enter a valid amount", "err");
    if (!cid) return U.toast("Select a customer", "err");
    var c = GP.customer(cid);
    var acct = GP.accountsOf(cid).find(function (a) { return a.currency === (cur === "NGN" ? "NGN" : "USD"); }) || GP.accountsOf(cid)[0];
    if (!acct) return U.toast("Customer has no account in that currency", "err");
    var masked = "•••• •••• •••• " + val("crdNo").replace(/\s/g, "").slice(-4);
    try {
      if (val("crdDir") === "OUT") {
        GP.transfer({ from: acct.no, to: "2100", amount: amt, currency: acct.currency, type: "CARD_PAYOUT", channel: "CARD", narration: "Card payout " + masked, actor: GP.OWNER.name, status: "PENDING" });
      }
      GP.approval.create(dir === "IN" ? "CARD_DEPOSIT" : "CARD_PAYOUT", {
        to: acct.no, from: dir === "OUT" ? acct.no : null, amount: amt, currency: acct.currency,
        rail: "CARD", card: masked, cardName: val("crdName"), expiry: val("crdExp"),
        customerId: cid, customerName: c.name, receiverName: val("crdName") || c.name,
        destination: acct.no, narration: (dir === "IN" ? "Card deposit " : "Card payout ") + masked, ref: U.ref()
      }, GP.OWNER.name);
      GP.audit("CARD_" + dir, masked + " " + U.money(amt, acct.currency), GP.OWNER.name);
      U.toast("Card instruction submitted for approval", "warn");
      renderRails();
    } catch (e) { U.toast(e.message, "err"); }
  };

  ADM.remittance = function () {
    var cid = val("remCust");
    var amt = GP.parseAmount(val("remAmt"));
    var provider = val("remProvider");
    var ref = val("remRef");
    if (!cid || !(amt > 0)) return U.toast("Select a customer and amount", "err");
    var c = GP.customer(cid);
    var usd = GP.accountsOf(cid).find(function (a) { return a.currency === "USD"; }) || GP.accountsOf(cid)[0];
    if (!usd) return U.toast("Customer has no account", "err");
    GP.approval.create("REMITTANCE", {
      to: usd.no, amount: amt, currency: "USD", rail: provider, reference: ref,
      customerId: cid, customerName: c.name, receiverName: c.name, destination: usd.no,
      narration: provider + " remittance " + (ref || ""), ref: U.ref()
    }, GP.OWNER.name);
    GP.audit("REMITTANCE", provider + " " + U.money(amt, "USD") + " for " + c.name, GP.OWNER.name);
    U.toast("Remittance recorded — awaiting approval", "warn");
    renderRails();
  };

  ADM.payBill = function () {
    var acct = GP.account(val("billAcct"));
    var amt = GP.parseAmount(val("billAmt"));
    var type = val("billType");
    var provider = val("billProvider");
    var target = val("billTarget");
    if (!acct || !(amt > 0) || !target) return U.toast("Complete the bill details", "err");
    var c = GP.customer(acct.customerId);
    try {
      GP.transfer({
        from: acct.no, to: "2100", amount: amt, currency: acct.currency, type: "BILL",
        channel: "VTpass", narration: type + " " + provider + " " + target,
        actor: GP.OWNER.name, status: "PENDING"
      });
      GP.approval.create("BILL", {
        from: acct.no, amount: amt, currency: acct.currency, rail: "VTpass",
        billType: type, provider: provider, target: target,
        customerId: acct.customerId, customerName: c ? c.name : "—",
        receiverName: provider, destination: target,
        narration: type + " · " + provider + " · " + target, ref: U.ref()
      }, GP.OWNER.name);
      GP.audit("BILL_PAYMENT", type + " " + U.money(amt, acct.currency) + " " + provider, GP.OWNER.name);
      U.toast("Bill submitted — awaiting approval", "warn");
      renderRails();
    } catch (e) { U.toast(e.message, "err"); }
  };

  /* ------------------------------------------------------------------
     INTEGRATIONS
     ------------------------------------------------------------------ */
  var IG_FIELDS = [
    ["pilgrimEngine", "baseUrl"], ["pilgrimEngine", "publicKey"],
    ["nowpayments", "apiKey"], ["btcpay", "url"], ["btcpay", "storeId"],
    ["cryptomus", "merchantId"], ["binancePay", "certSn"], ["binancePay", "secret"],
    ["supabase", "url"], ["supabase", "anonKey"], ["firebase", "projectId"], ["firebase", "apiKey"],
    ["termii", "apiKey"], ["termii", "sender"], ["emailjs", "serviceId"], ["emailjs", "templateId"],
    ["emailjs", "publicKey"], ["metaapi", "token"], ["vtpass", "apiKey"],
    ["tmdb", "apiKey"], ["googleCse", "key"], ["googleCse", "cx"], ["agorA", "appId"]
  ];

  function renderIntegrations() {
    var ig = GP.state.integrations || {};
    IG_FIELDS.forEach(function (f) {
      var el = $("ig-" + f[0] + "-" + f[1]);
      if (!el) return;
      var grp = ig[f[0]] || {};
      el.value = grp[f[1]] || "";
    });
    var g = $("ig-google-clientId");
    if (g) g.value = GP.state.settings.googleClientId || "";
    var pe = $("ig-pilgrimEngine-enabled");
    if (pe) pe.value = String((ig.pilgrimEngine || {}).status !== "DISABLED");

    var net = GP.state.network || {};
    if ($("ipList")) $("ipList").value = (net.ips || []).join("\n");
    if ($("apiList")) $("apiList").value = (net.endpoints || []).join("\n");
    if ($("netProxy")) $("netProxy").value = net.proxy || "";
    if ($("netProto")) $("netProto").value = net.protocol || "HTTPS";
    if ($("netUser")) $("netUser").value = net.userId || "";
    if ($("netPass")) $("netPass").value = net.password || "";
  }

  ADM.saveIntegrations = function () {
    if (!isMaster) return U.toast("Master only", "err");
    var ig = GP.state.integrations;
    IG_FIELDS.forEach(function (f) {
      var el = $("ig-" + f[0] + "-" + f[1]);
      if (!el) return;
      ig[f[0]] = ig[f[0]] || {};
      ig[f[0]][f[1]] = el.value.trim();
      if (el.value.trim()) ig[f[0]].enabled = true;
    });
    var pe = $("ig-pilgrimEngine-enabled");
    if (pe) ig.pilgrimEngine.status = pe.value === "true" ? "PRIMARY" : "DISABLED";
    if ($("ig-google-clientId")) GP.state.settings.googleClientId = $("ig-google-clientId").value.trim();
    GP.save();
    GP.audit("INTEGRATIONS_SAVED", "Configuration updated by owner", GP.OWNER.name);
    U.toast("Configuration saved", "ok");
  };

  ADM.saveNetwork = function () {
    GP.state.network = GP.state.network || {};
    GP.state.network.ips = val("ipList").split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
    GP.state.network.endpoints = val("apiList").split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
    GP.state.network.proxy = val("netProxy");
    GP.state.network.protocol = val("netProto");
    GP.state.network.userId = val("netUser");
    GP.state.network.password = val("netPass");
    GP.save();
    GP.audit("NETWORK_SAVED", GP.state.network.ips.length + " IPs · " + GP.state.network.endpoints.length + " endpoints", GP.OWNER.name);
    U.toast("Network configuration saved", "ok");
  };

  /* ------------------------------------------------------------------
     AUDIT
     ------------------------------------------------------------------ */
  function renderAudit() {
    var list = GP.state.audit || [];
    $("auditCount").textContent = list.length;
    var host = $("auditFeed");
    if (!host) return;
    if (!list.length) { host.innerHTML = '<div class="empty">No audit entries yet.</div>'; return; }
    host.innerHTML = list.slice(0, 60).map(function (a) {
      return '<div class="feed-item"><div class="row-between"><b>' + esc(a.action) + "</b>" +
        '<span class="tiny muted">' + esc(U.fmtDate(a.ts)) + "</span></div>" +
        '<div class="tiny muted">' + esc(a.detail) + "</div>" +
        '<div class="tiny muted mono">' + esc(a.actor) + " · " + esc(a.device || "") + "</div></div>";
    }).join("");
  }

  /* ------------------------------------------------------------------
     CERTIFICATES
     ------------------------------------------------------------------ */
  function renderCertificates() {
    var list = GP.state.certificates || [];
    var body = $("certBody");
    if (!body) return;
    if (!list.length) { body.innerHTML = '<tr><td colspan="7" class="muted center">No documents registered. Nothing is generated automatically.</td></tr>'; return; }
    body.innerHTML = list.map(function (c) {
      return "<tr><td>" + esc(c.type) + "</td><td><b>" + esc(c.title) + "</b></td><td>" + esc(c.issuer) +
        '</td><td class="mono tiny">' + esc(c.reference) + "</td><td>" + esc(c.issued) + "</td>" +
        "<td>" + (c.file ? '<a class="btn btn-xs btn-ghost" href="' + esc(c.file) + '" target="_blank" rel="noopener">Open</a>' : '<span class="muted tiny">—</span>') + "</td>" +
        '<td><button class="btn btn-xs btn-danger" onclick="GPAdmin.removeCertificate(\'' + c.id + '\')">Remove</button></td></tr>';
    }).join("");
  }

  ADM.addCertificate = function () {
    var body =
      '<div class="field"><label>Document type</label><select id="ctType">' +
      ["Certificate of incorporation", "Banking licence", "Regulatory approval", "Share certificate",
        "Board resolution", "Ownership deed", "Trademark", "Audit report", "Other"].map(function (t) {
          return "<option>" + t + "</option>";
        }).join("") + "</select></div>" +
      '<div class="field"><label>Title</label><input id="ctTitle" placeholder="Global Pilgrim Bank Plc — Certificate of Incorporation"></div>' +
      '<div class="field-row"><div class="field"><label>Issuer</label><input id="ctIssuer" placeholder="Corporate Affairs Commission"></div>' +
      '<div class="field"><label>Reference</label><input id="ctRef" placeholder="RC number"></div></div>' +
      '<div class="field"><label>Date issued</label><input id="ctDate" type="date"></div>' +
      '<div class="field"><label>Attach file (PDF or image)</label><input id="ctFile" type="file" accept="application/pdf,image/*"></div>' +
      '<div class="alert warn tiny">Only register documents that genuinely exist. This platform never fabricates licences.</div>';
    GP.modal.html("Register legal document", body,
      '<button class="btn btn-ghost btn-sm" onclick="GP.modal.close(\'gp-dyn-modal\')">Cancel</button>' +
      '<button class="btn btn-gold btn-sm" onclick="GPAdmin.doSaveCertificate()">Register</button>');
  };

  ADM.doSaveCertificate = function () {
    var f = $("ctFile").files[0];
    var finish = function (dataUrl) {
      GP.state.certificates.unshift({
        id: U.uid("CRT"), ts: U.now(), type: val("ctType"), title: val("ctTitle"),
        issuer: val("ctIssuer"), reference: val("ctRef"), issued: val("ctDate") || "—",
        file: dataUrl || null
      });
      GP.audit("CERTIFICATE_REGISTERED", val("ctTitle"), GP.OWNER.name);
      GP.save();
      GP.modal.close("gp-dyn-modal");
      U.toast("Document registered", "ok");
      renderCertificates();
    };
    if (!f) return finish(null);
    if (f.size > 4 * 1024 * 1024) return U.toast("File too large (max 4 MB)", "err");
    var r = new FileReader();
    r.onload = function () { finish(r.result); };
    r.onerror = function () { U.toast("Could not read the file", "err"); };
    r.readAsDataURL(f);
  };

  ADM.removeCertificate = function (id) {
    GP.state.certificates = (GP.state.certificates || []).filter(function (c) { return c.id !== id; });
    GP.audit("CERTIFICATE_REMOVED", id, GP.OWNER.name);
    GP.save();
    renderCertificates();
  };

  /* ------------------------------------------------------------------
     BOOT
     ------------------------------------------------------------------ */
  document.addEventListener("DOMContentLoaded", function () {
    ADM.boot().catch(function (e) {
      console.error(e);
      document.body.insertAdjacentHTML("afterbegin",
        '<div class="alert err" style="margin:1rem">Admin failed to start: ' + U.esc(e.message) + "</div>");
    });
  });

})(window);
