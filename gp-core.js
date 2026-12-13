/* ============================================================
   GLOBAL PILGRIM CORE ENGINE  (gp-core.js)
   Pure browser JavaScript. No Node. No build step.
   Owner: Olawale Abdul-ganiyu Adeshina — GP00000001
   ------------------------------------------------------------
   Contains: state store, double-entry ledger, customer/account
   registry, owner identity resolution, approvals, audit trail,
   crypto helpers (PBKDF2 / TOTP), formatting, event bus,
   optional Supabase REST sync.
   ============================================================ */
(function (global) {
  "use strict";

  const GP = global.GP || (global.GP = {});
  GP.VERSION = "1.0.0";
  GP.BUILD = "2026.12.13";
  GP.STORE_KEY = "gp_state_v1";
  GP.SESSION_KEY = "gp_session_v1";
  GP.CONFIG_KEY = "gp_config_v1";

  /* ---------------------------------------------------------
     1. OWNER IDENTITY  (single source of truth)
     --------------------------------------------------------- */
  GP.OWNER = {
    name: "Olawale Abdul-ganiyu Adeshina",
    alias: "Adegan95",
    role: "Owner & Founder",
    emails: ["adegan95@gmail.com", "adeganglobal@gmail.com", "pilgrimsares@gmail.com", "adegan95@yahoo.com"],
    email: "adegan95@gmail.com",
    phone: "+2349030277275",
    phoneLocal: "09030277275",
    bvn: "22203477535",
    nin: "87142812384",
    dob: "1985-12-13",
    state: "Ogun State",
    city: "Lagos",
    nationality: "Federal Republic of Nigeria",
    gpNo: "00000001",
    serial: "GP00000001",
    address: "Global Pilgrim House, Victoria Island, Lagos",
    password: "Adegan95@2026",
    signature: "Olawale A.-G. Adeshina",
    cscs: "4357c933",
    chn: "c2914421an",
    cscsAccountName: "Olawale Abdul-ganiyu Adeshina",
    tradingUnit: "ITSU-1",
    maxTradeNotional: 1000000000000
  };

  /* ---------------------------------------------------------
     2. CURRENCIES, BANKS, CHART OF ACCOUNTS
     --------------------------------------------------------- */
  GP.CUR = {
    NGN: { sym: "₦", name: "Nigerian Naira", dec: 2 },
    USD: { sym: "$", name: "US Dollar", dec: 2 },
    GBP: { sym: "£", name: "Pound Sterling", dec: 2 },
    EUR: { sym: "€", name: "Euro", dec: 2 },
    CNY: { sym: "¥", name: "Chinese Yuan", dec: 2 },
    USDT: { sym: "₮", name: "Tether USD", dec: 2 },
    USDC: { sym: "$", name: "USD Coin", dec: 2 },
    BTC: { sym: "₿", name: "Bitcoin", dec: 8 },
    ETH: { sym: "Ξ", name: "Ether", dec: 6 },
    TRX: { sym: "TRX", name: "Tron", dec: 2 },
    CELO: { sym: "CELO", name: "Celo", dec: 4 },
    PGC: { sym: "PGC", name: "Pilgrim Coin", dec: 8 }
  };

  /* Nigerian banks — CBN 3-digit code + NIBSS NIP code.
     Fidelity Bank intentionally excluded per owner instruction. */
  GP.BANKS = [
    { name: "Global Pilgrim Bank", code: "999", nip: "000999", swift: "GPBKNGLA", tier: "Pilgrim" },
    { name: "Access Bank", code: "044", nip: "000014", swift: "ABNGNGLA" },
    { name: "Citibank Nigeria", code: "023", nip: "000009", swift: "CITIGB2L" },
    { name: "Ecobank Nigeria", code: "050", nip: "000010", swift: "ECOCNGLA" },
    { name: "First Bank of Nigeria", code: "011", nip: "000016", swift: "FBNINGLA" },
    { name: "First City Monument Bank", code: "214", nip: "000003", swift: "FCMBNGLA" },
    { name: "Guaranty Trust Bank", code: "058", nip: "000013", swift: "GTBINGLA" },
    { name: "Heritage Bank", code: "030", nip: "000020", swift: "HBNINGLA" },
    { name: "Keystone Bank", code: "082", nip: "000002", swift: "KEYSNGLA" },
    { name: "Polaris Bank", code: "076", nip: "000008", swift: "PLNINGLA" },
    { name: "Providus Bank", code: "101", nip: "000023", swift: "PROVNGLA" },
    { name: "Stanbic IBTC Bank", code: "221", nip: "000012", swift: "SBICNGLA" },
    { name: "Standard Chartered", code: "068", nip: "000021", swift: "SCBLNGLA" },
    { name: "Sterling Bank", code: "232", nip: "000001", swift: "NAMENGLA" },
    { name: "Union Bank of Nigeria", code: "032", nip: "000018", swift: "UBNINGLA" },
    { name: "United Bank for Africa", code: "033", nip: "000004", swift: "UNAFNGLA" },
    { name: "Unity Bank", code: "215", nip: "000011", swift: "UNITYNGLA" },
    { name: "Wema Bank", code: "035", nip: "000017", swift: "WEMANGLA" },
    { name: "Zenith Bank", code: "057", nip: "000015", swift: "ZEIBNGLA" },
    { name: "Jaiz Bank", code: "301", nip: "000006", swift: "JAIZNGLA" },
    { name: "Kuda Microfinance Bank", code: "50211", nip: "090267", swift: "KUDAINGA" },
    { name: "Moniepoint MFB", code: "50515", nip: "090405", swift: "MONINGLA" },
    { name: "OPay Digital Services", code: "999992", nip: "090556", swift: "OPAYNGLA" },
    { name: "PalmPay", code: "999991", nip: "090557", swift: "PALMNGLA" },
    { name: "Nova Bank", code: "999", nip: "090511", swift: "NOVANGLA" },
    { name: "Sparkle Microfinance Bank", code: "51310", nip: "090325", swift: "SPRKNGLA" },
    { name: "Titan Trust Bank", code: "102", nip: "000025", swift: "TITNNGLA" },
    { name: "Globus Bank", code: "103", nip: "000027", swift: "GLBUNGLA" },
    { name: "Premium Trust Bank", code: "105", nip: "000031", swift: "PRMTNGLA" },
    { name: "Parallex Bank", code: "104", nip: "000030", swift: "PARXNGLA" },
    { name: "Lotus Bank", code: "303", nip: "000029", swift: "LOTUNGLA" },
    { name: "SunTrust Bank", code: "100", nip: "000022", swift: "SUTGNGLA" },
    { name: "Optimistic Bank", code: "999", nip: "090600", swift: "OPTMNGLA" }
  ];

  GP.INTL_BANKS = [
    { name: "JPMorgan Chase", swift: "CHASUS33", country: "United States", currency: "USD" },
    { name: "Bank of America", swift: "BOFAUS3N", country: "United States", currency: "USD" },
    { name: "Citibank N.A.", swift: "CITIUS33", country: "United States", currency: "USD" },
    { name: "Wells Fargo", swift: "WFBIUS6S", country: "United States", currency: "USD" },
    { name: "Barclays Bank", swift: "BARCGB22", country: "United Kingdom", currency: "GBP" },
    { name: "HSBC UK", swift: "HBUKGB4B", country: "United Kingdom", currency: "GBP" },
    { name: "Deutsche Bank", swift: "DEUTDEFF", country: "Germany", currency: "EUR" },
    { name: "BNP Paribas", swift: "BNPAFRPP", country: "France", currency: "EUR" },
    { name: "Emirates NBD", swift: "EBILAEAD", country: "UAE", currency: "AED" },
    { name: "Singapore Gulf Bank", swift: "SGBDBHB2", country: "Bahrain", currency: "USD" },
    { name: "Standard Chartered HK", swift: "SCBLHKHH", country: "Hong Kong", currency: "HKD" },
    { name: "DBS Bank", swift: "DBSSSGSG", country: "Singapore", currency: "SGD" }
  ];

  /* Double-entry chart of accounts (control accounts) */
  GP.COA = [
    { code: "1000", name: "Cash & Settlement Assets", type: "ASSET" },
    { code: "1010", name: "Custody — Crypto Assets", type: "ASSET" },
    { code: "1020", name: "Due from Correspondent Banks", type: "ASSET" },
    { code: "2000", name: "Customer Deposits (Liability)", type: "LIABILITY" },
    { code: "2100", name: "Pending Transfers", type: "LIABILITY" },
    { code: "3000", name: "Share Capital", type: "EQUITY" },
    { code: "4000", name: "Fee & Commission Income", type: "INCOME" },
    { code: "4100", name: "Trading Income", type: "INCOME" },
    { code: "4200", name: "Mining Income", type: "INCOME" },
    { code: "5000", name: "Operating Expenses", type: "EXPENSE" },
    { code: "5100", name: "Payouts & Settlement", type: "EXPENSE" }
  ];

  /* ---------------------------------------------------------
     3. UTILITIES
     --------------------------------------------------------- */
  const U = (GP.util = {});

  U.esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };

  U.uid = function (prefix) {
    const t = Date.now().toString(36).toUpperCase();
    const r = Math.random().toString(36).slice(2, 7).toUpperCase();
    return (prefix ? prefix + "-" : "") + t + r;
  };

  U.ref = function () {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return "GP" + y + m + day + String(Math.floor(Math.random() * 900000) + 100000);
  };

  U.now = function () { return new Date().toISOString(); };

  U.fmtDate = function (iso, withTime) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d)) return String(iso);
    const opts = { year: "numeric", month: "short", day: "2-digit" };
    if (withTime !== false) { opts.hour = "2-digit"; opts.minute = "2-digit"; }
    return d.toLocaleString("en-GB", opts);
  };

  U.money = function (n, cur) {
    const c = GP.CUR[cur] || { sym: "", dec: 2 };
    const v = Number(n || 0);
    return c.sym + v.toLocaleString("en-US", { minimumFractionDigits: c.dec, maximumFractionDigits: c.dec });
  };

  U.num = function (n, dec) {
    const d = dec === undefined || dec === null ? 2 : Number(dec);
    return Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  };

  U.pct = function (n) { return (Number(n || 0)).toFixed(2) + "%"; };

  U.round = function (n, d) { const p = Math.pow(10, d || 2); return Math.round((Number(n) + Number.EPSILON) * p) / p; };

  U.mask = function (s, keep) {
    s = String(s || "");
    const k = keep || 4;
    if (s.length <= k) return s;
    return "•".repeat(Math.max(0, s.length - k)) + s.slice(-k);
  };

  U.download = function (filename, content, mime) {
    const blob = new Blob([content], { type: mime || "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  };

  U.copy = function (text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { U.toast("Copied to clipboard", "ok"); });
    }
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); U.toast("Copied to clipboard", "ok"); } catch (e) { U.toast("Copy failed", "err"); }
    ta.remove();
  };

  U.toast = function (msg, kind, ms) {
    let host = document.getElementById("toasts");
    if (!host) {
      host = document.createElement("div");
      host.id = "toasts";
      document.body.appendChild(host);
    }
    const el = document.createElement("div");
    el.className = "toast " + (kind || "");
    const icon = kind === "ok" ? "✓" : kind === "err" ? "✕" : kind === "warn" ? "!" : "i";
    el.innerHTML = '<b style="opacity:.8">' + icon + "</b><div>" + U.esc(msg) + "</div>";
    host.appendChild(el);
    setTimeout(function () {
      el.style.transition = "opacity .25s, transform .25s";
      el.style.opacity = "0"; el.style.transform = "translateX(20px)";
      setTimeout(function () { el.remove(); }, 260);
    }, ms || 3800);
  };

  U.qs = function (k) { return new URLSearchParams(location.search).get(k); };

  U.debounce = function (fn, ms) {
    let t; return function () { const a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { fn.apply(c, a); }, ms || 250); };
  };

  U.pad = function (n, w) { return String(n).padStart(w || 2, "0"); };

  U.csv = function (rows) {
    return rows.map(function (r) {
      return r.map(function (c) {
        const s = String(c == null ? "" : c);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(",");
    }).join("\n");
  };

  /* ---------------------------------------------------------
     4. CRYPTO HELPERS  (Web Crypto — real, browser native)
     --------------------------------------------------------- */
  const C = (GP.crypto = {});

  function buf2hex(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  C.buf2hex = buf2hex;

  C.randomHex = function (bytes) {
    const a = new Uint8Array(bytes || 16);
    crypto.getRandomValues(a);
    return buf2hex(a);
  };

  C.sha256 = async function (str) {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
    return buf2hex(d);
  };

  C.pbkdf2 = async function (password, saltHex, iterations) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: new TextEncoder().encode(saltHex || "gp-salt"), iterations: iterations || 120000, hash: "SHA-256" },
      key, 256
    );
    return buf2hex(bits);
  };

  C.hashPassword = async function (password, salt) {
    const s = salt || C.randomHex(16);
    const h = await C.pbkdf2(password, s, 120000);
    return { salt: s, hash: h, algo: "PBKDF2-SHA256/120000" };
  };

  C.verifyPassword = async function (password, rec) {
    if (!rec || !rec.hash) return false;
    const h = await C.pbkdf2(password, rec.salt, 120000);
    return h === rec.hash;
  };

  /* Base32 decode for TOTP secrets */
  C.base32Decode = function (input) {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0, value = 0, out = [];
    const clean = String(input).toUpperCase().replace(/=+$/, "").replace(/\s/g, "");
    for (let i = 0; i < clean.length; i++) {
      const idx = alphabet.indexOf(clean[i]);
      if (idx === -1) continue;
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
    }
    return new Uint8Array(out);
  };

  C.base32Encode = function (bytes) {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0, value = 0, out = "";
    for (let i = 0; i < bytes.length; i++) {
      value = (value << 8) | bytes[i];
      bits += 8;
      while (bits >= 5) { out += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
    return out;
  };

  C.newTotpSecret = function () {
    const a = new Uint8Array(20);
    crypto.getRandomValues(a);
    return C.base32Encode(a);
  };

  /* RFC 6238 TOTP — SHA-1, 6 digits, 30s period (Google Authenticator compatible) */
  C.totp = async function (secretBase32, atMs, period, digits) {
    const per = period || 30;
    const dg = digits || 6;
    const counter = Math.floor((atMs == null ? Date.now() : atMs) / 1000 / per);
    const buf = new ArrayBuffer(8);
    const view = new DataView(buf);
    view.setUint32(0, Math.floor(counter / 4294967296));
    view.setUint32(4, counter % 4294967296);
    const key = await crypto.subtle.importKey("raw", C.base32Decode(secretBase32), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, buf));
    const off = sig[sig.length - 1] & 0x0f;
    const code = ((sig[off] & 0x7f) << 24) | ((sig[off + 1] & 0xff) << 16) | ((sig[off + 2] & 0xff) << 8) | (sig[off + 3] & 0xff);
    return String(code % Math.pow(10, dg)).padStart(dg, "0");
  };

  /* Verify with ±1 window drift */
  C.verifyTotp = async function (secret, code) {
    const c = String(code || "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(c)) return false;
    const now = Date.now();
    for (let w = -1; w <= 1; w++) {
      const t = await C.totp(secret, now + w * 30000);
      if (t === c) return true;
    }
    return false;
  };

  C.hmacHex = async function (algo, keyStr, msgStr) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(keyStr), { name: "HMAC", hash: algo }, false, ["sign"]);
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msgStr));
    return buf2hex(sig);
  };

  /* ---------------------------------------------------------
     5. EVENT BUS
     --------------------------------------------------------- */
  const listeners = {};
  GP.on = function (evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); };
  GP.emit = function (evt, data) {
    (listeners[evt] || []).forEach(function (fn) { try { fn(data); } catch (e) { console.error(e); } });
    (listeners["*"] || []).forEach(function (fn) { try { fn({ evt: evt, data: data }); } catch (e) { } });
  };

  /* ---------------------------------------------------------
     6. STATE STORE
     --------------------------------------------------------- */
  GP.state = null;
  let _saveTimer = null;

  GP.save = function (immediate) {
    if (!GP.state) return;
    GP.state.meta.updatedAt = U.now();
    const write = function () {
      try {
        localStorage.setItem(GP.STORE_KEY, JSON.stringify(GP.state));
      } catch (e) {
        console.error("Save failed", e);
        U.toast("Storage full — export a backup and clear old records", "err", 6000);
      }
    };
    try { GP.vault.seal(); } catch (e) { }
    if (immediate) { clearTimeout(_saveTimer); write(); }
    else { clearTimeout(_saveTimer); _saveTimer = setTimeout(write, 180); }
    GP.emit("state:changed", GP.state);
  };

  GP.load = function () {
    try {
      const raw = localStorage.getItem(GP.STORE_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || !s.meta) return null;
      return s;
    } catch (e) { console.error("Load failed", e); return null; }
  };

  GP.reset = function () {
    localStorage.removeItem(GP.STORE_KEY);
    localStorage.removeItem(GP.SESSION_KEY);
    location.reload();
  };

  GP.exportBackup = function () {
    const payload = {
      app: "Global Pilgrim",
      version: GP.VERSION,
      exportedAt: U.now(),
      owner: GP.OWNER.name,
      state: GP.state
    };
    U.download("global-pilgrim-backup-" + new Date().toISOString().slice(0, 10) + ".json", JSON.stringify(payload, null, 2), "application/json");
    GP.audit("BACKUP_EXPORT", "Full state backup exported");
  };

  GP.importBackup = function (jsonText) {
    const p = JSON.parse(jsonText);
    if (!p.state || !p.state.meta) throw new Error("Not a Global Pilgrim backup file");
    GP.state = p.state;
    GP.save(true);
    U.toast("Backup restored", "ok");
    setTimeout(function () { location.reload(); }, 700);
  };

  /* ---------------------------------------------------------
     7. SEED
     --------------------------------------------------------- */
  function mkAccount(no, customerId, currency, type, balance, label) {
    const acct = {
      no: no,
      customerId: customerId,
      currency: currency,
      type: type || "CURRENT",
      label: label || (currency + " " + (type || "CURRENT")),
      balance: balance || 0,
      available: balance || 0,
      ledger: balance || 0,
      status: "ACTIVE",
      openedAt: U.now(),
      walletId: "GPW-" + no.slice(-4) + "-" + currency,
      addresses: GP.deriveAddresses(no, currency)
    };
    return acct;
  }

  /* Deterministic derived addresses. Marked DERIVED until the Wallet
     module generates real on-chain keys (status becomes ONCHAIN). */
  GP.deriveAddresses = function (accountNo, currency) {
    const seed = String(accountNo) + "|" + currency + "|GLOBALPILGRIM";
    let h = 0;
    for (let i = 0; i < seed.length; i++) { h = (h * 31 + seed.charCodeAt(i)) >>> 0; }
    const hex = function (n) {
      let s = "", x = h;
      for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; s += "0123456789abcdef"[x % 16]; }
      return s;
    };
    const base58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    const b58 = function (n) {
      let s = "", x = h;
      for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; s += base58[x % 58]; }
      return s;
    };
    const map = {
      NGN: { send: "0" + String(accountNo).slice(0, 9), receive: String(accountNo), network: "NIBSS NIP" },
      USD: { send: "GPUSD" + hex(10).toUpperCase(), receive: "GPUSD" + hex(10).toUpperCase(), network: "SWIFT/SEPA" },
      GBP: { send: "GPGBP" + hex(10).toUpperCase(), receive: "GPGBP" + hex(10).toUpperCase(), network: "Faster Payments" },
      EUR: { send: "GPEUR" + hex(10).toUpperCase(), receive: "GPEUR" + hex(10).toUpperCase(), network: "SEPA" },
      USDT: { send: "0x" + hex(40), receive: "0x" + hex(40), network: "BEP20 / TRC20 / CELO" },
      USDC: { send: "0x" + hex(40), receive: "0x" + hex(40), network: "ERC20 / CELO" },
      BTC: { send: "bc1q" + b58(38).toLowerCase(), receive: "bc1q" + b58(38).toLowerCase(), network: "Bitcoin" },
      ETH: { send: "0x" + hex(40), receive: "0x" + hex(40), network: "Ethereum" },
      TRX: { send: "T" + b58(33), receive: "T" + b58(33), network: "Tron" },
      CELO: { send: "0x" + hex(40), receive: "0x" + hex(40), network: "Celo" },
      PGC: { send: "pgc1" + b58(38).toLowerCase(), receive: "pgc1" + b58(38).toLowerCase(), network: "Pilgrim Engine" }
    };
    const m = map[currency] || { send: "GP" + hex(12).toUpperCase(), receive: "GP" + hex(12).toUpperCase(), network: "Global Pilgrim" };
    return { send: m.send, receive: m.receive, network: m.network, status: "DERIVED", generatedAt: U.now() };
  };

  GP.seed = async function () {
    const s = {
      meta: { version: GP.VERSION, createdAt: U.now(), updatedAt: U.now(), seeded: true, environment: "PILGRIM-LIVE-CLIENT" },
      customers: [],
      accounts: [],
      transactions: [],
      journals: [],
      approvals: [],
      wallets: [],
      folders: [],
      mining: { wallets: [], sessions: [], totalCredited: 0, robot: { enabled: false, mode: "AUTO", startedAt: null, hashes: 0 } },
      trading: { positions: [], closed: [], robot: { enabled: false, mode: "HUMAN_SENSE", startedAt: null, signals: 0 }, capital: 0, profit: 0 },
      messages: [],
      notifications: [],
      audit: [],
      certificates: [],
      settings: {
        totpSecret: C.newTotpSecret(),
        totpEnabled: true,
        googleClientId: "",
        ownerVerified: false,
        safetyMode: true,
        baseCurrency: "NGN",
        depositLimitUSD: 50000000,
        maintenance: false,
        warningAccepted: false
      },
      integrations: {
        pilgrimEngine: { baseUrl: "https://globalpilgrimengine.com", publicKey: "", status: "PRIMARY" },
        supabase: { url: "", anonKey: "", enabled: false },
        firebase: { projectId: "", apiKey: "", enabled: false },
        binancePay: { certSn: "", secret: "", enabled: false },
        btcpay: { url: "", storeId: "", enabled: false },
        cryptomus: { merchantId: "", enabled: false },
        nowpayments: { apiKey: "", enabled: false },
        termii: { apiKey: "", sender: "GlobalPilgm", enabled: false },
        emailjs: { serviceId: "", templateId: "", publicKey: "", enabled: false },
        tmdb: { apiKey: "", enabled: false },
        googleCse: { key: "", cx: "", enabled: false },
        agorA: { appId: "", enabled: false },
        metaapi: { token: "", enabled: false },
        vtpass: { apiKey: "", publicKey: "", enabled: false }
      }
    };

    /* ---- Owner customer ---- */
    const pw = await C.hashPassword(GP.OWNER.password);
    const owner = {
      id: "CUS-0001",
      name: GP.OWNER.name,
      alias: GP.OWNER.alias,
      role: "owner",
      email: GP.OWNER.email,
      emails: GP.OWNER.emails,
      phone: GP.OWNER.phone,
      bvn: GP.OWNER.bvn,
      nin: GP.OWNER.nin,
      dob: GP.OWNER.dob,
      state: GP.OWNER.state,
      city: GP.OWNER.city,
      nationality: GP.OWNER.nationality,
      address: GP.OWNER.address,
      gpNo: GP.OWNER.gpNo,
      serial: GP.OWNER.serial,
      tier: 3,
      status: "ACTIVE",
      kyc: { level: "TIER 3", verified: true, passport: null, idDoc: null, selfie: null, verifiedAt: U.now() },
      password: pw,
      pin: "2290",
      createdAt: U.now(),
      linkedWallets: [],
      photo: "assets/owner-id.png"
    };
    s.customers.push(owner);

    /* ---- Owner accounts: every account has a wallet + send/receive address ---- */
    const ownerAccts = [
      ["1000000001", "NGN", "CURRENT", 125000000],
      ["1000000002", "USD", "CURRENT", 480000],
      ["1000000003", "GBP", "CURRENT", 95000],
      ["1000000004", "EUR", "CURRENT", 62000],
      ["1000000005", "USDT", "CRYPTO", 250000],
      ["1000000006", "BTC", "CRYPTO", 12.5],
      ["1000000007", "PGC", "PILGRIM", 1000000]
    ];
    ownerAccts.forEach(function (a) { s.accounts.push(mkAccount(a[0], owner.id, a[1], a[2], a[3])); });

    /* ---- Sample customers ---- */
    const demo = [
      ["CUS-1001", "Amina Yusuf Bello", "amina.bello@example.com", "+2348012345671", "Kano", 2, "ACTIVE"],
      ["CUS-1002", "Chinedu Okeke", "chinedu.okeke@example.com", "+2348023456782", "Enugu", 2, "ACTIVE"],
      ["CUS-1003", "Fatima Sani", "fatima.sani@example.com", "+2348034567893", "Abuja", 1, "ACTIVE"],
      ["CUS-1004", "Tunde Adeyemi", "tunde.adeyemi@example.com", "+2348045678904", "Ibadan", 3, "ACTIVE"],
      ["CUS-1005", "Grace Nwosu", "grace.nwosu@example.com", "+2348056789015", "Port Harcourt", 2, "FROZEN"],
      ["CUS-1006", "Ibrahim Musa", "ibrahim.musa@example.com", "+2348067890126", "Kaduna", 1, "ACTIVE"]
    ];
    for (let i = 0; i < demo.length; i++) {
      const d = demo[i];
      const p = await C.hashPassword("Pilgrim@" + (1001 + i));
      s.customers.push({
        id: d[0], name: d[1], alias: "", role: "customer", email: d[2], emails: [d[2]],
        phone: d[3], bvn: "", nin: "", dob: "", state: d[4], city: d[4], nationality: "Nigeria",
        address: d[4] + ", Nigeria", gpNo: String(1000 + i), serial: "GP" + String(1000 + i),
        tier: d[5], status: d[6],
        kyc: { level: "TIER " + d[5], verified: d[5] >= 2, passport: null, idDoc: null, selfie: null, verifiedAt: U.now() },
        password: p, pin: "1234", createdAt: U.now(), linkedWallets: [], photo: null
      });
      s.accounts.push(mkAccount("10000010" + (10 + i), d[0], "NGN", "CURRENT", [2500000, 1850000, 420000, 7800000, 95000, 310000][i]));
      s.accounts.push(mkAccount("20000010" + (10 + i), d[0], "USD", "CURRENT", [12000, 8400, 2100, 45000, 600, 1500][i]));
    }

    /* ---- Transactions ---- */
    const txSeed = [
      ["TX-900001", "TRANSFER", "1000000001", "1000001010", 250000, "NGN", "Payment to Amina Yusuf Bello", "SUCCESS", "INTERNAL"],
      ["TX-900002", "DEPOSIT", null, "1000000001", 5000000, "NGN", "Inward NIP settlement", "SUCCESS", "NIP"],
      ["TX-900003", "TRANSFER", "1000000002", "2000001011", 1500, "USD", "SWIFT outward — Chinedu Okeke", "SUCCESS", "SWIFT"],
      ["TX-900004", "TRADE_PROFIT", "4100", "1000000002", 8200, "USD", "Human-sense robot profit sweep", "SUCCESS", "TRADING"],
      ["TX-900005", "MINING_CREDIT", "4200", "1000000001", 100, "USD", "Wallet generation credit (1 wallet)", "SUCCESS", "MINING"],
      ["TX-900006", "TRANSFER", "1000000001", "1000001012", 42000, "NGN", "Payment to Fatima Sani", "SUCCESS", "INTERNAL"],
      ["TX-900007", "WITHDRAWAL", "1000000003", "2100", 2500, "GBP", "Outward Faster Payments", "PENDING", "FPS"],
      ["TX-900008", "FEE", "1000000001", "4000", 150, "NGN", "Transfer commission", "SUCCESS", "SYSTEM"]
    ];
    txSeed.forEach(function (t, i) {
      s.transactions.push({
        id: t[0], ref: "GP2026" + String(100000 + i), ts: new Date(Date.now() - (8 - i) * 3600000 * 7).toISOString(),
        type: t[1], from: t[2], to: t[3], amount: t[4], currency: t[5], narration: t[6],
        status: t[7], channel: t[8], actor: "SYSTEM"
      });
    });

    /* ---- Opening journals ---- */
    s.journals.push({
      id: "CAP-0001", ts: U.now(), memo: "Share capital — Global Pilgrim Mother Bank Plc",
      entries: [{ account: "1000", dr: 500000000, cr: 0 }, { account: "3000", dr: 0, cr: 500000000 }]
    });
    s.accounts.filter(function (a) { return a.customerId === "CUS-0001"; }).forEach(function (a) {
      s.journals.push({
        id: "OPEN-" + a.no, ts: U.now(), memo: "Opening balance " + a.no,
        entries: [{ account: "1000", dr: a.balance, cr: 0 }, { account: "2000", dr: 0, cr: a.balance }]
      });
    });

    /* ---- Owner wallet folder ---- */
    s.folders.push({ id: "FLD-0001", name: "Owner Master Wallets", ownerId: "CUS-0001", createdAt: U.now(), count: 0 });

    s.audit.push({ id: U.uid("AUD"), ts: U.now(), action: "SYSTEM_INIT", detail: "Global Pilgrim engine initialised for " + GP.OWNER.name, actor: "SYSTEM" });

    return s;
  };

  /* ---------------------------------------------------------
     8. INIT
     --------------------------------------------------------- */
  GP.init = async function () {
    GP.state = GP.load();
    if (!GP.state) {
      GP.state = await GP.seed();
      GP.save(true);
    }
    GP.migrate();
    try { GP.vault.audit(); } catch (e) { }
    GP.emit("ready", GP.state);
    return GP.state;
  };

  GP.migrate = function () {
    const s = GP.state;
    if (!s) return;
    s.settings = s.settings || {};
    if (!s.settings.totpSecret) s.settings.totpSecret = C.newTotpSecret();
    s.integrations = s.integrations || {};
    s.wallets = s.wallets || [];
    s.folders = s.folders || [];
    s.certificates = s.certificates || [];
    s.messages = s.messages || [];
    s.notifications = s.notifications || [];
    s.approvals = s.approvals || [];
    s.audit = s.audit || [];
    s.trading = s.trading || { positions: [], closed: [], robot: {}, capital: 0, profit: 0 };
    s.mining = s.mining || { wallets: [], sessions: [], totalCredited: 0, robot: {} };
    /* ensure every account has wallet + addresses */
    s.accounts.forEach(function (a) {
      if (!a.walletId) a.walletId = "GPW-" + String(a.no).slice(-4) + "-" + a.currency;
      if (!a.addresses) a.addresses = GP.deriveAddresses(a.no, a.currency);
      if (typeof a.available !== "number") a.available = a.balance;
      if (typeof a.ledger !== "number") a.ledger = a.balance;
    });
  };

  /* ---------------------------------------------------------
     9. LOOKUPS
     --------------------------------------------------------- */
  GP.customer = function (id) {
    return (GP.state.customers || []).find(function (c) { return c.id === id || c.gpNo === id || c.email === id; }) || null;
  };
  GP.account = function (no) {
    return (GP.state.accounts || []).find(function (a) { return a.no === String(no); }) || null;
  };
  GP.accountsOf = function (customerId) {
    return (GP.state.accounts || []).filter(function (a) { return a.customerId === customerId; });
  };
  GP.txOf = function (accountNo) {
    return (GP.state.transactions || []).filter(function (t) { return t.from === accountNo || t.to === accountNo; });
  };

  /* Owner identity resolution — entering any owner credential returns the owner name */
  GP.identity = {
    ownerKeys: function () {
      return [
        String(GP.OWNER.bvn), String(GP.OWNER.nin),
        String(GP.OWNER.phone), String(GP.OWNER.phoneLocal),
        String(GP.OWNER.gpNo), String(GP.OWNER.serial),
        String(GP.OWNER.cscs), String(GP.OWNER.chn),
        "1000000001", "1000000002", "1000000003"
      ].map(function (x) { return x.replace(/\s|\+|-/g, ""); });
    },
    resolve: function (input) {
      const raw = String(input || "").trim();
      const norm = raw.replace(/\s|\+|-/g, "").toLowerCase();
      if (!norm) return null;
      const keys = GP.identity.ownerKeys();
      const emailHit = GP.OWNER.emails.some(function (e) { return e.toLowerCase() === norm; });
      const acctHit = (GP.state.accounts || []).some(function (a) {
        return a.no === norm && a.customerId === "CUS-0001";
      });
      if (keys.indexOf(norm) !== -1 || emailHit || acctHit) {
        return {
          match: true,
          owner: true,
          name: GP.OWNER.name,
          alias: GP.OWNER.alias,
          gpNo: GP.OWNER.gpNo,
          serial: GP.OWNER.serial,
          tier: 3,
          message: "Verified Global Pilgrim owner identity"
        };
      }
      /* registered non-owner lookup */
      const cust = (GP.state.customers || []).find(function (c) {
        return (c.bvn && c.bvn === norm) || (c.nin && c.nin === norm) ||
          (c.phone && c.phone.replace(/\s|\+|-/g, "") === norm) ||
          (c.email && c.email.toLowerCase() === norm) ||
          (c.gpNo && c.gpNo === norm);
      });
      if (cust) return { match: true, owner: false, name: cust.name, gpNo: cust.gpNo, tier: cust.tier, customerId: cust.id, message: "Registered Global Pilgrim customer" };
      return { match: false, name: null, message: "No identity record found" };
    },
    /* NUBAN name enquiry simulation over local directory */
    nameEnquiry: function (accountNo, bankCode) {
      const acct = GP.account(accountNo);
      if (acct) {
        const c = GP.customer(acct.customerId);
        return { ok: true, name: c ? c.name : "UNKNOWN", accountNo: accountNo, bank: "Global Pilgrim Bank", bankCode: "999" };
      }
      if (/^\d{10}$/.test(accountNo)) {
        const c = (GP.state.customers || []).find(function (x) { return x.phone && x.phone.slice(-10) === accountNo.slice(-10); });
        if (c) return { ok: true, name: c.name, accountNo: accountNo, bank: GP.bankName(bankCode), bankCode: bankCode };
      }
      return { ok: false, name: null, message: "Account not found in directory" };
    }
  };

  GP.bankName = function (code) {
    const b = GP.BANKS.find(function (x) { return x.code === code || x.nip === code; });
    return b ? b.name : "Unknown Bank (" + code + ")";
  };

  /* ---------------------------------------------------------
     10. DOUBLE-ENTRY LEDGER
     --------------------------------------------------------- */
  GP.ledger = {
    post: function (memo, entries, meta) {
      let dr = 0, cr = 0;
      entries.forEach(function (e) { dr += Number(e.dr || 0); cr += Number(e.cr || 0); });
      if (U.round(dr, 6) !== U.round(cr, 6)) {
        throw new Error("Unbalanced journal: DR " + dr + " ≠ CR " + cr);
      }
      const j = {
        id: U.uid("JRN"),
        ts: U.now(),
        memo: memo,
        entries: entries,
        meta: meta || {}
      };
      GP.state.journals.unshift(j);
      return j;
    },
    balanceOf: function (accountNo) {
      let net = 0;
      (GP.state.journals || []).forEach(function (j) {
        (j.entries || []).forEach(function (e) {
          if (String(e.account) === String(accountNo)) net += Number(e.dr || 0) - Number(e.cr || 0);
        });
      });
      return net;
    },
    trialBalance: function () {
      const map = {};
      (GP.state.journals || []).forEach(function (j) {
        (j.entries || []).forEach(function (e) {
          const k = String(e.account);
          map[k] = map[k] || { account: k, dr: 0, cr: 0 };
          map[k].dr += Number(e.dr || 0);
          map[k].cr += Number(e.cr || 0);
        });
      });
      return Object.keys(map).map(function (k) {
        return { account: k, dr: U.round(map[k].dr, 2), cr: U.round(map[k].cr, 2), net: U.round(map[k].dr - map[k].cr, 2) };
      }).sort(function (a, b) { return a.account.localeCompare(b.account); });
    }
  };

  /* Core money movement. from/to may be account numbers or COA codes. */
  GP.transfer = function (opts) {
    const o = opts || {};
    const amount = U.round(Number(o.amount), 8);
    if (!(amount > 0)) throw new Error("Amount must be greater than zero");
    const fromAcct = GP.account(o.from);
    const toAcct = GP.account(o.to);

    if (fromAcct) {
      if (fromAcct.status !== "ACTIVE") throw new Error("Source account is " + fromAcct.status);
      const cust = GP.customer(fromAcct.customerId);
      if (cust && cust.status === "FROZEN" && !o.force) throw new Error("Account holder is frozen");
      if (Number(fromAcct.available) < amount) throw new Error("Insufficient available balance");
      fromAcct.available = U.round(Number(fromAcct.available) - amount, 8);
      fromAcct.balance = U.round(Number(fromAcct.balance) - amount, 8);
    }
    if (toAcct) {
      if (toAcct.status !== "ACTIVE" && !o.force) throw new Error("Destination account is " + toAcct.status);
      toAcct.available = U.round(Number(toAcct.available) + amount, 8);
      toAcct.balance = U.round(Number(toAcct.balance) + amount, 8);
    }

    const tx = {
      id: U.uid("TX"),
      ref: o.ref || U.ref(),
      ts: U.now(),
      type: o.type || "TRANSFER",
      from: o.from || null,
      to: o.to || null,
      amount: amount,
      currency: o.currency || (fromAcct ? fromAcct.currency : (toAcct ? toAcct.currency : "NGN")),
      narration: o.narration || "",
      status: o.status || "SUCCESS",
      channel: o.channel || "INTERNAL",
      actor: o.actor || "SYSTEM",
      meta: o.meta || {}
    };
    GP.state.transactions.unshift(tx);

    GP.ledger.post(o.narration || (tx.type + " " + tx.ref), [
      { account: o.from || "2100", dr: amount, cr: 0 },
      { account: o.to || "2100", dr: 0, cr: amount }
    ], { txId: tx.id });

    GP.save();
    GP.emit("tx", tx);
    return tx;
  };

  /* ---------------------------------------------------------
     11. APPROVALS
     --------------------------------------------------------- */
  GP.approval = {
    create: function (kind, payload, requestedBy) {
      const a = {
        id: U.uid("APR"),
        ts: U.now(),
        kind: kind,
        payload: payload,
        status: "PENDING",
        requestedBy: requestedBy || "CUSTOMER",
        decidedBy: null,
        decidedAt: null,
        note: ""
      };
      GP.state.approvals.unshift(a);
      GP.save();
      GP.emit("approval", a);
      return a;
    },
    decide: function (id, decision, note) {
      const a = (GP.state.approvals || []).find(function (x) { return x.id === id; });
      if (!a) throw new Error("Approval not found");
      a.status = decision;
      a.decidedBy = GP.OWNER.name;
      a.decidedAt = U.now();
      a.note = note || "";
      GP.save();
      GP.emit("approval:decided", a);
      return a;
    },
    pending: function () {
      return (GP.state.approvals || []).filter(function (a) { return a.status === "PENDING"; });
    }
  };

  /* ---------------------------------------------------------
     12. AUDIT + NOTIFICATIONS
     --------------------------------------------------------- */
  GP.audit = function (action, detail, actor) {
    if (!GP.state) return;
    GP.state.audit.unshift({
      id: U.uid("AUD"), ts: U.now(), action: action, detail: detail,
      actor: actor || (GP.session && GP.session.name) || "SYSTEM",
      device: GP.device ? GP.device.summary() : "unknown"
    });
    if (GP.state.audit.length > 800) GP.state.audit.length = 800;
    GP.save();
  };

  /* ---------------------------------------------------------
     12b. ACCOUNT NUMBER RULES — every account is exactly 10 digits
     --------------------------------------------------------- */
  U.acct10 = function (n) {
    var d = String(n == null ? "" : n).replace(/\D/g, "");
    if (!d) return "";
    return d.length >= 10 ? d.slice(-10) : ("0000000000" + d).slice(-10);
  };
  GP.isAcct = function (n) { return /^\d{10}$/.test(String(n || "")); };
  GP.nextAccountNo = function (currency) {
    var prefix = currency === "USD" ? "2" : "1";
    var used = {};
    (GP.state.accounts || []).forEach(function (a) { used[String(a.no)] = true; });
    var seq = 1;
    while (used[prefix + ("00000000" + seq).slice(-9)]) seq++;
    return prefix + ("00000000" + seq).slice(-9);
  };

  /* ---------------------------------------------------------
     12c. TRANSACTION VAULT — tamper-evident, mirrored, hidden
     The transaction register is hash-chained and mirrored to a
     second storage key. If anyone deletes, edits or truncates the
     register, the guard detects it on the next boot and restores
     the mirrored copy, then raises a security alarm.
     --------------------------------------------------------- */
  GP.VAULT_MIRROR = "gp_tx_mirror_v1";
  GP.VAULT_GUARD = "gp_tx_guard_v1";
  GP.VAULT_UNLOCK = "gp_vault_unlock_v1";

  GP.vault = {
    hash: function (str) {
      var h1 = 0x811c9dc5, h2 = 0x1000193;
      for (var i = 0; i < str.length; i++) {
        var c = str.charCodeAt(i);
        h1 = (h1 ^ c) >>> 0; h1 = (h1 * 0x01000193) >>> 0;
        h2 = (h2 + c * (i + 7)) >>> 0; h2 = (h2 ^ (h2 << 5)) >>> 0;
      }
      return ("00000000" + h1.toString(16)).slice(-8) + ("00000000" + h2.toString(16)).slice(-8);
    },
    chain: function (txs) {
      var list = (txs || []).slice().reverse(); /* oldest first */
      var prev = "GENESIS";
      var out = [];
      list.forEach(function (t) {
        var payload = [t.id, t.ref, t.ts, t.from, t.to, t.amount, t.currency, t.status, t.type].join("|");
        prev = GP.vault.hash(prev + "::" + payload);
        out.push({ id: t.id, h: prev });
      });
      return out;
    },
    head: function (txs) {
      var c = GP.vault.chain(txs);
      return c.length ? c[c.length - 1].h : "EMPTY";
    },
    seal: function () {
      if (!GP.state) return null;
      var txs = GP.state.transactions || [];
      var c = GP.vault.chain(txs);
      var guard = {
        count: txs.length,
        head: c.length ? c[c.length - 1].h : "EMPTY",
        ids: GP.vault.hash(c.map(function (x) { return x.id; }).join(",")),
        sealedAt: U.now()
      };
      GP.state.vault = guard;
      try {
        localStorage.setItem(GP.VAULT_GUARD, JSON.stringify(guard));
        localStorage.setItem(GP.VAULT_MIRROR, JSON.stringify({ guard: guard, transactions: txs }));
      } catch (e) { }
      return guard;
    },
    verify: function () {
      var txs = (GP.state && GP.state.transactions) || [];
      var live = {
        count: txs.length,
        head: GP.vault.head(txs),
        ids: GP.vault.hash(GP.vault.chain(txs).map(function (x) { return x.id; }).join(","))
      };
      var stored = GP.state.vault || {};
      try {
        var g = JSON.parse(localStorage.getItem(GP.VAULT_GUARD) || "null");
        if (g && (!stored.count && !stored.head)) stored = g;
      } catch (e) { }
      var tampered = !stored || stored.count !== live.count || stored.head !== live.head || stored.ids !== live.ids;
      return { ok: !tampered, live: live, stored: stored };
    },
    restore: function () {
      try {
        var m = JSON.parse(localStorage.getItem(GP.VAULT_MIRROR) || "null");
        if (!m || !m.transactions) return false;
        var check = GP.vault.hash(GP.vault.chain(m.transactions).map(function (x) { return x.id; }).join(","));
        if (m.guard && m.guard.ids !== check) return false;
        GP.state.transactions = m.transactions;
        GP.state.vault = m.guard;
        GP.save(true);
        return true;
      } catch (e) { return false; }
    },
    audit: function () {
      var v = GP.vault.verify();
      if (v.ok) { GP.vault.seal(); return v; }
      var restored = GP.vault.restore();
      var detail = "Transaction register integrity failure — live " + v.live.count + " / sealed " +
        (v.stored ? v.stored.count : "?") + " entries. " + (restored ? "Mirror restored." : "Mirror could not restore.");
      GP.audit("VAULT_TAMPER", detail, "SYSTEM");
      if (GP.state) {
        GP.state.alarms = GP.state.alarms || [];
        GP.state.alarms.unshift({
          id: U.uid("ALM"), ts: U.now(), level: "HIGH",
          title: "Transaction register tampering detected",
          detail: detail
        });
        GP.save(true);
      }
      return { ok: false, restored: restored, detail: detail };
    },
    unlocked: function () {
      try {
        var t = Number(sessionStorage.getItem(GP.VAULT_UNLOCK) || 0);
        return t && (Date.now() - t) < 30 * 60 * 1000;
      } catch (e) { return false; }
    },
    unlock: function () {
      try { sessionStorage.setItem(GP.VAULT_UNLOCK, String(Date.now())); } catch (e) { }
      GP.emit("vault:unlocked", true);
    },
    lock: function () {
      try { sessionStorage.removeItem(GP.VAULT_UNLOCK); } catch (e) { }
      GP.emit("vault:locked", true);
    }
  };

  GP.notify = function (customerId, title, body, kind) {
    GP.state.notifications.unshift({
      id: U.uid("NTF"), ts: U.now(), customerId: customerId || "ALL",
      title: title, body: body, kind: kind || "info", read: false
    });
    GP.save();
    GP.emit("notify", { customerId: customerId, title: title });
  };

  /* ---------------------------------------------------------
     13. DEVICE FINGERPRINT (used by Security Terminal)
     --------------------------------------------------------- */
  GP.device = {
    info: function () {
      const ua = navigator.userAgent;
      const platform = navigator.platform || "unknown";
      const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
      const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /Firefox\//.test(ua) ? "Firefox" : "Unknown";
      const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "Unknown";
      return {
        ua: ua, platform: platform, browser: browser, os: os,
        deviceType: isMobile ? "Mobile" : "Desktop",
        cores: navigator.hardwareConcurrency || "n/a",
        memory: navigator.deviceMemory || "n/a",
        lang: navigator.language,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        screen: screen.width + "x" + screen.height,
        dpr: window.devicePixelRatio,
        online: navigator.onLine,
        connection: (navigator.connection && (navigator.connection.effectiveType || navigator.connection.type)) || "unknown",
        serial: GP.device.serial()
      };
    },
    serial: function () {
      let s = localStorage.getItem("gp_device_serial");
      if (!s) {
        s = "GPSN-" + C.randomHex(6).toUpperCase();
        localStorage.setItem("gp_device_serial", s);
      }
      return s;
    },
    summary: function () {
      const i = GP.device.info();
      return i.os + " / " + i.browser + " / " + i.serial;
    }
  };

  /* ---------------------------------------------------------
     14. OPTIONAL REMOTE SYNC (Supabase REST — no SDK needed)
     --------------------------------------------------------- */
  GP.remote = {
    cfg: function () { return (GP.state.integrations || {}).supabase || {}; },
    enabled: function () { const c = GP.remote.cfg(); return !!(c.enabled && c.url && c.anonKey); },
    headers: function () {
      const c = GP.remote.cfg();
      return {
        "Content-Type": "application/json",
        "apikey": c.anonKey,
        "Authorization": "Bearer " + c.anonKey,
        "Prefer": "resolution=merge-duplicates"
      };
    },
    push: async function () {
      if (!GP.remote.enabled()) throw new Error("Supabase sync not configured");
      const c = GP.remote.cfg();
      const url = c.url.replace(/\/$/, "") + "/rest/v1/gp_state?on_conflict=id";
      const res = await fetch(url, {
        method: "POST",
        headers: GP.remote.headers(),
        body: JSON.stringify([{ id: "master", data: GP.state, updated_at: new Date().toISOString() }])
      });
      if (!res.ok) throw new Error("Sync push failed: " + res.status);
      return true;
    },
    pull: async function () {
      if (!GP.remote.enabled()) throw new Error("Supabase sync not configured");
      const c = GP.remote.cfg();
      const url = c.url.replace(/\/$/, "") + "/rest/v1/gp_state?id=eq.master&select=data";
      const res = await fetch(url, { headers: GP.remote.headers() });
      if (!res.ok) throw new Error("Sync pull failed: " + res.status);
      const rows = await res.json();
      if (rows && rows[0] && rows[0].data) {
        GP.state = rows[0].data;
        GP.save(true);
        return true;
      }
      return false;
    }
  };

  /* ---------------------------------------------------------
     15. LIVE PRICES (public CoinGecko — no key required)
     --------------------------------------------------------- */
  GP.prices = {
    cache: null,
    at: 0,
    fallback: { BTC: 96420, ETH: 3280.5, USDT: 1, USDC: 1, CELO: 0.62, TRX: 0.21, PGC: 0.045, NGN: 0.00065, GBP: 1.27, EUR: 1.09 },
    get: async function () {
      if (GP.prices.cache && Date.now() - GP.prices.at < 60000) return GP.prices.cache;
      try {
        const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,tether,usd-coin,celo,tron&vs_currencies=usd", { cache: "no-store" });
        if (!r.ok) throw new Error("price feed " + r.status);
        const d = await r.json();
        const p = Object.assign({}, GP.prices.fallback);
        if (d.bitcoin) p.BTC = d.bitcoin.usd;
        if (d.ethereum) p.ETH = d.ethereum.usd;
        if (d.tether) p.USDT = d.tether.usd;
        if (d["usd-coin"]) p.USDC = d["usd-coin"].usd;
        if (d.celo) p.CELO = d.celo.usd;
        if (d.tron) p.TRX = d.tron.usd;
        GP.prices.cache = p; GP.prices.at = Date.now();
        return p;
      } catch (e) {
        GP.prices.cache = GP.prices.fallback;
        GP.prices.at = Date.now();
        return GP.prices.fallback;
      }
    },
    usd: async function (currency) {
      const p = await GP.prices.get();
      return p[currency] || 1;
    }
  };

  /* ---------------------------------------------------------
     16. SESSION
     --------------------------------------------------------- */
  GP.session = null;

  GP.setSession = function (s) {
    GP.session = s;
    try { localStorage.setItem(GP.SESSION_KEY, JSON.stringify(s)); } catch (e) { }
    try { GP.presence.touch(s); } catch (e) { }
    GP.emit("session", s);
  };

  /* ---------------------------------------------------------
     16b. PRESENCE — every sign-in leaves a traceable footprint
     --------------------------------------------------------- */
  GP.presence = {
    touch: function (s) {
      if (!GP.state || !s) return;
      GP.state.presence = GP.state.presence || [];
      const d = GP.device.info();
      const rec = {
        id: U.uid("PRS"),
        ts: U.now(),
        customerId: s.customerId || null,
        name: s.name || "Unknown",
        role: s.role || "customer",
        serial: d.serial,
        device: d.os + " / " + d.browser,
        type: d.deviceType,
        screen: d.screen,
        tz: d.tz,
        connection: d.connection,
        online: d.online,
        ip: localStorage.getItem("gp_last_ip") || "resolving",
        ua: d.ua,
        city: localStorage.getItem("gp_last_city") || "",
        country: localStorage.getItem("gp_last_country") || "",
        lat: Number(localStorage.getItem("gp_last_lat") || 0) || null,
        lng: Number(localStorage.getItem("gp_last_lng") || 0) || null
      };
      const i = GP.state.presence.findIndex(function (p) { return p.customerId === s.customerId; });
      if (i !== -1) {
        const keepId = GP.state.presence[i].id;
        GP.state.presence[i] = Object.assign({}, rec, { id: keepId, firstSeen: GP.state.presence[i].ts });
      } else {
        GP.state.presence.unshift(rec);
      }
      if (GP.state.presence.length > 200) GP.state.presence.length = 200;
      GP.save();
    },
    all: function () { return (GP.state && GP.state.presence) || []; }
  };

  GP.getSession = function () {
    if (GP.session) return GP.session;
    try {
      const raw = localStorage.getItem(GP.SESSION_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || !s.ts) return null;
      if (Date.now() - new Date(s.ts).getTime() > 12 * 3600 * 1000) {
        localStorage.removeItem(GP.SESSION_KEY);
        return null;
      }
      GP.session = s;
      return s;
    } catch (e) { return null; }
  };

  GP.logout = function () {
    GP.audit("LOGOUT", "Session terminated");
    GP.session = null;
    localStorage.removeItem(GP.SESSION_KEY);
    location.href = "index.html";
  };

  /* Route guards */
  GP.guard = function (level) {
    const s = GP.getSession();
    if (!s) { location.href = "index.html?next=" + encodeURIComponent(location.pathname.split("/").pop()); return null; }
    if (level === "master" && s.role !== "master") {
      U.toast("Master access only", "err");
      location.href = "hub.html";
      return null;
    }
    if (level === "customer" && s.role !== "customer" && s.role !== "master") {
      location.href = "index.html";
      return null;
    }
    return s;
  };

  /* ---------------------------------------------------------
     17. SHELL RENDER HELPERS
     --------------------------------------------------------- */
  GP.shell = {
    side: function (active) {
      const s = GP.getSession() || {};
      const isMaster = s.role === "master";
      const nav = [
        { sec: "Global Pilgrim" },
        { href: "hub.html", icon: "◈", label: "Section Hub" },
        { href: "customer.html", icon: "👤", label: "Customer Portal" },
        { sec: "Sections" },
        { href: "bank.html", icon: "A", label: "Global Pilgrim Bank" },
        { href: "trading.html", icon: "B", label: "Global Pilgrim Trading" },
        { href: "mining.html", icon: "C", label: "Global Pilgrim Mining" },
        { href: "wallet.html", icon: "D", label: "Global Pilgrim Wallet" },
        { href: "blockchain.html", icon: "E", label: "Pilgrim Blockchain" },
        { href: "network.html", icon: "F", label: "Global Pilgrim Network" },
        { sec: "Control" },
        { href: "admin.html", icon: "⚙", label: "Master Admin" },
        { href: "security.html", icon: "🛡", label: "Security Terminal" },
        { href: "media.html", icon: "▶", label: "Media & Calls" }
      ];
      let html = '<div class="brand"><div class="brand-mark sm">GP</div><div class="brand-txt"><strong>Global Pilgrim</strong><span>Mother Bank Plc</span></div></div>';
      nav.forEach(function (n) {
        if (n.sec) { html += '<div class="side-sec">' + n.sec + "</div>"; return; }
        if (n.href === "admin.html" && !isMaster) return;
        if (n.href === "security.html" && !isMaster) return;
        const act = active === n.href ? " active" : "";
        html += '<a class="nav' + act + '" href="' + n.href + '"><span class="i">' + n.icon + "</span>" + n.label + "</a>";
      });
      html += '<div class="side-foot"><div style="margin-bottom:.4rem">' + U.esc(s.name || "Guest") + "</div>" +
        '<div class="mono tiny">' + U.esc(s.role ? s.role.toUpperCase() : "NO SESSION") + "</div>" +
        '<button class="btn btn-sm btn-ghost mt1" style="width:100%" onclick="GP.logout()">Sign out</button></div>';
      return html;
    },
    topbar: function (title, crumb) {
      const s = GP.getSession() || {};
      const initials = (s.name || "GP").split(" ").map(function (x) { return x[0]; }).slice(0, 2).join("").toUpperCase();
      return '<div class="topbar">' +
        '<div style="display:flex;gap:.7rem;align-items:center">' +
        '<button class="btn btn-sm menu-btn" onclick="GP.toggleMenu()">☰</button>' +
        "<div><div class=\"crumb\">" + (crumb || "Global Pilgrim") + "</div><h1 class=\"page-title\">" + U.esc(title) + "</h1></div></div>" +
        '<div class="row" style="gap:.6rem">' +
        '<span class="badge ok"><span class="dot live"></span> Live</span>' +
        '<div class="who"><div class="avatar">' + U.esc(initials) + "</div><div><b>" + U.esc(s.name || "Guest") + "</b><span>" + U.esc(s.role === "master" ? "Master Administrator" : s.role === "customer" ? "Customer" : "Visitor") + "</span></div></div>" +
        "</div></div>";
    },
    mount: function (active, title, crumb) {
      const side = document.getElementById("gp-side");
      const main = document.getElementById("gp-main");
      if (side) side.innerHTML = GP.shell.side(active);
      if (main) main.insertAdjacentHTML("afterbegin", GP.shell.topbar(title, crumb));
    }
  };

  GP.toggleMenu = function () {
    const side = document.getElementById("gp-side");
    if (!side) return;
    side.classList.toggle("open");
    let scrim = document.querySelector(".scrim");
    if (!scrim) {
      scrim = document.createElement("div");
      scrim.className = "scrim";
      scrim.onclick = function () { side.classList.remove("open"); scrim.classList.remove("show"); };
      document.body.appendChild(scrim);
    }
    scrim.classList.toggle("show", side.classList.contains("open"));
  };

  /* Tabs */
  GP.tabs = function (rootSel) {
    const root = document.querySelector(rootSel);
    if (!root) return;
    root.querySelectorAll(".tab").forEach(function (t) {
      t.addEventListener("click", function () {
        root.querySelectorAll(".tab").forEach(function (x) { x.classList.remove("active"); });
        t.classList.add("active");
        const id = t.getAttribute("data-tab");
        document.querySelectorAll(".panel").forEach(function (p) { p.classList.remove("active"); });
        const p = document.getElementById(id);
        if (p) p.classList.add("active");
        GP.emit("tab", id);
      });
    });
  };

  /* Modal */
  GP.modal = {
    open: function (id) { const m = document.getElementById(id); if (m) m.classList.add("open"); },
    close: function (id) { const m = document.getElementById(id); if (m) m.classList.remove("open"); },
    html: function (title, bodyHtml, footerHtml, wide) {
      let host = document.getElementById("gp-modal-host");
      if (!host) {
        host = document.createElement("div");
        host.id = "gp-modal-host";
        document.body.appendChild(host);
      }
      host.innerHTML = '<div class="modal open" id="gp-dyn-modal"><div class="modal-box' + (wide ? " wide" : "") + '">' +
        '<div class="modal-h"><h3>' + title + '</h3><button class="x" onclick="GP.modal.close(\'gp-dyn-modal\')">×</button></div>' +
        '<div class="modal-b">' + bodyHtml + "</div>" +
        (footerHtml ? '<div class="modal-f">' + footerHtml + "</div>" : "") +
        "</div></div>";
      return host;
    }
  };

  /* Simple receipt renderer */
  GP.receiptHTML = function (tx, extra) {
    const fromC = tx.from ? GP.customer((GP.account(tx.from) || {}).customerId) : null;
    const toC = tx.to ? GP.customer((GP.account(tx.to) || {}).customerId) : null;
    const e = extra || {};
    return '<div class="receipt">' +
      '<div class="r-head"><h4>GLOBAL PILGRIM</h4><div style="font-size:.7rem;letter-spacing:.14em">MOTHER BANK PLC</div>' +
      '<div style="font-size:.66rem;margin-top:.35rem">Transaction Receipt</div></div>' +
      '<div class="r-row"><span>Reference</span><b>' + U.esc(tx.ref) + "</b></div>" +
      '<div class="r-row"><span>Date / Time</span><b>' + U.fmtDate(tx.ts) + "</b></div>" +
      '<div class="r-row"><span>Type</span><b>' + U.esc(tx.type) + "</b></div>" +
      '<div class="r-row"><span>Sender</span><b>' + U.esc(e.senderName || (fromC ? fromC.name : "GLOBAL PILGRIM")) + "</b></div>" +
      '<div class="r-row"><span>Sender Account</span><b>' + U.esc(tx.from || "—") + "</b></div>" +
      '<div class="r-row"><span>Receiver</span><b>' + U.esc(e.receiverName || (toC ? toC.name : "—")) + "</b></div>" +
      '<div class="r-row"><span>Receiver Account</span><b>' + U.esc(tx.to || "—") + "</b></div>" +
      '<div class="r-row"><span>Bank / Network</span><b>' + U.esc(e.bank || "Global Pilgrim Bank") + "</b></div>" +
      '<div class="r-row"><span>Channel</span><b>' + U.esc(tx.channel) + "</b></div>" +
      '<div class="r-row"><span>Narration</span><b>' + U.esc(tx.narration || "—") + "</b></div>" +
      '<div class="r-total"><span>TOTAL</span><span>' + U.money(tx.amount, tx.currency) + "</span></div>" +
      '<div class="r-seal">SEALED &amp; SIGNED BY GLOBAL PILGRIM ENGINE<br>STATUS: ' + U.esc(tx.status) + "</div>" +
      "</div>";
  };

  /* Print helper */
  GP.printNode = function (html) {
    const w = window.open("", "_blank", "width=520,height=760");
    if (!w) { U.toast("Allow pop-ups to print", "warn"); return; }
    w.document.write('<!doctype html><html><head><title>Global Pilgrim Receipt</title>' +
      '<style>body{font-family:system-ui;padding:16px;background:#fff}.receipt{background:#f7f5ef;color:#12161f;border-radius:14px;padding:18px;font-family:ui-monospace,monospace;font-size:13px;max-width:430px;margin:auto}' +
      ".receipt h4{margin:0 0 2px;font-family:system-ui}.receipt .r-head{text-align:center;border-bottom:1px dashed #b9b3a4;padding-bottom:10px;margin-bottom:12px}" +
      ".receipt .r-row{display:flex;justify-content:space-between;gap:12px;padding:3px 0;border-bottom:1px dotted #d8d2c4}.receipt .r-row span:first-child{color:#5c6472}" +
      ".receipt .r-total{display:flex;justify-content:space-between;font-weight:700;font-size:15px;margin-top:10px;padding-top:8px;border-top:2px solid #12161f}" +
      ".receipt .r-seal{margin-top:10px;text-align:center;font-size:10px;color:#5c6472;letter-spacing:1px}</style></head><body>" + html + "</body></html>");
    w.document.close();
    setTimeout(function () { w.print(); }, 400);
  };

  /* Number/currency input helper */
  GP.parseAmount = function (v) {
    const n = Number(String(v || "").replace(/[^0-9.\-]/g, ""));
    return isFinite(n) ? n : 0;
  };

  /* Boot convenience for pages */
  GP.boot = async function (opts) {
    const o = opts || {};
    await GP.init();
    const s = GP.getSession();
    if (opts.guard) {
      const g = GP.guard(opts.guard);
      if (!g) return null;
    }
    if (opts.active) GP.shell.mount(opts.guard === "master" ? opts.active : opts.active, opts.title || "", opts.crumb || "Global Pilgrim");
    if (GP.state.settings.maintenance && (GP.getSession() || {}).role !== "master") {
      document.body.innerHTML = '<div class="center" style="min-height:100vh;padding:2rem"><div class="card pad-lg tc"><h2>Maintenance Mode</h3><p class="muted">Global Pilgrim is temporarily offline for scheduled maintenance. Please try again shortly.</p></div></div>';
      return null;
    }
    return GP.state;
  };

  /* ---------------------------------------------------------
     PWA — service worker registration (install / offline shell)
     --------------------------------------------------------- */
  GP.pwa = {
    register: function () {
      if (!("serviceWorker" in navigator)) return;
      if (location.protocol !== "https:" && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
      window.addEventListener("load", function () {
        navigator.serviceWorker.register("sw.js").then(function (reg) {
          GP.emit("pwa:registered", reg);
        }).catch(function () { /* offline shell unavailable — app still works */ });
      });
    },
    install: function () {
      if (GP._deferredPrompt) {
        GP._deferredPrompt.prompt();
        GP._deferredPrompt.userChoice.then(function () { GP._deferredPrompt = null; });
        return true;
      }
      U.toast("Use your browser menu → Install app / Add to Home Screen", "warn", 5000);
      return false;
    }
  };
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    GP._deferredPrompt = e;
    GP.emit("pwa:installable", true);
  });
  try { GP.pwa.register(); } catch (e) { }

  global.GP = GP;
})(window);
