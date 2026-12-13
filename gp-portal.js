/* =====================================================================
   GLOBAL PILGRIM — SECTION G · CUSTOMER PORTAL ENGINE
   Detachable customer-facing application.
   NO administrative function is exposed here. The portal talks to the
   Global Pilgrim state layer through the same public API surface the
   network gateway publishes (/api/gpb/...), never to the admin console.
   ===================================================================== */
(function () {
  "use strict";

  var U = GP.util;
  var A = GP.auth;
  var P = (window.GPPortal = {});

  var ME = null;                 /* signed-in customer record            */
  var DOCS = { passport: null, idDoc: null, selfie: null };
  var PRICES = null;
  var NGN_PER_USD = 1538.46;

  function $(id) { return document.getElementById(id); }
  function val(id) { var e = $(id); return e ? String(e.value || "").trim() : ""; }
  function checked(id) { var e = $(id); return !!(e && e.checked); }

  /* ------------------------------------------------------------------
     IMAGE COMPRESSION
     Registration documents are shrunk to a sane size before being
     written to the browser vault so a 5 MB phone photo never blows the
     localStorage quota.
     ------------------------------------------------------------------ */
  function shrink(file, maxW, quality) {
    return new Promise(function (resolve, reject) {
      if (!file) return reject(new Error("No file"));
      if (!/^image\//.test(file.type)) return reject(new Error("Only image files are accepted"));
      if (file.size > 5 * 1024 * 1024) return reject(new Error("File is larger than 5 MB"));
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("Could not read the file")); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error("Unreadable image")); };
        img.onload = function () {
          var w = img.width, h = img.height;
          if (w > maxW) { h = Math.round(h * (maxW / w)); w = maxW; }
          var cv = document.createElement("canvas");
          cv.width = w; cv.height = h;
          var cx = cv.getContext("2d");
          cx.fillStyle = "#0a1428";
          cx.fillRect(0, 0, w, h);
          cx.drawImage(img, 0, 0, w, h);
          resolve(cv.toDataURL("image/jpeg", quality || 0.72));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ------------------------------------------------------------------
     BOOT
     ------------------------------------------------------------------ */
  P.init = async function () {
    await GP.init();
    try { PRICES = await GP.prices.get(); } catch (e) { PRICES = GP.prices.fallback; }
    var p = PRICES || {};
    NGN_PER_USD = p.NGN ? (1 / p.NGN) : 1538.46;

    wireAuthTabs();
    wireRegistration();
    wireLogin();
    wireDashboard();

    var s = GP.getSession();
    if (s && (s.role === "customer" || s.role === "master")) {
      var c = GP.customer(s.customerId);
      if (c) { ME = c; openDashboard(); return; }
    }
    $("authView").style.display = "";
    $("dashView").style.display = "none";
  };

  /* ------------------------------------------------------------------
     AUTH TABS
     ------------------------------------------------------------------ */
  function wireAuthTabs() {
    var tabs = $("authTabs");
    if (!tabs) return;
    tabs.addEventListener("click", function (e) {
      var b = e.target.closest(".tab");
      if (!b) return;
      Array.prototype.forEach.call(tabs.querySelectorAll(".tab"), function (t) {
        t.classList.toggle("active", t === b);
      });
      var target = b.getAttribute("data-tab");
      ["p-login", "p-register"].forEach(function (id) {
        var p = $(id);
        if (p) p.classList.toggle("active", id === target);
      });
    });
  }

  /* ------------------------------------------------------------------
     OWNER IDENTITY DETECTION
     The moment the owner's BVN, NIN, phone or Global Pilgrim number is
     typed, the name field locks to his legal name.
     ------------------------------------------------------------------ */
  function ownerProbe() {
    var probe = val("rgBvn") || val("rgNin") || val("rgPhone");
    var hit = probe ? GP.identity.resolve(probe) : null;
    var hint = $("ownerHint");
    var nameEl = $("rgName");
    if (hit && hit.owner) {
      if (hint) { hint.style.display = ""; hint.innerHTML = "<b>Owner credentials detected.</b> This account will be registered under <b>" + U.esc(GP.OWNER.name) + "</b> and linked to the master account " + U.esc(GP.OWNER.gpNo) + "."; }
      if (nameEl) { nameEl.value = GP.OWNER.name; nameEl.readOnly = true; }
    } else {
      if (hint) hint.style.display = "none";
      if (nameEl && nameEl.readOnly) { nameEl.readOnly = false; }
    }
  }

  /* ------------------------------------------------------------------
     REGISTRATION
     ------------------------------------------------------------------ */
  function wireRegistration() {
    ["rgBvn", "rgNin", "rgPhone"].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener("blur", ownerProbe);
      if (el) el.addEventListener("input", U.debounce(ownerProbe, 350));
    });

    /* upload boxes */
    Array.prototype.forEach.call(document.querySelectorAll(".upload-box input[type=file]"), function (inp) {
      inp.addEventListener("change", async function () {
        var box = inp.closest(".upload-box");
        var prev = box.querySelector(".ub-prev");
        var doc = inp.getAttribute("data-doc");
        var f = inp.files && inp.files[0];
        if (!f) return;
        try {
          var dataUrl = await shrink(f, 720, 0.72);
          var key = doc === "id" ? "idDoc" : doc;
          DOCS[key] = { name: f.name, type: f.type, size: f.size, data: dataUrl, at: U.now() };
          if (prev) { prev.src = dataUrl; }
          box.classList.add("filled");
          U.toast("Attached: " + doc, "ok");
        } catch (err) {
          U.toast(err.message || "Upload failed", "err");
          inp.value = "";
        }
      });
    });

    var btn = $("btnRegister");
    if (btn) btn.addEventListener("click", doRegister);
  }

  async function doRegister() {
    var btn = $("btnRegister");
    var out = $("regOut");
    var full = val("rgName");

    if (!full) { U.toast("Enter your full name", "err"); return; }
    var parts = full.split(/\s+/).filter(Boolean);
    if (parts.length < 2) { U.toast("Enter first and last name", "err"); return; }

    var d = {
      firstName: parts[0],
      middleName: parts.length > 2 ? parts.slice(1, -1).join(" ") : "",
      lastName: parts[parts.length - 1],
      email: val("rgEmail"),
      phone: val("rgPhone"),
      dob: val("rgDob"),
      nationality: val("rgNat") || "Nigerian",
      state: "",
      city: val("rgCity"),
      address: val("rgAddr"),
      bvn: val("rgBvn"),
      nin: val("rgNin"),
      password: val("rgPass"),
      confirm: val("rgPass2"),
      wallet: val("rgWallet"),
      network: val("rgNet"),
      docs: DOCS,
      consent: checked("rgConsent") && checked("rgTerms")
    };

    if (!DOCS.passport) { U.toast("Attach a passport photograph", "err"); return; }
    if (!DOCS.idDoc) { U.toast("Attach a government ID", "err"); return; }

    btn.disabled = true;
    btn.textContent = "Creating your account…";
    if (out) out.innerHTML = "";

    try {
      var res = await A.register(d);
      if (!res.ok) {
        if (out) out.innerHTML = '<div class="alert err"><b>Please fix the following:</b><ul style="margin:.4rem 0 0 1.1rem">' +
          res.errors.map(function (e) { return "<li>" + U.esc(e) + "</li>"; }).join("") + "</ul></div>";
        U.toast("Registration incomplete", "err");
        return;
      }

      var acct = GP.account(res.account);
      var cust = res.customer;
      if (d.wallet) {
        cust.linkedWallets = [{ address: d.wallet, network: d.network || "BEP20", addedAt: U.now(), primary: true }];
      }
      GP.audit("PORTAL_REGISTRATION", cust.name + " opened " + res.account + " from the customer portal", cust.name);
      GP.save(true);

      var usdAcct = GP.accountsOf(cust.id).find(function (a) { return a.currency === "USD"; });
      var usdNo = usdAcct ? usdAcct.no : "—";
      if (out) {
        out.innerHTML =
          '<div class="alert ok">' +
          '<b>Account created successfully.</b>' +
          '<div class="kv mt1"><span>Name</span><b>' + U.esc(cust.name) + '</b></div>' +
          '<div class="kv"><span>NGN account number</span><b class="mono">' + U.esc(res.account) + '</b></div>' +
          '<div class="kv"><span>USD account number</span><b class="mono">' + U.esc(usdNo) + '</b></div>' +
          '<div class="kv"><span>Wallet ID</span><b class="mono">' + U.esc(acct ? acct.walletId : "—") + '</b></div>' +
          '<div class="kv"><span>Receive address</span><b class="mono" style="font-size:.7rem">' + U.esc(acct && acct.addresses ? acct.addresses.receive : "—") + '</b></div>' +
          '<div class="kv"><span>KYC</span><b>' + U.esc(cust.kyc.level) + ' · pending review</b></div>' +
          '</div>' +
          '<button class="btn btn-gold block mt1" id="btnGoDash">Continue to my dashboard →</button>';
        var go = $("btnGoDash");
        if (go) go.addEventListener("click", async function () {
          var lg = await A.customerLogin(d.email, d.password);
          if (lg.ok) { ME = GP.customer(lg.session.customerId); openDashboard(); }
          else U.toast(lg.message || "Sign in failed", "err");
        });
      }
      U.toast("Welcome to Global Pilgrim", "ok");
    } catch (err) {
      if (out) out.innerHTML = '<div class="alert err">' + U.esc(err.message || "Registration failed") + "</div>";
      U.toast(err.message || "Registration failed", "err");
    } finally {
      btn.disabled = false;
      btn.textContent = "Create my account";
    }
  }

  /* ------------------------------------------------------------------
     LOGIN
     ------------------------------------------------------------------ */
  function wireLogin() {
    var btn = $("btnLogin");
    if (!btn) return;
    btn.addEventListener("click", doLogin);
    ["lgId", "lgPass"].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener("keydown", function (e) { if (e.key === "Enter") doLogin(); });
    });
  }

  async function doLogin() {
    var btn = $("btnLogin");
    btn.disabled = true;
    btn.textContent = "Signing in…";
    try {
      var r = await A.customerLogin(val("lgId"), val("lgPass"));
      if (!r.ok) { U.toast(r.message || "Sign in failed", "err"); return; }
      ME = GP.customer(r.session.customerId);
      if (!ME) { U.toast("Account record missing", "err"); return; }
      U.toast("Welcome back, " + ME.name.split(" ")[0], "ok");
      openDashboard();
    } catch (e) {
      U.toast(e.message || "Sign in failed", "err");
    } finally {
      btn.disabled = false;
      btn.textContent = "Sign in";
    }
  }

  /* ------------------------------------------------------------------
     DASHBOARD
     ------------------------------------------------------------------ */
  function openDashboard() {
    $("authView").style.display = "none";
    $("dashView").style.display = "";
    renderAll();
  }

  function wireDashboard() {
    var nav = $("pNav");
    if (nav) {
      nav.addEventListener("click", function (e) {
        var b = e.target.closest(".pn");
        if (!b) return;
        P.go(b.getAttribute("data-tab"));
      });
    }
    var out = $("btnLogout");
    if (out) out.addEventListener("click", function () {
      GP.audit("PORTAL_LOGOUT", "Customer portal session closed", ME ? ME.name : "");
      GP.session = null;
      try { localStorage.removeItem(GP.SESSION_KEY); } catch (e) { }
      ME = null;
      $("dashView").style.display = "none";
      $("authView").style.display = "";
      $("lgPass").value = "";
    });

    var kind = $("tKind");
    if (kind) kind.addEventListener("change", renderDestFields);

    var btnT = $("btnTransfer");
    if (btnT) btnT.addEventListener("click", doTransfer);

    var btnX = $("btnExportStmt");
    if (btnX) btnX.addEventListener("click", exportStatement);

    var btnM = $("btnMsg");
    if (btnM) btnM.addEventListener("click", sendMessage);

    GP.on("tx", function (tx) {
      if (!ME) return;
      if (mine(tx.from) || mine(tx.to)) renderAll();
    });
  }

  P.go = function (tab) {
    Array.prototype.forEach.call(document.querySelectorAll("#pNav .pn"), function (b) {
      b.classList.toggle("active", b.getAttribute("data-tab") === tab);
    });
    Array.prototype.forEach.call(document.querySelectorAll(".portal-main .panel"), function (p) {
      p.classList.toggle("active", p.id === tab);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  function myAccounts() { return GP.accountsOf(ME.id); }
  function mine(no) {
    if (!no) return false;
    return myAccounts().some(function (a) { return a.no === no; });
  }
  function primary() {
    var a = myAccounts();
    return a.find(function (x) { return x.currency === "NGN"; }) || a[0];
  }
  function sym(c) { return (GP.CUR[c] && GP.CUR[c].sym) || ""; }

  function toNGN(amount, cur) {
    if (cur === "NGN") return Number(amount || 0);
    var usd = (PRICES && PRICES[cur] !== undefined) ? PRICES[cur] : 1;
    return Number(amount || 0) * usd * NGN_PER_USD;
  }

  function renderAll() {
    if (!ME) return;
    ME = GP.customer(ME.id) || ME;
    renderHeader();
    renderHome();
    renderTransfer();
    renderWallets();
    renderHistory();
    renderProfile();
    renderDocs();
    renderMessages();
  }

  function renderHeader() {
    var initials = ME.name.split(/\s+/).map(function (w) { return w[0]; }).join("").slice(0, 2).toUpperCase();
    $("pAvatar").textContent = initials;
    $("pName").textContent = ME.name;
    var p = primary();
    $("pNo").textContent = (primary() ? primary().no : "—") + " · GP" + ME.gpNo;
    if (primary()) $("pNo").textContent = primary().no + " · GP No. " + ME.gpNo;
  }

  function renderHome() {
    var accts = myAccounts();
    var total = myAccounts().reduce(function (s, a) { return s + toNGN(a.available, a.currency); }, 0);
    var p = primary();

    $("pBalance").textContent = "₦" + U.num(toNGN(primary() ? primary().available : 0, primary() ? primary().currency : "NGN"), 2);
    $("pSub").textContent = "Total across " + myAccounts().length + " accounts · " + U.money(toNGN(0, "NGN") + total, "NGN");
    $("pAcct").textContent = primary() ? primary().no : "—";
    $("pWalletId").textContent = primary() ? primary().walletId : "—";
    $("pKyc").textContent = (ME.kyc && ME.kyc.level ? ME.kyc.level : "TIER 1") + (ME.kyc && ME.kyc.verified ? " ✓" : " · pending");
    var st = $("pStatus");
    st.textContent = ME.status;
    st.style.color = ME.status === "ACTIVE" ? "var(--green)" : "var(--red)";

    /* stats */
    var txs = myTx();
    var inflow = txs.filter(function (t) { return mine(t.to); }).reduce(function (s, t) { return s + toNGN(t.amount, t.currency); }, 0);
    var outflow = txs.filter(function (t) { return mine(t.from); }).reduce(function (s, t) { return s + toNGN(t.amount, t.currency); }, 0);
    var pend = txs.filter(function (t) { return t.status === "PENDING"; }).length;

    $("pStats").innerHTML = [
      stat("Accounts held", String(accts.length), accts.map(function (a) { return a.currency; }).join(" · ")),
      stat("Money in", "₦" + U.num(inflow, 2), "Across all currencies"),
      stat("Money out", "₦" + U.num(outflow, 2), "Across all currencies"),
      stat("Pending", String(pend), pend ? "Awaiting payment desk" : "Nothing outstanding")
    ].join("");

    /* recent */
    var rows = txs.slice(0, 8).map(function (t) {
      var dir = mine(t.to) ? "in" : "out";
      var sign = dir === "in" ? "+" : "−";
      var cls = dir === "in" ? "pos" : "neg";
      return "<tr>" +
        "<td>" + U.fmtDate(t.ts) + "</td>" +
        '<td class="mono" style="font-size:.72rem">' + U.esc(t.ref) + "</td>" +
        "<td>" + U.esc(t.type.replace(/_/g, " ")) + "</td>" +
        '<td class="' + cls + '">' + sign + sym(t.currency) + U.num(t.amount, 2) + "</td>" +
        "<td>" + badge(t.status) + "</td></tr>";
    }).join("");
    $("pTxBody").innerHTML = rows || '<tr><td colspan="5" class="muted">No transactions yet.</td></tr>';
  }

  function stat(k, v, sub) {
    return '<div class="stat"><div class="k">' + U.esc(k) + '</div><div class="v">' + v + '</div><div class="s">' + U.esc(sub) + "</div></div>";
  }

  function badge(s) {
    var c = s === "SUCCESS" ? "ok" : s === "PENDING" ? "warn" : s === "FAILED" || s === "REVERSED" ? "err" : "";
    return '<span class="badge ' + c + '">' + U.esc(s) + "</span>";
  }

  function myTx() {
    var accts = myAccounts().map(function (a) { return a.no; });
    return (GP.state.transactions || []).filter(function (t) {
      return accts.indexOf(t.from) !== -1 || accts.indexOf(t.to) !== -1;
    });
  }

  /* ---------------- transfer ---------------- */
  function renderTransfer() {
    var sel = $("tFrom");
    if (!sel) return;
    sel.innerHTML = myAccounts().map(function (a) {
      return '<option value="' + U.esc(a.no) + '">' + U.esc(a.label || a.currency) + " · " + U.esc(a.no) +
        " (" + sym(a.currency) + U.num(a.available, 2) + ")</option>";
    }).join("");
    renderDestFields();
  }

  function renderDestFields() {
    var kind = val("tKind");
    var box = $("tFields");
    if (!box) return;

    if (kind === "INTERNAL") {
      box.innerHTML =
        '<label class="field"><span>Recipient account number</span><input id="tTo" placeholder="10-digit Global Pilgrim account"></label>' +
        '<div class="hint" id="tName">Enter a Global Pilgrim account number to see the holder name.</div>';
      var t = $("tTo");
      if (t) t.addEventListener("blur", function () {
        var acct = GP.account(val("tTo"));
        var c = acct ? GP.customer(acct.customerId) : null;
        var n = $("tName");
        if (n) n.innerHTML = c
          ? '<b style="color:var(--green)">' + U.esc(c.name) + "</b> · " + U.esc(acct.currency) + " account"
          : '<span style="color:var(--red)">No Global Pilgrim account with that number.</span>';
      });
    } else {
      box.innerHTML =
        '<label class="field"><span>Bank</span><select id="tBank">' +
        GP.BANKS.map(function (b) { return '<option value="' + b.code + '">' + U.esc(b.name) + "</option>"; }).join("") +
        "</select></label>" +
        '<label class="field"><span>Beneficiary account (NUBAN)</span><input id="tTo" placeholder="10-digit account number" maxlength="10"></label>' +
        '<div class="hint" id="tName">Name enquiry runs automatically on a 10-digit NUBAN.</div>';
      var t2 = $("tTo");
      if (t2) t2.addEventListener("blur", function () {
        var no = val("tTo");
        var n = $("tName");
        if (!/^\d{10}$/.test(no)) { if (n) n.innerHTML = '<span style="color:var(--red)">NUBAN must be 10 digits.</span>'; return; }
        var r = GP.identity.nameEnquiry(no, val("tBank"));
        if (n) n.innerHTML = r.ok
          ? "<b style=\"color:var(--green)\">" + U.esc(r.name) + "</b> · " + U.esc(r.bank)
          : '<span style="color:var(--red)">' + U.esc(r.message || "Account not found") + "</span>";
      });
    }
  }

  async function doTransfer() {
    if (!ME) return;
    var fromNo = val("tFrom");
    var kind = val("tKind");
    var toNo = val("tTo");
    var amount = Number(val("tAmount"));
    var memo = val("tMemo") || "Customer transfer";

    var from = GP.account(fromNo);
    if (!from) { U.toast("Select a source account", "err"); return; }
    if (!(amount > 0)) { U.toast("Enter an amount greater than zero", "err"); return; }
    if (!toNo) { U.toast("Enter the recipient", "err"); return; }
    if (ME.status === "FROZEN") { U.toast("Your account is frozen. Contact support.", "err"); return; }

    var btn = $("btnTransfer");
    btn.disabled = true; btn.textContent = "Sending…";

    try {
      if (kind === "INTERNAL") {
        var dest = GP.account(toNo);
        if (!dest) throw new Error("No Global Pilgrim account with that number");
        if (dest.no === from.no) throw new Error("Cannot transfer to the same account");
        if (dest.currency !== from.currency) throw new Error("Internal transfers must be in the same currency. Use Convert in the wallet section.");
        var tx = GP.transfer({
          from: from.no, to: dest.no, amount: amount, currency: from.currency,
          type: "CUSTOMER_TRANSFER", channel: "PORTAL",
          narration: memo, actor: ME.name
        });
        GP.notify(ME.id, "Transfer sent", sym(from.currency) + U.num(amount, 2) + " sent to " + dest.no + " · " + tx.ref, "ok");
        GP.notify(dest.customerId, "Money received", sym(from.currency) + U.num(amount, 2) + " from " + ME.name + " · " + tx.ref, "ok");
        GP.audit("PORTAL_TRANSFER", ME.name + " sent " + from.currency + " " + amount + " to " + dest.no, ME.name);
        showReceipt(tx, GP.customer(dest.customerId));
        U.toast("Transfer successful", "ok");
      } else {
        /* External bank payment: funds are held in 2100 and queued for the
           payment desk. Nothing leaves until the master approves. */
        var fee = from.currency === "NGN" ? 50 : U.round(amount * 0.006, 2);
        var total = U.round(amount + fee, 8);
        if (Number(from.available) < total) throw new Error("Insufficient balance including the " + sym(from.currency) + U.num(fee, 2) + " fee");

        var enquiry = GP.identity.nameEnquiry(toNo, val("tBank"));
        var bankName = GP.bankName(val("tBank"));

        from.available = U.round(Number(from.available) - total, 8);
        from.balance = U.round(Number(from.balance) - total, 8);

        var ref = U.ref();
        var pending = {
          id: U.uid("TX"), ref: ref, ts: U.now(), type: "BANK_TRANSFER",
          from: from.no, to: null, amount: amount, currency: from.currency,
          narration: memo, status: "PENDING", channel: "NIP", actor: ME.name,
          meta: { bank: bankName, bankCode: val("tBank"), beneficiaryAccount: toNo, beneficiaryName: enquiry.ok ? enquiry.name : "UNVERIFIED", fee: fee }
        };
        GP.state.transactions.unshift(pending);
        GP.ledger.post("External transfer held " + ref, [
          { account: from.no, dr: total, cr: 0 },
          { account: "2100", dr: 0, cr: total }
        ], { txId: pending.id });

        GP.approval.create("BANK_TRANSFER", {
          txId: pending.id, ref: ref, from: from.no, amount: amount, currency: from.currency,
          bank: bankName, bankCode: val("tBank"), beneficiaryAccount: toNo,
          beneficiaryName: enquiry.ok ? enquiry.name : "UNVERIFIED", fee: fee, narration: memo
        }, ME.name);

        GP.notify(ME.id, "Transfer submitted for approval",
          sym(from.currency) + U.num(amount, 2) + " to " + (enquiry.ok ? enquiry.name : toNo) + " at " + bankName + " is awaiting payment-desk approval. Reference " + ref, "warn");
        GP.audit("PORTAL_BANK_TRANSFER", ME.name + " submitted " + from.currency + " " + amount + " to " + toNo + " (" + bankName + ")", ME.name);
        GP.save(true);

        showReceipt(pending, { name: enquiry.ok ? enquiry.name : "UNVERIFIED" });
        U.toast("Submitted — awaiting approval", "warn");
      }
      $("tAmount").value = "";
      $("tMemo").value = "";
      renderAll();
    } catch (e) {
      U.toast(e.message || "Transfer failed", "err");
    } finally {
      btn.disabled = false; btn.textContent = "Send";
    }
  }

  function showReceipt(tx, other) {
    var acct = GP.account(tx.from) || {};
    var body =
      '<div class="receipt">' +
      '<div class="r-seal">GP</div>' +
      "<h3>Transaction receipt</h3>" +
      '<div class="kv"><span>Reference</span><b class="mono">' + U.esc(tx.ref) + "</b></div>" +
      '<div class="kv"><span>Date / time</span><b>' + U.fmtDate(tx.ts) + "</b></div>" +
      '<div class="kv"><span>From</span><b>' + U.esc(ME.name) + " · " + U.esc(tx.from) + "</b></div>" +
      '<div class="kv"><span>To</span><b>' + U.esc(other && other.name ? other.name : (tx.meta && tx.meta.beneficiaryName) || tx.to || "—") + "</b></div>" +
      (tx.meta && tx.meta.beneficiaryAccount ? '<div class="kv"><span>Beneficiary account</span><b class="mono">' + U.esc(tx.meta.beneficiaryAccount) + "</b></div>" : "") +
      (tx.meta && tx.meta.bank ? '<div class="kv"><span>Bank</span><b>' + U.esc(tx.meta.bank) + "</b></div>" : "") +
      '<div class="kv"><span>Amount</span><b>' + sym(tx.currency) + U.num(tx.amount, 2) + " " + U.esc(tx.currency) + "</b></div>" +
      (tx.meta && tx.meta.fee ? '<div class="kv"><span>Fee</span><b>' + sym(tx.currency) + U.num(tx.meta.fee, 2) + "</b></div>" : "") +
      '<div class="kv"><span>Status</span><b>' + U.esc(tx.status) + "</b></div>" +
      '<div class="kv"><span>Narration</span><b>' + U.esc(tx.narration || "—") + "</b></div>" +
      '<div class="hint mt1">Sealed and signed by Global Pilgrim · ' + U.esc(GP.OWNER.name) + "</div>" +
      "</div>";
    GP.modal.html("Receipt", body, '<button class="btn btn-ghost" onclick="GP.modal.close(\'gp-dyn-modal\')">Close</button><button class="btn btn-gold" onclick="GP.printNode(document.querySelector(\'.modal .receipt\').outerHTML)">Print</button>');
  }

  /* ---------------- wallets ---------------- */
  function renderWallets() {
    var grid = $("pWalGrid");
    if (!grid) return;
    var accts = myAccounts();
    if (!accts.length) { grid.innerHTML = '<div class="muted">No wallets yet.</div>'; return; }

    grid.innerHTML = accts.map(function (a) {
      var ad = a.addresses || GP.deriveAddresses(a.no, a.currency);
      var isCrypto = ["USDT", "USDC", "BTC", "ETH", "TRX", "CELO", "PGC"].indexOf(a.currency) !== -1;
      return '<div class="wal-card">' +
        '<div class="wc-top"><div class="wc-cur">' + U.esc(a.currency) + '</div><div class="wc-ico">' + (isCrypto ? "◈" : "▤") + "</div></div>" +
        '<div class="wc-bal">' + sym(a.currency) + U.num(a.available, a.currency === "BTC" ? 6 : 2) + "</div>" +
        '<div class="wc-ngn">≈ ₦' + U.num(toNGN(a.available, a.currency), 2) + "</div>" +
        '<div class="wc-addr" title="Receive address">' + U.esc(ad.receive) + "</div>" +
        '<div class="wc-actions">' +
        '<button class="btn btn-xs btn-ghost" onclick="GPPortal.copyAddr(\'' + U.esc(ad.receive) + '\')">Copy</button>' +
        '<button class="btn btn-xs btn-ghost" onclick="GPPortal.qr(\'' + U.esc(ad.receive) + '\',\'' + U.esc(a.currency) + '\')">QR</button>' +
        "</div></div>";
    }).join("");
  }

  P.copyAddr = function (a) { U.copy(a); U.toast("Address copied", "ok"); };

  P.qr = function (addr, cur) {
    var body = '<div class="recv-box" style="text-align:center">' +
      '<div class="recv-qr" style="margin:0 auto"><img alt="QR" style="width:180px;height:180px;border-radius:10px" src="https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=' + encodeURIComponent(addr) + '"></div>' +
      '<div class="recv-addr mono mt1" style="word-break:break-all;font-size:.74rem">' + U.esc(addr) + "</div>" +
      '<div class="hint mt1">Scan to receive ' + U.esc(cur) + " into your Global Pilgrim wallet.</div></div>";
    GP.modal.html("Receive " + cur, body, '<button class="btn btn-gold" onclick="GP.modal.close(\'gp-dyn-modal\')">Done</button>');
  };

  /* ---------------- history ---------------- */
  function renderHistory() {
    var body = $("pHistBody");
    if (!body) return;
    var txs = myTx();
    body.innerHTML = txs.length ? txs.map(function (t) {
      var dir = mine(t.to) ? "in" : "out";
      var sign = dir === "in" ? "+" : "−";
      var cls = dir === "in" ? "pos" : "neg";
      var fromName = t.from ? (GP.account(t.from) ? (GP.customer(GP.account(t.from).customerId) || {}).name : t.from) : "—";
      var toName = t.to ? (GP.account(t.to) ? (GP.customer(GP.account(t.to).customerId) || {}).name : t.to) : ((t.meta && t.meta.beneficiaryName) || "—");
      return "<tr>" +
        "<td>" + U.fmtDate(t.ts) + "</td>" +
        '<td class="mono" style="font-size:.7rem">' + U.esc(t.ref) + "</td>" +
        "<td>" + U.esc(t.type.replace(/_/g, " ")) + "</td>" +
        "<td>" + U.esc(fromName || "—") + "</td>" +
        "<td>" + U.esc(toName || "—") + "</td>" +
        '<td class="' + cls + '">' + sign + sym(t.currency) + U.num(t.amount, 2) + "</td>" +
        "<td>" + badge(t.status) + "</td></tr>";
    }).join("") : '<tr><td colspan="7" class="muted">No transactions yet.</td></tr>';
  }

  function exportStatement() {
    var rows = [["Date", "Reference", "Type", "From", "To", "Amount", "Currency", "Status", "Narration"]];
    myTx().forEach(function (t) {
      rows.push([U.fmtDate(t.ts), t.ref, t.type, t.from || "", t.to || "", t.amount, t.currency, t.status, t.narration || ""]);
    });
    U.download("global-pilgrim-statement-" + ME.gpNo + ".csv", U.csv(rows), "text/csv");
    U.toast("Statement exported", "ok");
  }

  /* ---------------- profile / KYC ---------------- */
  function renderProfile() {
    var box = $("pProfile");
    if (!box) return;
    var p = primary() || {};
    var rows = [
      ["Full name", ME.name],
      ["Global Pilgrim No.", "GP" + ME.gpNo],
      ["Customer ID", ME.id],
      ["Email", ME.email],
      ["Phone", ME.phone],
      ["Date of birth", ME.dob || "—"],
      ["Nationality", ME.nationality || "—"],
      ["City / State", [ME.city, ME.state].filter(Boolean).join(", ") || "—"],
      ["Residential address", ME.address || "—"],
      ["BVN", ME.bvn ? U.mask(ME.bvn, 4) : "—"],
      ["NIN", ME.nin ? U.mask(ME.nin, 4) : "—"],
      ["Tier", ME.kyc ? ME.kyc.level : "TIER 1"],
      ["NGN account", p.no || "—"],
      ["Wallet ID", p.walletId || "—"],
      ["Receive address", p.addresses ? p.addresses.receive : "—"],
      ["Send address", p.addresses ? p.addresses.send : "—"],
      ["Account status", ME.status]
    ];
    box.innerHTML = rows.map(function (r) {
      return '<div class="kv"><span>' + U.esc(r[0]) + '</span><b style="font-size:.76rem;word-break:break-all">' + U.esc(r[1]) + "</b></div>";
    }).join("");
  }

  function renderDocs() {
    var box = $("pDocs");
    if (!box) return;
    var k = ME.kyc || {};
    var b = $("kycBadge");
    if (b) {
      b.textContent = k.verified ? "VERIFIED" : "UNDER REVIEW";
      b.className = "badge " + (k.verified ? "ok" : "warn");
    }
    var docs = [
      ["Passport photograph", k.passport],
      ["Government ID", k.idDoc],
      ["Live selfie", k.selfie]
    ];
    box.innerHTML = docs.map(function (d) {
      if (!d[1]) return '<div class="doc-card empty">' + U.esc(d[0]) + " · not uploaded</div>";
      return '<div class="doc-card"><img src="' + d[1].data + '" alt="' + U.esc(d[0]) + '">' +
        '<div class="dc-m"><span>' + U.esc(d[0]) + "</span><span>✓</span></div></div>";
    }).join("");
  }

  /* ---------------- support messaging ---------------- */
  function sendMessage() {
    var subj = val("msgSubject");
    var body = val("msgBody");
    if (!subj) { U.toast("Add a subject", "err"); return; }
    if (!body) { U.toast("Type your message", "err"); return; }
    GP.state.messages = GP.state.messages || [];
    GP.state.messages.unshift({
      id: U.uid("MSG"), ts: U.now(), customerId: ME.id, from: ME.name,
      to: "ADMIN", subject: subj, body: body, read: false, direction: "IN"
    });
    GP.notify("CUS-0001", "New customer message", ME.name + ": " + subj, "info");
    GP.audit("PORTAL_MESSAGE", ME.name + " messaged the administrator: " + subj, ME.name);
    GP.save(true);
    $("msgSubject").value = "";
    $("msgBody").value = "";
    renderMessages();
    U.toast("Message sent to the administrator", "ok");
  }

  function renderMessages() {
    var box = $("msgList");
    if (!box) return;
    var msgs = (GP.state.messages || []).filter(function (m) { return m.customerId === ME.id; });
    box.innerHTML = msgs.length ? msgs.map(function (m) {
      var out = m.direction === "OUT" || m.to !== "ADMIN";
      return '<div class="msg ' + (out ? "out" : "in") + '">' +
        '<span class="m-sub">' + U.esc(m.subject || "(no subject)") + "</span>" +
        U.esc(m.body) +
        '<span class="m-meta">' + (out ? "You" : "Global Pilgrim admin") + " · " + U.fmtDate(m.ts) + "</span></div>";
    }).join("") : '<div class="muted">No messages yet. Anything you send here appears on the administrator dashboard.</div>';
  }

  /* ------------------------------------------------------------------
     START
     ------------------------------------------------------------------ */
  document.addEventListener("DOMContentLoaded", function () {
    P.init().catch(function (e) {
      console.error(e);
      U.toast("Portal failed to start: " + e.message, "err");
    });
  });
})();
