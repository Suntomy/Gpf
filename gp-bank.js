/* ============================================================
   SECTION A — GLOBAL PILGRIM BANK  (gp-bank.js)
   Core banking: overview, transfers, customers, accounts,
   approvals, double-entry ledger, statements.
   ============================================================ */
(function (global) {
  "use strict";
  const GP = global.GP;
  const U = GP.util;
  const B = (global.GPBank = {});

  let me = null;          /* viewing customer */
  let isMaster = false;

  B.boot = async function () {
    await GP.init();
    const s = GP.getSession();
    if (!s) { location.replace("index.html?next=bank.html"); return; }

    isMaster = s.role === "master";
    me = isMaster ? GP.customer("CUS-0001") : GP.customer(s.customerId);
    if (!me) { U.toast("Customer record missing", "err"); return; }

    GP.shell.mount("bank.html", "Global Pilgrim Bank", "Section A · Core Banking");
    GP.tabs("#bankTabs");

    fillBankSelects();
    bindTransfer();
    bindCard();
    paintVault(GP.vault.unlocked());
    renderAll();

    GP.on("state:changed", function () { /* keep light */ });
    GP.on("tx", renderAll);
  };

  function renderAll() {
    renderHero();
    renderStats();
    renderTx();
    renderAccounts();
    renderCustomers();
    renderAccountsTable();
    renderApprovals();
    renderLedger();
    fillFromAccounts();
    document.getElementById("aprCount").textContent = GP.approval.pending().length;
  }

  /* ---------------------------------------------------------
     HERO
     --------------------------------------------------------- */
  function renderHero() {
    const accts = GP.accountsOf(me.id);
    const ngn = accts.find(function (a) { return a.currency === "NGN"; }) || { balance: 0, no: "—" };
    const usd = accts.find(function (a) { return a.currency === "USD"; }) || { balance: 0 };
    const hero = document.getElementById("custHero");
    hero.innerHTML =
      '<section class="balance-hero">' +
      '<div class="row-between" style="align-items:flex-start">' +
      "<div>" +
      '<div class="bal-label">Available balance · ' + U.esc(me.name) + "</div>" +
      '<div class="bal-amt">' + U.money(ngn.balance, "NGN") + "</div>" +
      '<div class="bal-sub">Account ' + U.esc(ngn.no) + " · " + U.esc(me.kyc.level) + " · " + U.esc(me.status) + "</div>" +
      '<div class="row mt2" style="gap:.45rem">' +
      '<span class="badge ok"><span class="dot live"></span> Active</span>' +
      '<span class="badge gold">' + U.esc(me.gpNo ? "GP" + me.gpNo : me.id) + "</span>" +
      '<span class="badge info">USD ' + U.money(usd.balance, "USD") + "</span>" +
      "</div></div>" +
      '<div class="tr">' +
      '<div class="bal-label">Wallet ID</div>' +
      '<div class="mono" style="font-size:.95rem;margin-top:.2rem">' + U.esc(ngn.walletId || "—") + "</div>" +
      '<div class="bal-label mt2">Receive address</div>' +
      '<div class="mono tiny" style="max-width:230px;word-break:break-all">' + U.esc((ngn.addresses || {}).receive || "—") + "</div>" +
      "</div></div>" +
      '<div class="bal-actions">' +
      '<button class="btn btn-gold btn-sm" onclick="GPBank.goTab(\'p-transfer\')">Send money</button>' +
      '<button class="btn btn-sm" onclick="GPBank.deposit()">Deposit</button>' +
      '<button class="btn btn-sm" onclick="GPBank.statement()">Statement</button>' +
      '<button class="btn btn-sm btn-ghost" onclick="GPBank.showAddresses()">Addresses</button>' +
      "</div></section>";
  }

  function renderStats() {
    const accts = GP.accountsOf(me.id);
    const txs = GP.state.transactions.filter(function (t) {
      return accts.some(function (a) { return a.no === t.from || a.no === t.to; });
    });
    const inflow = txs.filter(function (t) { return accts.some(function (a) { return a.no === t.to; }); })
      .reduce(function (s, t) { return s + Number(t.amount); }, 0);
    const outflow = txs.filter(function (t) { return accts.some(function (a) { return a.no === t.from; }); })
      .reduce(function (s, t) { return s + Number(t.amount); }, 0);
    const stats = [
      ["Accounts", accts.length, "multi-currency"],
      ["Total inflow", U.money(inflow, "NGN"), txs.length + " transactions"],
      ["Total outflow", U.money(outflow, "NGN"), "all channels"],
      ["Pending approvals", GP.approval.pending().length, isMaster ? "awaiting your decision" : "awaiting admin"]
    ];
    document.getElementById("bankStats").innerHTML = stats.map(function (x) {
      return '<div class="stat"><div class="k">' + x[0] + '</div><div class="v">' + x[1] + '</div><div class="d">' + x[2] + "</div></div>";
    }).join("");
  }

  function renderTx() {
    const accts = GP.accountsOf(me.id).map(function (a) { return a.no; });
    let rows = GP.state.transactions.filter(function (t) {
      return accts.indexOf(t.from) !== -1 || accts.indexOf(t.to) !== -1;
    });
    if (isMaster) rows = GP.state.transactions;
    if (!GP.vault.unlocked()) {
      document.getElementById("txBody").innerHTML = "";
      return;
    }
    rows = rows.slice(0, 25);

    document.getElementById("txBody").innerHTML = rows.map(function (t, i) {
      const cls = t.status === "SUCCESS" ? "ok" : t.status === "PENDING" ? "warn" : "bad";
      const sign = accts.indexOf(t.from) !== -1 ? "−" : "+";
      return "<tr><td class='tiny'>" + U.fmtDate(t.ts) + "</td>" +
        "<td class='mono tiny'>" + U.esc(t.ref) + "</td>" +
        "<td>" + U.esc(t.type) + "</td>" +
        "<td class='muted'>" + U.esc(t.narration || "—") + "</td>" +
        "<td class='num " + (sign === "+" ? "green" : "red") + "'>" + sign + U.money(t.amount, t.currency) + "</td>" +
        "<td><span class='badge " + cls + "'>" + t.status + "</span></td>" +
        "<td><button class='btn btn-xs' onclick='GPBank.receipt(\"" + t.id + "\")'>Receipt</button></td></tr>";
    }).join("") || "<tr><td colspan='7' class='empty'>No transactions yet</td></tr>";
  }

  function renderAccounts() {
    const accts = GP.accountsOf(me.id);
    document.getElementById("acctList").innerHTML = accts.map(function (a) {
      return '<div class="list-item"><div class="avatar" style="width:32px;height:32px;font-size:.66rem;background:var(--grad-gold);color:#231a02">' +
        a.currency.slice(0, 2) + "</div>" +
        '<div class="t"><b>' + U.esc(a.label || a.currency) + "</b><span>" + U.esc(a.no) + " · " + U.esc(a.addresses.network) + "</span></div>" +
        '<div class="tr"><b class="mono">' + U.money(a.balance, a.currency) + "</b><br><span class='badge " + (a.status === "ACTIVE" ? "ok" : "bad") + "'>" + a.status + "</span></div></div>";
    }).join("");
  }

  /* ---------------------------------------------------------
     CUSTOMERS (admin)
     --------------------------------------------------------- */
  function renderCustomers() {
    if (!isMaster) return;
    document.getElementById("custBody").innerHTML = GP.state.customers.map(function (c) {
      const ngn = GP.accountsOf(c.id).find(function (a) { return a.currency === "NGN"; }) || { balance: 0 };
      const st = c.status === "ACTIVE" ? "ok" : c.status === "FROZEN" ? "bad" : "mute";
      return "<tr><td><b>" + U.esc(c.name) + "</b><br><span class='tiny mute2'>" + U.esc(c.id) + " · " + U.esc(c.role) + "</span></td>" +
        "<td class='mono tiny'>GP" + U.esc(c.gpNo) + "</td>" +
        "<td class='tiny'>" + U.esc(c.email) + "<br>" + U.esc(c.phone) + "</td>" +
        "<td><span class='badge info'>T" + c.tier + "</span></td>" +
        "<td><span class='badge " + st + "'>" + c.status + "</span></td>" +
        "<td class='num'>" + U.money(ngn.balance, "NGN") + "</td>" +
        "<td><div class='row' style='gap:.3rem'>" +
        "<button class='btn btn-xs' onclick='GPBank.credit(\"" + c.id + "\")'>Credit</button>" +
        "<button class='btn btn-xs btn-ghost' onclick='GPBank.debit(\"" + c.id + "\")'>Debit</button>" +
        "<button class='btn btn-xs " + (c.status === "FROZEN" ? "btn-ok" : "btn-danger") + "' onclick='GPBank.toggleFreeze(\"" + c.id + "\")'>" +
        (c.status === "FROZEN" ? "Unfreeze" : "Freeze") + "</button></div></td></tr>";
    }).join("");
  }

  function renderAccountsTable() {
    const list = isMaster ? GP.state.accounts : GP.accountsOf(me.id);
    const html = list.map(function (a) {
        const c = GP.customer(a.customerId) || { name: "—" };
        return "<tr><td class='mono'>" + U.esc(a.no) + "</td><td>" + U.esc(c.name) + "</td>" +
          "<td><span class='badge info'>" + a.currency + "</span></td>" +
          "<td class='num'>" + U.money(a.balance, a.currency) + "</td>" +
          "<td class='mono tiny'>" + U.esc(a.walletId) + "</td>" +
          "<td class='mono tiny' style='max-width:200px;overflow:hidden;text-overflow:ellipsis'>" + U.esc(a.addresses.receive) + "</td>" +
          "<td><span class='badge " + (a.status === "ACTIVE" ? "ok" : "bad") + "'>" + a.status + "</span></td></tr>";
      }).join("");
    document.getElementById("acctBody").innerHTML = html || "<tr><td colspan='7' class='empty'>No accounts</td></tr>";
  }

  /* ---------------------------------------------------------
     APPROVALS
     --------------------------------------------------------- */
  function renderApprovals() {
    const list = GP.approval.pending();
    document.getElementById("aprList").innerHTML = list.length ? '<div class="grid g2">' + list.map(function (a) {
      const p = a.payload || {};
      return '<div class="card gold-edge"><div class="row-between mb1">' +
        '<span class="badge warn">' + U.esc(a.kind) + "</span>" +
        '<span class="tiny mute2 mono">' + U.esc(a.id) + "</span></div>" +
        '<div class="kv mb2">' +
        "<dt>Amount</dt><dd class='gold'>" + U.money(p.amount, p.currency) + "</dd>" +
        "<dt>From</dt><dd class='mono tiny'>" + U.esc(p.from || "—") + "</dd>" +
        "<dt>Beneficiary</dt><dd>" + U.esc(p.receiverName || p.to || "—") + "</dd>" +
        "<dt>Destination</dt><dd class='mono tiny'>" + U.esc(p.destination || p.to || "—") + "</dd>" +
        "<dt>Rail</dt><dd>" + U.esc(p.rail || p.channel || "—") + "</dd>" +
        "<dt>Requested</dt><dd class='tiny'>" + U.fmtDate(a.ts) + "</dd>" +
        "</div>" +
        '<div class="row" style="gap:.4rem">' +
        (isMaster
          ? '<button class="btn btn-ok btn-sm" onclick="GPBank.decide(\'' + a.id + '\',\'APPROVED\')">Approve &amp; pay</button>' +
            '<button class="btn btn-danger btn-sm" onclick="GPBank.decide(\'' + a.id + '\',\'REJECTED\')">Reject</button>'
          : '<span class="badge mute">awaiting administrator</span>') +
        "</div></div>";
    }).join("") + "</div>" : '<div class="card empty">No pending approvals. Every payment you initiate appears here before funds move.</div>';
  }

  B.decide = function (id, decision) {
    if (!isMaster) return;
    const a = GP.state.approvals.find(function (x) { return x.id === id; });
    if (!a) return;
    const p = a.payload || {};
    try {
      if (decision === "APPROVED") {
        /* release from pending liability to settlement */
        GP.ledger.post("Approved payout " + a.id, [
          { account: "2100", dr: p.amount, cr: 0 },
          { account: "5100", dr: 0, cr: p.amount }
        ], { approval: a.id });
        const tx = GP.state.transactions.find(function (t) { return t.ref === p.ref; });
        if (tx) { tx.status = "SUCCESS"; tx.approvedBy = GP.OWNER.name; }
        GP.notify(p.customerId, "Payment approved", "Your " + (p.rail || "payment") + " of " + U.money(p.amount, p.currency) + " has been approved and released.", "ok");
      } else {
        /* reverse hold back to the customer */
        const acct = GP.account(p.from);
        if (acct) {
          acct.balance = U.round(Number(acct.balance) + Number(p.amount), 8);
          acct.available = U.round(Number(acct.available) + Number(p.amount), 8);
        }
        GP.ledger.post("Rejected payout reversal " + a.id, [
          { account: "2100", dr: 0, cr: p.amount },
          { account: p.from || "2000", dr: p.amount, cr: 0 }
        ], { approval: a.id });
        const tx = GP.state.transactions.find(function (t) { return t.ref === p.ref; });
        if (tx) tx.status = "REJECTED";
        GP.notify(p.customerId, "Payment rejected", "Your payment of " + U.money(p.amount, p.currency) + " was rejected and reversed.", "bad");
      }
      GP.approval.decide(id, decision, decision === "APPROVED" ? "Released by owner" : "Rejected by owner");
      GP.audit("APPROVAL_" + decision, a.kind + " " + a.id + " — " + U.money(p.amount, p.currency), GP.OWNER.name);
      U.toast("Payment " + decision.toLowerCase(), decision === "APPROVED" ? "ok" : "warn");
      renderAll();
    } catch (e) { U.toast(e.message, "err"); }
  };

  /* ---------------------------------------------------------
     LEDGER VIEW
     --------------------------------------------------------- */
  function renderLedger() {
    const tb = GP.ledger.trialBalance();
    let dr = 0, cr = 0;
    tb.forEach(function (r) { dr += r.dr; cr += r.cr; });
    document.getElementById("tbCheck").className = "badge " + (Math.abs(dr - cr) < 0.01 ? "ok" : "bad");
    document.getElementById("tbCheck").textContent = Math.abs(dr - cr) < 0.01 ? "balanced" : "OUT OF BALANCE";
    document.getElementById("tbBody").innerHTML = tb.map(function (r) {
      const coa = GP.COA.find(function (c) { return c.code === r.account; });
      return "<tr><td class='mono'>" + U.esc(r.account) + "</td><td>" + U.esc(coa ? coa.name : "Customer account") + "</td>" +
        "<td class='num'>" + U.num(r.dr) + "</td><td class='num'>" + U.num(r.cr) + "</td>" +
        "<td class='num " + (r.net >= 0 ? "" : "red") + "'>" + U.num(r.net) + "</td></tr>";
    }).join("");

    document.getElementById("coaList").innerHTML = GP.COA.map(function (c) {
      return '<div class="list-item"><div class="t"><b>' + U.esc(c.name) + "</b><span>" + U.esc(c.type) + "</span></div>" +
        '<span class="badge mute mono">' + c.code + "</span></div>";
    }).join("");

    const jrn = GP.state.journals.slice(0, 40);
    document.getElementById("jrnCount").textContent = GP.state.journals.length + " journals";
    document.getElementById("jrnBody").innerHTML = jrn.map(function (j) {
      return "<tr><td class='mono tiny'>" + U.esc(j.id) + "</td><td class='tiny'>" + U.fmtDate(j.ts) + "</td>" +
        "<td class='muted'>" + U.esc(j.memo) + "</td><td class='tiny'>" + j.entries.length + " lines</td></tr>";
    }).join("");
  }

  B.exportJournal = function () {
    const rows = [["journal", "date", "memo", "account", "debit", "credit"]];
    GP.state.journals.forEach(function (j) {
      j.entries.forEach(function (e) { rows.push([j.id, j.ts, j.memo, e.account, e.dr, e.cr]); });
    });
    U.download("global-pilgrim-journal.csv", U.csv(rows), "text/csv");
  };

  /* ---------------------------------------------------------
     TRANSFER FORM
     --------------------------------------------------------- */
  function fillBankSelects() {
    const opts = GP.BANKS.map(function (b) {
      return '<option value="' + b.code + '">' + U.esc(b.name) + " (" + b.nip + ")</option>";
    }).join("");
    document.getElementById("enqBank").innerHTML = opts;
    document.getElementById("enqBank").value = "044";
    var cp = document.getElementById("cpBank");
    if (cp) {
      cp.innerHTML = '<option value="999">Global Pilgrim Bank (999)</option>' + opts;
      cp.value = "999";
    }
  }

  function fillFromAccounts() {
    const sel = document.getElementById("fromAcct");
    if (!sel) return;
    const accts = GP.accountsOf(me.id);
    const cur = sel.value;
    sel.innerHTML = accts.map(function (a) {
      return '<option value="' + a.no + '">' + U.esc(a.label || a.currency) + " — " + U.money(a.balance, a.currency) + " (" + a.no + ")</option>";
    }).join("");
    if (cur && accts.some(function (a) { return a.no === cur; })) sel.value = cur;
  }

  function railFields() {
    const rail = document.getElementById("rail").value;
    const host = document.getElementById("railFields");
    if (rail === "INTERNAL") {
      host.innerHTML =
        '<div class="field"><label>Recipient Global Pilgrim account</label>' +
        '<input id="toAcct" inputmode="numeric" placeholder="1000001010" maxlength="12">' +
        '<div class="hint">Instant, free, settles in the same ledger.</div></div>' +
        '<div id="toName" class="alert ok tiny mb2 hide"></div>';
      document.getElementById("toAcct").addEventListener("input", U.debounce(function () {
        const v = this.value.trim();
        const r = GP.identity.nameEnquiry(v, "999");
        const box = document.getElementById("toName");
        if (r.ok) { box.classList.remove("hide"); box.innerHTML = "✓ " + U.esc(r.name); }
        else box.classList.add("hide");
      }, 300));
    } else if (rail === "NIP") {
      host.innerHTML =
        '<div class="field"><label>Beneficiary bank</label><select id="nipBank">' +
        GP.BANKS.map(function (b) { return '<option value="' + b.code + '">' + U.esc(b.name) + "</option>"; }).join("") +
        "</select></div>" +
        '<div class="field"><label>Account number (NUBAN)</label><input id="toAcct" inputmode="numeric" maxlength="10" placeholder="0123456789"></div>' +
        '<div class="field"><label>Beneficiary name (from name enquiry)</label><input id="benName" readonly placeholder="Resolve the account first"></div>' +
        '<button class="btn btn-sm btn-block mb2" id="btnResolve">Resolve name</button>';
      document.getElementById("btnResolve").onclick = function () {
        const acct = document.getElementById("toAcct").value.trim();
        const bank = document.getElementById("nipBank").value;
        const r = GP.identity.nameEnquiry(acct, bank);
        if (r.ok) { document.getElementById("benName").value = r.name; U.toast("Name resolved: " + r.name, "ok"); }
        else U.toast(r.message || "Account not found", "err");
      };
    } else if (rail === "SWIFT") {
      host.innerHTML =
        '<div class="field"><label>Beneficiary name</label><input id="benName" placeholder="Full legal name"></div>' +
        '<div class="field-row"><div class="field"><label>IBAN / Account</label><input id="toAcct" placeholder="BH36SGBD79430200012772"></div>' +
        '<div class="field"><label>SWIFT / BIC</label><input id="swift" placeholder="SGBDBHB2" maxlength="11"></div></div>' +
        '<div class="field-row"><div class="field"><label>Correspondent bank</label><select id="intlBank">' +
        GP.INTL_BANKS.map(function (b) { return '<option value="' + b.swift + '">' + U.esc(b.name) + " · " + b.swift + "</option>"; }).join("") +
        "</select></div>" +
        '<div class="field"><label>Country</label><input id="country" placeholder="Bahrain"></div></div>';
    } else {
      host.innerHTML =
        '<div class="field-row"><div class="field"><label>Network</label><select id="net">' +
        ["BEP20 (BSC)", "TRC20 (Tron)", "ERC20 (Ethereum)", "Celo", "Polygon", "Bitcoin", "Pilgrim Engine (PGC)"]
          .map(function (n) { return "<option>" + n + "</option>"; }).join("") +
        "</select></div>" +
        '<div class="field"><label>Asset</label><select id="asset">' +
        ["USDT", "USDC", "BTC", "ETH", "TRX", "CELO", "PGC"].map(function (n) { return "<option>" + n + "</option>"; }).join("") +
        "</select></div></div>" +
        '<div class="field"><label>Destination wallet address</label><input id="toAcct" class="mono" placeholder="0x… / bc1… / T…"></div>';
    }
    quoteFee();
  }

  function feeFor(rail, amount, currency) {
    if (rail === "INTERNAL") return 0;
    if (rail === "NIP") return 50;
    if (rail === "SWIFT") return Math.max(currency === "NGN" ? 15000 : 10, amount * 0.015);
    return Math.max(1, amount * 0.01);
  }

  function quoteFee() {
    const rail = document.getElementById("rail").value;
    const amt = GP.parseAmount(document.getElementById("amount").value);
    const acct = GP.account(document.getElementById("fromAcct").value);
    const cur = acct ? acct.currency : "NGN";
    const fee = feeFor(rail, amt, cur);
    const el = document.getElementById("feeLine");
    if (!el) return;
    if (!amt) { el.textContent = "Fees are quoted before you confirm."; return; }
    el.innerHTML = "Amount <b>" + U.money(amt, cur) + "</b> · fee <b>" + U.money(fee, cur) +
      "</b> · total debit <b>" + U.money(amt + fee, cur) + "</b>" +
      (rail === "INTERNAL" ? " · instant settlement" : " · requires administrator approval");
  }

  function bindTransfer() {
    document.getElementById("rail").addEventListener("change", railFields);
    document.getElementById("amount").addEventListener("input", quoteFee);
    document.getElementById("fromAcct").addEventListener("change", quoteFee);
    railFields();

    document.getElementById("btnSend").addEventListener("click", function () { B.submitTransfer(); });

    document.getElementById("btnEnq").addEventListener("click", function () {
      const acct = document.getElementById("enqAcct").value.trim();
      const bank = document.getElementById("enqBank").value;
      const r = GP.identity.nameEnquiry(acct, bank);
      document.getElementById("enqResult").innerHTML = r.ok
        ? '<div class="alert ok"><b>' + U.esc(r.name) + "</b><br><span class='tiny'>" + U.esc(r.accountNo) + " · " + U.esc(r.bank) + "</span></div>"
        : '<div class="alert bad">' + U.esc(r.message || "Not found") + "</div>";
    });

    document.getElementById("idTest").addEventListener("input", U.debounce(function () {
      const r = GP.identity.resolve(this.value);
      document.getElementById("idTestOut").innerHTML = r.match
        ? '<div class="alert ok mt1"><b>' + U.esc(r.name) + "</b><br><span class='tiny'>" + U.esc(r.message) + "</span></div>"
        : '<div class="alert bad mt1">No identity record found</div>';
    }, 350));
  }

  function bindCard() {
    var acct = document.getElementById("cpAcctNo");
    if (acct) {
      acct.addEventListener("input", function () {
        this.value = this.value.replace(/\D/g, "").slice(0, 10);
      });
      acct.addEventListener("blur", U.debounce(function () {
        if (GP.isAcct(this.value)) B.cardVerify();
      }, 250));
    }
    var no = document.getElementById("cpCardNo");
    if (no) {
      no.addEventListener("input", function () {
        var v = this.value.replace(/\D/g, "").slice(0, 19);
        this.value = v.replace(/(.{4})/g, "$1 ").trim();
      });
    }
    var exp = document.getElementById("cpCardExp");
    if (exp) {
      exp.addEventListener("input", function () {
        var v = this.value.replace(/\D/g, "").slice(0, 4);
        this.value = v.length > 2 ? v.slice(0, 2) + "/" + v.slice(2) : v;
      });
    }
    var cvv = document.getElementById("cpCardCvv");
    if (cvv) cvv.addEventListener("input", function () { this.value = this.value.replace(/\D/g, "").slice(0, 4); });
  }

  B.submitTransfer = function () {
    const rail = document.getElementById("rail").value;
    const fromNo = document.getElementById("fromAcct").value;
    const from = GP.account(fromNo);
    const amount = GP.parseAmount(document.getElementById("amount").value);
    const narration = document.getElementById("narration").value.trim() || "Global Pilgrim transfer";
    const toAcct = (document.getElementById("toAcct") || {}).value || "";
    const benName = (document.getElementById("benName") || {}).value || "";

    if (!from) return U.toast("Select a source account", "err");
    if (!(amount > 0)) return U.toast("Enter a valid amount", "err");
    if (!toAcct.trim()) return U.toast("Enter the destination", "err");
    if (amount > from.available) return U.toast("Insufficient available balance", "err");

    const fee = feeFor(rail, amount, from.currency);

    try {
      if (rail === "INTERNAL") {
        const dest = GP.account(toAcct.trim());
        if (!dest) return U.toast("Recipient account not found in Global Pilgrim", "err");
        if (dest.no === from.no) return U.toast("Cannot send to the same account", "err");
        if (dest.currency !== from.currency) return U.toast("Cross-currency internal transfer — use the Wallet convert tool", "warn");
        const tx = GP.transfer({
          from: from.no, to: dest.no, amount: amount, currency: from.currency,
          narration: narration, type: "TRANSFER", channel: "INTERNAL",
          actor: me.name, meta: { receiverName: GP.customer(dest.customerId).name }
        });
        if (fee > 0) GP.transfer({ from: from.no, to: "4000", amount: fee, currency: from.currency, narration: "Transfer fee", type: "FEE", channel: "SYSTEM" });
        GP.notify(dest.customerId, "Credit alert", U.money(amount, from.currency) + " from " + me.name + ". Ref " + tx.ref, "ok");
        GP.audit("INTERNAL_TRANSFER", U.money(amount, from.currency) + " " + from.no + " → " + dest.no, me.name);
        U.toast("Transfer complete · " + tx.ref, "ok");
        showReceipt(tx, { receiverName: GP.customer(dest.customerId).name, bank: "Global Pilgrim Bank" });
      } else {
        /* external: hold funds, create approval */
        const ref = U.ref();
        GP.transfer({
          from: from.no, to: "2100", amount: amount, currency: from.currency,
          narration: narration, type: "TRANSFER", channel: rail, status: "PENDING",
          actor: me.name, ref: ref,
          meta: { receiverName: benName, destination: toAcct }
        });
        if (fee > 0) GP.transfer({ from: from.no, to: "4000", amount: fee, currency: from.currency, narration: rail + " fee", type: "FEE", channel: "SYSTEM" });

        const ap = GP.approval.create(rail + "_PAYOUT", {
          ref: ref, from: from.no, amount: amount, currency: from.currency,
          receiverName: benName || "External beneficiary",
          destination: toAcct, rail: rail, narration: narration,
          customerId: me.id, fee: fee,
          bank: rail === "NIP" ? GP.bankName((document.getElementById("nipBank") || {}).value) :
            rail === "SWIFT" ? ((document.getElementById("intlBank") || {}).value || "SWIFT") :
              ((document.getElementById("net") || {}).value || "Crypto")
        }, me.name);

        GP.audit("EXTERNAL_PAYMENT_REQUEST", rail + " " + U.money(amount, from.currency) + " → " + toAcct, me.name);
        U.toast("Payment submitted for approval · " + ap.id, "warn", 5000);
        const tx = GP.state.transactions.find(function (t) { return t.ref === ref; });
        if (tx) showReceipt(tx, { receiverName: benName || "External beneficiary", bank: ap.payload.bank });
      }
      renderAll();
      document.getElementById("amount").value = "";
      document.getElementById("narration").value = "";
    } catch (e) {
      U.toast(e.message, "err");
    }
  };

  /* ---------------------------------------------------------
     RECEIPTS / STATEMENTS
     --------------------------------------------------------- */
  function showReceipt(tx, extra) {
    const html = GP.receiptHTML(tx, extra);
    GP.modal.html("Transaction receipt", html,
      '<button class="btn btn-sm" onclick="GP.printNode(document.querySelector(\'#gp-dyn-modal .receipt\').outerHTML)">Print</button>' +
      '<button class="btn btn-sm btn-ghost" onclick="GP.modal.close(\'gp-dyn-modal\')">Close</button>');
  }
  B.receipt = function (id) {
    const tx = GP.state.transactions.find(function (t) { return t.id === id; });
    if (tx) showReceipt(tx);
  };

  B.statement = function () {
    const accts = GP.accountsOf(me.id).map(function (a) { return a.no; });
    const rows = GP.state.transactions.filter(function (t) { return accts.indexOf(t.from) !== -1 || accts.indexOf(t.to) !== -1; });
    const body = '<div class="table-wrap" style="max-height:60vh"><table><thead><tr><th>Date</th><th>Ref</th><th>Type</th><th>Narration</th><th class="num">Amount</th><th>Status</th></tr></thead><tbody>' +
      rows.map(function (t) {
        return "<tr><td class='tiny'>" + U.fmtDate(t.ts) + "</td><td class='mono tiny'>" + U.esc(t.ref) + "</td><td>" + U.esc(t.type) + "</td>" +
          "<td class='muted'>" + U.esc(t.narration) + "</td><td class='num'>" + U.money(t.amount, t.currency) + "</td><td>" + t.status + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    GP.modal.html("Account statement · " + U.esc(me.name), body,
      '<button class="btn btn-sm" onclick="GPBank.exportStatement()">Download CSV</button>' +
      '<button class="btn btn-sm btn-ghost" onclick="GP.modal.close(\'gp-dyn-modal\')">Close</button>', true);
  };

  B.exportStatement = function () {
    const accts = GP.accountsOf(me.id).map(function (a) { return a.no; });
    const rows = [["date", "reference", "type", "from", "to", "narration", "amount", "currency", "status", "channel"]];
    GP.state.transactions.filter(function (t) { return accts.indexOf(t.from) !== -1 || accts.indexOf(t.to) !== -1; })
      .forEach(function (t) { rows.push([t.ts, t.ref, t.type, t.from, t.to, t.narration, t.amount, t.currency, t.status, t.channel]); });
    U.download("global-pilgrim-statement-" + me.gpNo + ".csv", U.csv(rows), "text/csv");
  };

  B.showAddresses = function () {
    const accts = GP.accountsOf(me.id);
    const body = '<div class="grid g2">' + accts.map(function (a) {
      return '<div class="card flat"><div class="card-t">' + U.esc(a.currency) + " · " + U.esc(a.no) + "</div>" +
        '<div class="tiny mute2 mt1">Network</div><div class="mono tiny">' + U.esc(a.addresses.network) + "</div>" +
        '<div class="tiny mute2 mt2">Receive</div><div class="code" style="font-size:.7rem">' + U.esc(a.addresses.receive) + "</div>" +
        '<div class="tiny mute2 mt2">Send</div><div class="code" style="font-size:.7rem">' + U.esc(a.addresses.send) + "</div>" +
        '<div class="row mt1" style="gap:.3rem"><button class="btn btn-xs" onclick="GP.util.copy(\'' + a.addresses.receive + '\')">Copy receive</button>' +
        '<span class="badge ' + (a.addresses.status === "ONCHAIN" ? "ok" : "warn") + '">' + a.addresses.status + "</span></div></div>";
    }).join("") + "</div>";
    GP.modal.html("Sending &amp; receiving addresses", body,
      '<button class="btn btn-sm btn-ghost" onclick="GP.modal.close(\'gp-dyn-modal\')">Close</button>', true);
  };

  /* ---------------------------------------------------------
     ADMIN ACTIONS
     --------------------------------------------------------- */
  B.credit = function (customerId) { adjust(customerId, "CREDIT"); };
  B.debit = function (customerId) { adjust(customerId, "DEBIT"); };

  function adjust(customerId, dir) {
    if (!isMaster) return U.toast("Administrator only", "err");
    const c = GP.customer(customerId);
    const accts = GP.accountsOf(customerId);
    const body =
      '<div class="alert info tiny mb2">' + (dir === "CREDIT" ? "Credit" : "Debit") + " <b>" + U.esc(c.name) + "</b>. " +
      (dir === "CREDIT" ? "Funds are posted against the settlement asset and credited to the customer." : "Funds are removed from the customer and posted to settlement.") + "</div>" +
      '<div class="field"><label>Account</label><select id="adjAcct">' +
      accts.map(function (a) { return '<option value="' + a.no + '">' + a.currency + " — " + a.no + " (" + U.money(a.balance, a.currency) + ")</option>"; }).join("") +
      "</select></div>" +
      '<div class="field"><label>Amount</label><input id="adjAmt" inputmode="decimal" placeholder="0.00"></div>' +
      '<div class="field"><label>Reason / narration</label><input id="adjNote" placeholder="Administrative adjustment"></div>';
    GP.modal.html((dir === "CREDIT" ? "Credit account" : "Debit account"), body,
      '<button class="btn btn-ghost btn-sm" onclick="GP.modal.close(\'gp-dyn-modal\')">Cancel</button>' +
      '<button class="btn ' + (dir === "CREDIT" ? "btn-ok" : "btn-danger") + ' btn-sm" onclick="GPBank.doAdjust(\'' + customerId + '\',\'' + dir + '\')">Post ' + dir.toLowerCase() + "</button>");
  }

  B.doAdjust = function (customerId, dir) {
    const acct = GP.account(document.getElementById("adjAcct").value);
    const amt = GP.parseAmount(document.getElementById("adjAmt").value);
    const note = document.getElementById("adjNote").value.trim() || "Administrative adjustment";
    if (!acct || !(amt > 0)) return U.toast("Enter a valid amount", "err");
    try {
      if (dir === "CREDIT") {
        GP.transfer({ from: "1000", to: acct.no, amount: amt, currency: acct.currency, type: "CREDIT", channel: "ADMIN", narration: note, actor: GP.OWNER.name, force: true });
        GP.notify(customerId, "Credit alert", U.money(amt, acct.currency) + " credited to " + acct.no + ". " + note, "ok");
      } else {
        GP.transfer({ from: acct.no, to: "1000", amount: amt, currency: acct.currency, type: "DEBIT", channel: "ADMIN", narration: note, actor: GP.OWNER.name, force: true });
        GP.notify(customerId, "Debit alert", U.money(amt, acct.currency) + " debited from " + acct.no + ". " + note, "bad");
      }
      GP.audit("ADMIN_" + dir, U.money(amt, acct.currency) + " on " + acct.no + " — " + note, GP.OWNER.name);
      U.toast(dir + " posted", "ok");
      GP.modal.close("gp-dyn-modal");
      renderAll();
    } catch (e) { U.toast(e.message, "err"); }
  };

  B.toggleFreeze = function (customerId) {
    if (!isMaster) return;
    const st = GP.auth.freeze(customerId, "Administrative control from bank console");
    U.toast("Account " + st.toLowerCase(), st === "FROZEN" ? "warn" : "ok");
    renderAll();
  };

  B.deposit = function () {
    const accts = GP.accountsOf(me.id);
    const body =
      '<div class="alert info tiny mb2">Deposits are credited only after the administrator confirms receipt. ' +
      "The Global Pilgrim Engine API is the primary gateway; NOWPayments, BTCPay, Cryptomus and Binance Pay are fallbacks.</div>" +
      '<div class="field"><label>Destination account</label><select id="depAcct">' +
      accts.map(function (a) { return '<option value="' + a.no + '">' + a.currency + " — " + a.no + "</option>"; }).join("") +
      "</select></div>" +
      '<div class="field"><label>Amount</label><input id="depAmt" inputmode="decimal" placeholder="0.00"></div>' +
      '<div class="field"><label>Method</label><select id="depMethod">' +
      ["Global Pilgrim Engine (primary)", "Bank transfer (NIP)", "Card", "USDT BEP20", "USDT TRC20", "Bitcoin", "Binance Pay", "Western Union", "PayPal"]
        .map(function (m) { return "<option>" + m + "</option>"; }).join("") +
      "</select></div>" +
      '<div class="field"><label>Reference / hash (optional)</label><input id="depRef" class="mono" placeholder="Tx hash or teller reference"></div>';
    GP.modal.html("Deposit request", body,
      '<button class="btn btn-ghost btn-sm" onclick="GP.modal.close(\'gp-dyn-modal\')">Cancel</button>' +
      '<button class="btn btn-gold btn-sm" onclick="GPBank.doDeposit()">Submit deposit</button>');
  };

  B.doDeposit = function () {
    const acct = GP.account(document.getElementById("depAcct").value);
    const amt = GP.parseAmount(document.getElementById("depAmt").value);
    const method = document.getElementById("depMethod").value;
    const ref = document.getElementById("depRef").value.trim();
    if (!acct || !(amt > 0)) return U.toast("Enter a valid amount", "err");
    GP.approval.create("DEPOSIT", {
      to: acct.no, amount: amt, currency: acct.currency, rail: method,
      destination: acct.no, receiverName: me.name, customerId: me.id,
      narration: "Deposit via " + method + (ref ? " · " + ref : ""), ref: U.ref()
    }, me.name);
    GP.audit("DEPOSIT_REQUEST", U.money(amt, acct.currency) + " via " + method, me.name);
    U.toast("Deposit submitted — credited after administrator confirmation", "warn", 5000);
    GP.modal.close("gp-dyn-modal");
    renderAll();
  };

  B.goTab = function (id) {
    document.querySelectorAll(".tab").forEach(function (t) {
      t.classList.toggle("active", t.getAttribute("data-tab") === id);
    });
    document.querySelectorAll(".panel").forEach(function (p) { p.classList.remove("active"); });
    const p = document.getElementById(id);
    if (p) p.classList.add("active");
  };


  /* =========================================================
     CARD PAYMENTS  (card name, number, expiry, CVV +
     account number, bank name, owner name, amount + verification)
     ========================================================= */
  function cardBrand(num) {
    var n = String(num || "").replace(/\D/g, "");
    if (/^4/.test(n)) return "Visa";
    if (/^(5[1-5]|2[2-7])/.test(n)) return "Mastercard";
    if (/^(506|507|650|655)/.test(n)) return "Verve";
    if (/^3[47]/.test(n)) return "American Express";
    if (/^6/.test(n)) return "Discover";
    return "Card";
  }

  function luhn(num) {
    var n = String(num || "").replace(/\D/g, "");
    if (n.length < 13 || n.length > 19) return false;
    var sum = 0, alt = false;
    for (var i = n.length - 1; i >= 0; i--) {
      var d = parseInt(n.charAt(i), 10);
      if (alt) { d *= 2; if (d > 9) d -= 9; }
      sum += d; alt = !alt;
    }
    return sum % 10 === 0;
  }

  function validExpiry(v) {
    var m = /^(\d{2})\s*\/\s*(\d{2})$/.exec(String(v || "").trim());
    if (!m) return false;
    var mm = parseInt(m[1], 10), yy = parseInt(m[2], 10);
    if (mm < 1 || mm > 12) return false;
    var now = new Date();
    var exp = new Date(2000 + yy, mm, 1);
    return exp > now;
  }

  function cardRead() {
    var g = function (id) { var el = document.getElementById(id); return el ? String(el.value || "").trim() : ""; };
    return {
      cardName: g("cpCardName"),
      cardNo: g("cpCardNo").replace(/\s+/g, ""),
      cardExp: g("cpCardExp"),
      cardCvv: g("cpCardCvv"),
      acctNo: g("cpAcctNo").replace(/\D/g, ""),
      bank: g("cpBank"),
      owner: g("cpOwner"),
      amount: GP.parseAmount(g("cpAmount")),
      currency: g("cpCur") || "NGN",
      dir: g("cpDir") || "IN",
      note: g("cpNote")
    };
  }

  function cardPaint(d, verified) {
    var bankName = d.bank === "999" ? "Global Pilgrim Bank" : GP.bankName(d.bank);
    var host = document.getElementById("cpResult");
    if (host) {
      host.innerHTML =
        '<div class="kv"><span>Account number</span><b class="mono">' + U.esc(d.acctNo || "\u2014") + "</b></div>" +
        '<div class="kv"><span>Bank</span><b>' + U.esc(bankName) + "</b></div>" +
        '<div class="kv"><span>Account owner</span><b>' + U.esc(d.owner || "\u2014") + "</b></div>" +
        '<div class="kv"><span>Amount</span><b>' + (d.amount > 0 ? U.money(d.amount, d.currency) : "\u2014") + "</b></div>" +
        '<div class="kv"><span>Card</span><b>' + U.esc(cardBrand(d.cardNo) + (d.cardNo ? " \u2022\u2022\u2022\u2022 " + d.cardNo.slice(-4) : "")) + "</b></div>";
    }
    var st = document.getElementById("cpState");
    if (st) {
      st.textContent = verified === "manual" ? "manual entry" : verified ? "verified" : "not verified";
      st.className = "badge " + (verified === "manual" ? "warn" : verified ? "ok" : "");
    }
  }

  B.cardVerify = function () {
    var d = cardRead();
    var out = document.getElementById("cpVerifyOut");
    if (!GP.isAcct(d.acctNo)) {
      if (out) out.innerHTML = '<div class="alert bad">Account number must be exactly 10 digits.</div>';
      return U.toast("Account number must be 10 digits", "err");
    }
    var r = GP.identity.nameEnquiry(d.acctNo, d.bank);
    if (r && r.ok) {
      var ownerEl = document.getElementById("cpOwner");
      if (ownerEl && !ownerEl.value) ownerEl.value = r.name;
      d.owner = (ownerEl ? ownerEl.value : "") || r.name;
      cardPaint(d, true);
      if (out) out.innerHTML = '<div class="alert ok"><b>' + U.esc(r.name) + "</b><br><span class='tiny'>" +
        U.esc(r.accountNo) + " \u00b7 " + U.esc(r.bank) + " \u00b7 name enquiry successful</span></div>";
      GP.audit("CARD_NAME_ENQUIRY", "Verified " + d.acctNo + " \u2192 " + r.name, me ? me.name : "SYSTEM");
    } else {
      cardPaint(d, false);
      if (out) out.innerHTML = '<div class="alert bad">No name enquiry record for <b>' + U.esc(d.acctNo) +
        "</b>. Use <b>Enter beneficiary manually</b> to supply the account owner name yourself.</div>";
    }
  };

  B.cardManual = function () {
    var d = cardRead();
    var opts = GP.BANKS.map(function (b) {
      return '<option value="' + b.code + '"' + (b.code === d.bank ? " selected" : "") + ">" + U.esc(b.name) + "</option>";
    }).join("");
    var body =
      '<div class="alert info tiny mb2">Manual entry is sealed into the payment record and printed on the receipt. ' +
      "Use it only when the automatic name enquiry returns nothing.</div>" +
      '<div class="field"><label>Account number (10 digits)</label><input id="mnAcct" inputmode="numeric" maxlength="10" value="' + U.esc(d.acctNo) + '"></div>' +
      '<div class="field"><label>Bank name</label><select id="mnBank">' + opts + "</select></div>" +
      '<div class="field"><label>Account owner name</label><input id="mnOwner" value="' + U.esc(d.owner) + '" placeholder="Beneficiary full name"></div>' +
      '<div class="field"><label>Amount</label><input id="mnAmt" inputmode="decimal" value="' + (d.amount || "") + '"></div>';
    GP.modal.html("Manual beneficiary entry", body,
      '<button class="btn btn-ghost btn-sm" onclick="GP.modal.close(\'gp-dyn-modal\')">Cancel</button>' +
      '<button class="btn btn-gold btn-sm" onclick="GPBank.cardManualSave()">Save beneficiary</button>');
  };

  B.cardManualSave = function () {
    var g = function (id) { var el = document.getElementById(id); return el ? String(el.value || "").trim() : ""; };
    var acct = g("mnAcct").replace(/\D/g, "");
    var owner = g("mnOwner");
    if (!GP.isAcct(acct)) return U.toast("Account number must be exactly 10 digits", "err");
    if (!owner) return U.toast("Enter the account owner name", "err");
    var set = function (id, v) { var el = document.getElementById(id); if (el) el.value = v; };
    set("cpAcctNo", acct); set("cpBank", g("mnBank")); set("cpOwner", owner); set("cpAmount", g("mnAmt"));
    var d = cardRead();
    cardPaint(d, "manual");
    var out = document.getElementById("cpVerifyOut");
    if (out) out.innerHTML = '<div class="alert warn">Beneficiary entered manually \u2014 the administrator will confirm before value moves.</div>';
    GP.modal.close("gp-dyn-modal");
    U.toast("Manual beneficiary saved", "ok");
  };

  B.cardPay = function () {
    var d = cardRead();
    if (!d.cardName) return U.toast("Enter the cardholder name", "err");
    if (!luhn(d.cardNo)) return U.toast("Card number is not valid", "err");
    if (!validExpiry(d.cardExp)) return U.toast("Expiry date must be MM/YY and in the future", "err");
    if (!/^\d{3,4}$/.test(d.cardCvv)) return U.toast("CVV must be 3 or 4 digits", "err");
    if (!GP.isAcct(d.acctNo)) return U.toast("Account number must be exactly 10 digits", "err");
    if (!d.owner) return U.toast("Enter or verify the account owner name", "err");
    if (!(d.amount > 0)) return U.toast("Enter a valid amount", "err");

    var bankName = d.bank === "999" ? "Global Pilgrim Bank" : GP.bankName(d.bank);
    var last4 = d.cardNo.slice(-4);
    var brand = cardBrand(d.cardNo);
    var ref = U.ref();
    var payload = {
      acctNo: d.acctNo, bankCode: d.bank, bankName: bankName, owner: d.owner,
      amount: d.amount, currency: d.currency, direction: d.dir,
      cardName: d.cardName, cardLast4: last4, cardBrand: brand, cardExp: d.cardExp,
      narration: d.note || ("Card " + (d.dir === "IN" ? "deposit" : "payout") + " \u00b7 " + brand + " \u2022\u2022\u2022\u2022 " + last4),
      customerId: me.id, ref: ref
    };

    if (d.dir === "OUT") {
      var src = GP.accountsOf(me.id).find(function (a) { return a.currency === d.currency; });
      if (!src) return U.toast("You have no " + d.currency + " account", "err");
      if (d.amount > src.available) return U.toast("Insufficient available balance", "err");
      try {
        GP.transfer({
          from: src.no, to: "2100", amount: d.amount, currency: d.currency,
          narration: payload.narration, type: "CARD_PAYOUT", channel: "CARD",
          status: "PENDING", actor: me.name, ref: ref,
          meta: { receiverName: d.owner, destination: d.acctNo, bank: bankName, cardLast4: last4 }
        });
      } catch (e) { return U.toast(e.message, "err"); }
      payload.from = src.no;
    }

    var a = GP.approval.create("CARD_" + (d.dir === "IN" ? "DEPOSIT" : "PAYOUT"), payload, me.name);

    /* card metadata: only last four digits are retained */
    GP.state.cards = GP.state.cards || [];
    GP.state.cards.unshift({
      id: U.uid("CRD"), ts: U.now(), customerId: me.id, name: d.cardName,
      brand: brand, last4: last4, exp: d.cardExp, holder: me.name,
      account: d.acctNo, bank: bankName, approvalId: a.id
    });
    GP.save();

    GP.audit("CARD_PAYMENT", U.money(d.amount, d.currency) + " " + brand + " \u2022\u2022\u2022\u2022 " + last4 +
      " \u2192 " + d.acctNo + " (" + bankName + ") \u00b7 " + a.id, me.name);
    GP.notify(me.id, "Card payment submitted",
      U.money(d.amount, d.currency) + " to " + d.owner + " \u00b7 " + bankName + " \u00b7 awaiting approval. Ref " + ref, "warn");

    cardPaint(d, true);
    var out = document.getElementById("cpVerifyOut");
    if (out) out.innerHTML = '<div class="alert ok"><b>Card payment submitted</b><br><span class="tiny">' +
      U.esc(a.id) + " \u00b7 " + U.esc(ref) + " \u00b7 " + (d.dir === "IN" ? "credited after administrator approval" : "debited and released after approval") +
      "</span></div>";

    /* sealed receipt of the card payment */
    var receipt = '<div class="receipt">' +
      '<div class="r-head"><h4>GLOBAL PILGRIM</h4><div style="font-size:.7rem;letter-spacing:.14em">CARD PAYMENT RECEIPT</div></div>' +
      '<div class="r-row"><span>Reference</span><b>' + U.esc(ref) + "</b></div>" +
      '<div class="r-row"><span>Date / Time</span><b>' + U.fmtDate(U.now()) + "</b></div>" +
      '<div class="r-row"><span>Cardholder</span><b>' + U.esc(d.cardName) + "</b></div>" +
      '<div class="r-row"><span>Card</span><b>' + U.esc(brand) + " \u2022\u2022\u2022\u2022 " + U.esc(last4) + " \u00b7 exp " + U.esc(d.cardExp) + "</b></div>" +
      '<div class="r-row"><span>Account number</span><b class="mono">' + U.esc(d.acctNo) + "</b></div>" +
      '<div class="r-row"><span>Bank name</span><b>' + U.esc(bankName) + "</b></div>" +
      '<div class="r-row"><span>Account owner</span><b>' + U.esc(d.owner) + "</b></div>" +
      '<div class="r-row"><span>Direction</span><b>' + (d.dir === "IN" ? "Card deposit" : "Card payout") + "</b></div>" +
      '<div class="r-total"><span>TOTAL</span><span>' + U.money(d.amount, d.currency) + "</span></div>" +
      '<div class="r-seal">SEALED & SIGNED BY GLOBAL PILGRIM ENGINE<br>STATUS: PENDING ADMINISTRATOR APPROVAL</div>' +
      "</div>";
    GP.modal.html("Card payment receipt", receipt,
      '<button class="btn btn-gold btn-sm" onclick="GP.modal.close(\'gp-dyn-modal\')">Done</button>');

    renderAll();
  };

  /* =========================================================
     SEALED TRANSACTION REGISTER (tamper-evident vault)
     ========================================================= */
  B.toggleVault = function () {
    if (GP.vault.unlocked()) {
      GP.vault.lock();
      paintVault(false);
      U.toast("Transaction register re-sealed", "ok");
      return;
    }
    var body =
      '<div class="alert info tiny mb2">The register is hash-chained and mirrored. Unlocking is required before entries are displayed.</div>' +
      '<div class="field"><label>' + (isMaster ? "Authenticator code (6 digits)" : "Account PIN (4 digits)") + "</label>" +
      '<input id="vaultCode" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="' +
      (isMaster ? "123456" : "0000") + '"></div>';
    GP.modal.html("Unlock transaction register", body,
      '<button class="btn btn-ghost btn-sm" onclick="GP.modal.close(\'gp-dyn-modal\')">Cancel</button>' +
      '<button class="btn btn-gold btn-sm" onclick="GPBank.vaultUnlock()">Unlock</button>');
  };

  B.vaultUnlock = async function () {
    var el = document.getElementById("vaultCode");
    var code = el ? String(el.value || "").trim() : "";
    var ok = false;
    if (isMaster) {
      ok = await GP.auth.verifyTotp(code);
    } else {
      ok = code === String((me && me.pin) || "0000");
    }
    if (!ok) {
      GP.audit("VAULT_UNLOCK_FAILED", "Rejected unlock attempt", me ? me.name : "SYSTEM");
      return U.toast("Invalid code \u2014 register stays sealed", "err");
    }
    GP.vault.unlock();
    GP.modal.close("gp-dyn-modal");
    paintVault(true);
    GP.audit("VAULT_UNLOCKED", "Transaction register opened for viewing", me ? me.name : "SYSTEM");
    U.toast("Register unlocked for 30 minutes", "ok");
  };

  function paintVault(open) {
    var lock = document.getElementById("txVault");
    var bodyEl = document.getElementById("txVaultBody");
    var btn = document.getElementById("btnVault");
    if (lock) lock.classList.toggle("hide", !!open);
    if (bodyEl) bodyEl.classList.toggle("hide", !open);
    if (btn) btn.textContent = open ? "Re-seal ledger" : "Unlock ledger";
    if (open) renderTx();
  }

  document.addEventListener("DOMContentLoaded", B.boot);
})(window);
