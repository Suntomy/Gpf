/* ============================================================
   GLOBAL PILGRIM AUTH  (gp-auth.js)
   Master gate  : Google Identity Services + RFC 6238 TOTP
   Customer gate: account number / email + PBKDF2 password
   Registration : KYC capture + account + wallet provisioning
   ============================================================ */
(function (global) {
  "use strict";
  const GP = global.GP;
  const U = GP.util;
  const A = (GP.auth = {});

  /* ---------------------------------------------------------
     Google Identity Services
     --------------------------------------------------------- */
  A.googleReady = false;
  A.googlePayload = null;

  A.loadGoogle = function () {
    return new Promise(function (resolve) {
      if (global.google && global.google.accounts) { A.googleReady = true; return resolve(true); }
      const existing = document.getElementById("gsi-script");
      if (existing) {
        existing.addEventListener("load", function () { A.googleReady = true; resolve(true); });
        return;
      }
      const s = document.createElement("script");
      s.id = "gsi-script";
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true; s.defer = true;
      s.onload = function () { A.googleReady = true; resolve(true); };
      s.onerror = function () { resolve(false); };
      document.head.appendChild(s);
    });
  };

  A.decodeJwt = function (jwt) {
    try {
      const p = jwt.split(".")[1];
      const b = p.replace(/-/g, "+").replace(/_/g, "/");
      const json = decodeURIComponent(atob(b).split("").map(function (c) {
        return "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(""));
      return JSON.parse(json);
    } catch (e) { return null; }
  };

  A.renderGoogleButton = async function (elId, onCredential) {
    const cfg = (GP.state.settings || {}).googleClientId;
    const el = document.getElementById(elId);
    if (!el) return false;
    if (!cfg) {
      el.innerHTML = '<div class="alert warn tiny">Google Client ID not configured. Add it in <b>Master Admin → Integrations</b>, or use the owner credential path below.</div>';
      return false;
    }
    const ok = await A.loadGoogle();
    if (!ok) {
      el.innerHTML = '<div class="alert bad tiny">Could not reach Google Identity Services. Check your connection.</div>';
      return false;
    }
    try {
      google.accounts.id.initialize({
        client_id: cfg,
        callback: function (res) {
          const p = A.decodeJwt(res.credential);
          A.googlePayload = p;
          if (onCredential) onCredential(p, res.credential);
        },
        auto_select: false,
        cancel_on_tap_outside: true
      });
      google.accounts.id.renderButton(el, { theme: "filled_black", size: "large", width: 320, text: "signin_with", shape: "pill" });
      return true;
    } catch (e) {
      el.innerHTML = '<div class="alert bad tiny">Google sign-in error: ' + U.esc(e.message) + "</div>";
      return false;
    }
  };

  /* ---------------------------------------------------------
     TOTP setup / verification
     --------------------------------------------------------- */
  A.totpUri = function () {
    const secret = GP.state.settings.totpSecret;
    const label = encodeURIComponent("Global Pilgrim:" + GP.OWNER.email);
    return "otpauth://totp/" + label + "?secret=" + secret + "&issuer=Global%20Pilgrim&algorithm=SHA1&digits=6&period=30";
  };

  A.currentCode = async function () {
    return GP.crypto.totp(GP.state.settings.totpSecret);
  };

  A.secondsLeft = function () {
    return 30 - (Math.floor(Date.now() / 1000) % 30);
  };

  A.verifyTotp = async function (code) {
    return GP.crypto.verifyTotp(GP.state.settings.totpSecret, code);
  };

  /* ---------------------------------------------------------
     MASTER LOGIN
     --------------------------------------------------------- */
  A.masterLogin = async function (opts) {
    const o = opts || {};
    const s = GP.state.settings;

    /* Step 1 — identity */
    let identity = null;
    if (o.google) {
      const emails = (GP.OWNER.emails || []).map(function (e) { return e.toLowerCase(); });
      const email = String(o.google.email || "").toLowerCase();
      if (emails.indexOf(email) === -1) {
        return { ok: false, step: "identity", message: "This Google account (" + email + ") is not the registered owner account." };
      }
      if (o.google.email_verified === false) {
        return { ok: false, step: "identity", message: "Google has not verified this email address." };
      }
      identity = { method: "google", email: email, sub: o.google.sub || null, name: o.google.name || GP.OWNER.name };
    } else if (o.ownerPassword) {
      const ok = await GP.crypto.verifyPassword(o.ownerPassword, GP.customer("CUS-0001").password);
      if (!ok) return { ok: false, step: "identity", message: "Owner password is incorrect." };
      identity = { method: "password", email: GP.OWNER.email, sub: null, name: GP.OWNER.name };
    } else {
      return { ok: false, step: "identity", message: "Provide Google sign-in or the owner password." };
    }

    /* Identity-only pass (used by the two-step cover form) */
    if (o.skipTotp) return { ok: true, step: "identity", identity: identity };

    /* Step 2 — authenticator code */
    if (s.totpEnabled) {
      const valid = await A.verifyTotp(o.totp);
      if (!valid) {
        GP.audit("MASTER_LOGIN_FAILED", "Invalid authenticator code from " + identity.email, identity.email);
        return { ok: false, step: "totp", message: "Authenticator code is invalid or expired. Codes rotate every 30 seconds." };
      }
    }

    const sess = {
      role: "master",
      name: GP.OWNER.name,
      email: identity.email,
      customerId: "CUS-0001",
      google: identity,
      totp: !!s.totpEnabled,
      ts: U.now(),
      device: GP.device.summary(),
      serial: GP.device.serial()
    };
    GP.setSession(sess);
    s.ownerVerified = true;
    GP.save();
    GP.audit("MASTER_LOGIN", "Master session opened via " + identity.method, GP.OWNER.name);
    return { ok: true, session: sess };
  };

  /* ---------------------------------------------------------
     CUSTOMER LOGIN
     --------------------------------------------------------- */
  A.customerLogin = async function (identifier, password) {
    const id = String(identifier || "").trim();
    if (!id || !password) return { ok: false, message: "Enter your account number / email and password." };

    let cust = null;
    const acct = GP.account(id);
    if (acct) cust = GP.customer(acct.customerId);
    if (!cust) {
      cust = (GP.state.customers || []).find(function (c) {
        const allEmails = [c.email].concat(c.emails || []).filter(Boolean).map(function (e) { return e.toLowerCase(); });
        return allEmails.indexOf(id.toLowerCase()) !== -1 ||
          String(c.phone || "").replace(/\s|\+|-/g, "") === id.replace(/\s|\+|-/g, "") ||
          c.gpNo === id || c.id === id || ("GP" + c.gpNo) === id.toUpperCase();
      });
    }
    if (!cust) return { ok: false, message: "No Global Pilgrim account matches that identifier." };
    if (cust.status === "FROZEN") return { ok: false, message: "This account is frozen. Contact Global Pilgrim support." };
    if (cust.status === "CLOSED") return { ok: false, message: "This account is closed." };

    const ok = await GP.crypto.verifyPassword(password, cust.password);
    if (!ok) {
      GP.audit("CUSTOMER_LOGIN_FAILED", "Bad password for " + id, id);
      return { ok: false, message: "Incorrect password." };
    }

    const sess = {
      role: cust.role === "owner" ? "master" : "customer",
      name: cust.name,
      email: cust.email,
      customerId: cust.id,
      gpNo: cust.gpNo,
      ts: U.now(),
      device: GP.device.summary(),
      serial: GP.device.serial()
    };
    GP.setSession(sess);
    GP.audit("CUSTOMER_LOGIN", "Session opened for " + cust.name, cust.name);
    return { ok: true, session: sess, customer: cust };
  };

  /* ---------------------------------------------------------
     REGISTRATION
     --------------------------------------------------------- */
  A.validateRegistration = function (d) {
    const errs = [];
    if (!d.firstName || d.firstName.trim().length < 2) errs.push("First name is required");
    if (!d.lastName || d.lastName.trim().length < 2) errs.push("Last name is required");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email || "")) errs.push("Valid email is required");
    if (!/^\+?[0-9]{10,15}$/.test(String(d.phone || "").replace(/[\s-]/g, ""))) errs.push("Valid phone number is required");
    if (!d.dob) errs.push("Date of birth is required");
    if (!d.address || d.address.trim().length < 6) errs.push("Residential address is required");
    if (!d.password || d.password.length < 8) errs.push("Password must be at least 8 characters");
    if (d.password !== d.confirm) errs.push("Passwords do not match");
    if (!d.bvn && !d.nin) errs.push("BVN or NIN is required for identity verification");
    if (d.bvn && !/^\d{11}$/.test(d.bvn)) errs.push("BVN must be 11 digits");
    if (d.nin && !/^\d{11}$/.test(d.nin)) errs.push("NIN must be 11 digits");
    if (!d.consent) errs.push("You must accept the terms and data-processing consent");
    if ((GP.state.customers || []).some(function (c) { return c.email.toLowerCase() === String(d.email).toLowerCase(); }))
      errs.push("An account with this email already exists");
    if (d.bvn && (GP.state.customers || []).some(function (c) { return c.bvn === d.bvn; }))
      errs.push("This BVN is already linked to an account");
    return errs;
  };

  A.register = async function (d) {
    const errs = A.validateRegistration(d);
    if (errs.length) return { ok: false, errors: errs };

    const seq = (GP.state.customers || []).filter(function (c) { return c.role !== "owner"; }).length + 1001;
    const id = "CUS-" + seq;
    const pw = await GP.crypto.hashPassword(d.password);
    const fullName = (d.firstName + " " + (d.middleName ? d.middleName + " " : "") + d.lastName).replace(/\s+/g, " ").trim();

    /* Owner identity rule: if the entered credentials belong to the owner,
       the registered name is forced to the owner's legal name. */
    const idRes = GP.identity.resolve(d.bvn || d.nin || d.phone);
    const finalName = idRes && idRes.owner ? GP.OWNER.name : fullName;

    const cust = {
      id: id,
      name: finalName,
      alias: d.alias || "",
      role: "customer",
      email: d.email.trim(),
      emails: [d.email.trim()],
      phone: d.phone.replace(/[\s-]/g, ""),
      bvn: d.bvn || "",
      nin: d.nin || "",
      dob: d.dob,
      gender: d.gender || "",
      state: d.state || "",
      city: d.city || "",
      nationality: d.nationality || "Nigeria",
      address: d.address,
      gpNo: String(seq),
      serial: "GP" + String(seq),
      tier: d.bvn && d.nin ? 2 : 1,
      status: "ACTIVE",
      kyc: {
        level: d.bvn && d.nin ? "TIER 2" : "TIER 1",
        verified: false,
        passport: d.docs && d.docs.passport ? d.docs.passport : null,
        idDoc: d.docs && d.docs.idDoc ? d.docs.idDoc : null,
        selfie: d.docs && d.docs.selfie ? d.docs.selfie : null,
        submittedAt: U.now()
      },
      password: pw,
      pin: String(d.pin || "").slice(0, 4) || "0000",
      createdAt: U.now(),
      linkedWallets: d.wallet ? [d.wallet] : [],
      photo: null
    };
    GP.state.customers.push(cust);

    /* Every account number is exactly ten digits (NUBAN length). */
    let ngnNo = GP.nextAccountNo("NGN");
    let usdNo = GP.nextAccountNo("USD");
    let guard = 0;
    while ((GP.account(ngnNo) || GP.account(usdNo)) && guard < 5000) {
      ngnNo = GP.nextAccountNo("NGN"); usdNo = GP.nextAccountNo("USD"); guard++;
    }
    ngnNo = GP.util.acct10(ngnNo);
    usdNo = GP.util.acct10(usdNo);
    GP.state.accounts.push({
      no: ngnNo, customerId: id, currency: "NGN", type: "CURRENT", label: "NGN Current",
      balance: 0, available: 0, ledger: 0, status: "ACTIVE", openedAt: U.now(),
      walletId: "GPW-" + ngnNo.slice(-4) + "-NGN", addresses: GP.deriveAddresses(ngnNo, "NGN")
    });
    GP.state.accounts.push({
      no: usdNo, customerId: id, currency: "USD", type: "CURRENT", label: "USD Current",
      balance: 0, available: 0, ledger: 0, status: "ACTIVE", openedAt: U.now(),
      walletId: "GPW-" + usdNo.slice(-4) + "-USD", addresses: GP.deriveAddresses(usdNo, "USD")
    });

    GP.ledger.post("Account opening " + ngnNo, [
      { account: "1000", dr: 0, cr: 0 }, { account: "2000", dr: 0, cr: 0 }
    ], { note: "zero-value opening entry" });

    GP.notify(id, "Welcome to Global Pilgrim", "Your account " + ngnNo + " is active. Complete KYC Tier 2 to unlock international transfers.", "ok");
    GP.audit("CUSTOMER_REGISTERED", finalName + " (" + id + ") registered", finalName);
    GP.save(true);

    return { ok: true, customer: cust, account: ngnNo, ownerMatched: !!(idRes && idRes.owner) };
  };

  /* ---------------------------------------------------------
     PASSWORD / PIN
     --------------------------------------------------------- */
  A.changePassword = async function (customerId, oldPw, newPw) {
    const c = GP.customer(customerId);
    if (!c) throw new Error("Customer not found");
    const ok = await GP.crypto.verifyPassword(oldPw, c.password);
    if (!ok) throw new Error("Current password is incorrect");
    if (!newPw || newPw.length < 8) throw new Error("New password must be at least 8 characters");
    c.password = await GP.crypto.hashPassword(newPw);
    GP.audit("PASSWORD_CHANGED", "Password updated for " + c.name, c.name);
    GP.save(true);
    return true;
  };

  A.resetPassword = async function (identifier, newPw) {
    const c = (GP.state.customers || []).find(function (x) {
      return x.email.toLowerCase() === String(identifier).toLowerCase() || x.phone === identifier || x.gpNo === identifier;
    });
    if (!c) throw new Error("No account found");
    c.password = await GP.crypto.hashPassword(newPw);
    GP.audit("PASSWORD_RESET", "Password reset for " + c.name, c.name);
    GP.save(true);
    return true;
  };

  /* ---------------------------------------------------------
     KYC
     --------------------------------------------------------- */
  A.approveKyc = function (customerId) {
    const c = GP.customer(customerId);
    if (!c) throw new Error("Customer not found");
    c.kyc.verified = true;
    c.kyc.verifiedAt = U.now();
    c.tier = Math.max(c.tier, 3);
    c.kyc.level = "TIER 3";
    GP.notify(customerId, "KYC approved", "Your identity has been verified. Tier 3 limits are now active.", "ok");
    GP.audit("KYC_APPROVED", "KYC approved for " + c.name, GP.OWNER.name);
    GP.save(true);
  };

  A.freeze = function (customerId, reason) {
    const c = GP.customer(customerId);
    if (!c) throw new Error("Customer not found");
    c.status = c.status === "FROZEN" ? "ACTIVE" : "FROZEN";
    GP.notify(customerId, c.status === "FROZEN" ? "Account frozen" : "Account reactivated",
      reason || (c.status === "FROZEN" ? "Your account has been frozen by the administrator." : "Your account has been reactivated."),
      c.status === "FROZEN" ? "bad" : "ok");
    GP.audit("ACCOUNT_" + c.status, c.name + " — " + (reason || "administrative action"), GP.OWNER.name);
    GP.save(true);
    return c.status;
  };

  /* ---------------------------------------------------------
     GOOGLE VERIFICATION GATE (Security Terminal)
     --------------------------------------------------------- */
  A.securityGate = async function (code) {
    const ok = await A.verifyTotp(code);
    if (!ok) {
      GP.audit("SECURITY_GATE_FAILED", "Invalid authenticator code at security terminal", "UNKNOWN");
      return { ok: false, message: "Authenticator code rejected." };
    }
    sessionStorage.setItem("gp_security_gate", String(Date.now()));
    GP.audit("SECURITY_GATE_OPENED", "Security terminal unlocked", GP.OWNER.name);
    return { ok: true };
  };

  A.securityGateOpen = function () {
    const t = Number(sessionStorage.getItem("gp_security_gate") || 0);
    return t && Date.now() - t < 30 * 60 * 1000;
  };

  global.GP = GP;
})(window);
