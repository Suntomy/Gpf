/* =====================================================================
   GLOBAL PILGRIM — SECURITY TERMINAL
   Live camera · satellite locator · device forensics · presence tracking
   · threat alarms · pre-login live search
   ===================================================================== */
(function () {
  "use strict";

  var U = GP.util;
  var A = GP.auth;
  var S = (window.GPSecurity = {});

  var map = null, osmLayer = null, satLayer = null, meMarker = null, userLayer = null;
  var stream = null, recorder = null, chunks = [], recording = false;
  var audioCtx = null, analyser = null, micRAF = null, recognition = null;
  var myIP = "—", myGeo = null, camReady = false;

  function $(id) { return document.getElementById(id); }
  function val(id) { var e = $(id); return e ? String(e.value || "").trim() : ""; }

  /* ------------------------------------------------------------------
     BOOT
     ------------------------------------------------------------------ */
  S.init = async function () {
    await GP.init();
    GP.state.alarms = GP.state.alarms || [];

    renderClock();
    setInterval(renderClock, 1000);
    wireGate();
    wireSearch();

    if (A.securityGateOpen()) unlock();
    else showGate();
  };

  function showGate() {
    $("gateView").style.display = "flex";
    $("termView").style.display = "none";
    A.renderGoogleButton("googleBtn", function (payload) {
      var emails = (GP.OWNER.emails || []).map(function (e) { return e.toLowerCase(); });
      if (payload && payload.email && emails.indexOf(String(payload.email).toLowerCase()) !== -1) {
        $("gateMsg").innerHTML = '<span style="color:var(--green)">Google verified as ' + U.esc(payload.email) + ". Enter your authenticator code to finish.</span>";
        S.googleVerified = payload;
      } else {
        raiseAlarm("HIGH", "Google identity rejected", (payload && payload.email) || "unknown account");
        $("gateMsg").innerHTML = '<span style="color:var(--red)">That Google account is not registered to the owner.</span>';
      }
    });
  }

  function unlock() {
    $("gateView").style.display = "none";
    $("termView").style.display = "";
    initMap();
    renderDevice();
    renderUsers();
    renderAlarms();
    renderAudit();
    resolveIP();
    setTimeout(function () { locateMe(true); }, 600);
    setInterval(function () { renderUsers(); renderAlarms(); renderAudit(); }, 5000);
  }

  function renderClock() {
    var el = document.getElementById("clock");
    if (!el) return;
    var d = new Date();
    el.textContent = d.toLocaleTimeString("en-GB") + " · " + d.toISOString().slice(0, 10);
  }

  /* ------------------------------------------------------------------
     GATE
   ------------------------------------------------------------------ */
  function wireGate() {
    var btn = document.getElementById("btnTotp");
    if (btn) btn.addEventListener("click", doUnlock);
    var totp = document.getElementById("gateTotp");
    if (totp) totp.addEventListener("keydown", function (e) { if (e.key === "Enter") doUnlock(); });
  }

  async function doUnlock() {
    var code = val("gateTotp");
    var msg = $("gateMsg");
    if (!/^\d{6}$/.test(code)) {
      if (msg) msg.innerHTML = '<span style="color:var(--red)">Enter the 6-digit code from your authenticator app.</span>';
      return;
    }
    var r = await A.securityGate(code);
    if (!r.ok) {
      raiseAlarm("HIGH", "Failed security-terminal check-in", "Authenticator code rejected from " + myIP + " · " + GP.device.serial());
      if (msg) msg.innerHTML = '<span style="color:var(--red)">' + U.esc(r.message) + " The attempt has been logged and the owner has been alerted.</span>";
      U.toast("Access denied — alarm raised", "err");
      return;
    }
    if (msg) msg.innerHTML = '<span style="color:var(--green)">Access granted. Opening terminal…</span>';
    U.toast("Terminal unlocked", "ok");
    unlock();
  }

  /* ------------------------------------------------------------------
     PRE-LOGIN LIVE SEARCH
     ------------------------------------------------------------------ */
  function wireSearch() {
    var inp = $("gateSearch");
    if (!inp) return;
    inp.addEventListener("input", U.debounce(function () { runSearch(val("gateSearch")); }, 260));
  }

  function runSearch(q) {
    var box = $("gateResults");
    if (!box) return;
    q = String(q || "").trim().toLowerCase();
    if (q.length < 2) { box.innerHTML = ""; return; }

    var out = [];

    (GP.state.customers || []).forEach(function (c) {
      var hay = [c.name, c.email, c.phone, c.gpNo, c.id, c.bvn, c.nin].join(" ").toLowerCase();
      if (hay.indexOf(q) !== -1) {
        out.push({ t: "Customer", n: c.name, s: "GP" + c.gpNo + " · " + c.status + " · " + (c.kyc ? c.kyc.level : "TIER 1") });
      }
    });

    (GP.state.accounts || []).forEach(function (a) {
      if (a.no.indexOf(q) !== -1) {
        var c = GP.customer(a.customerId);
        out.push({ t: "Account " + a.currency, n: (c ? c.name : a.customerId), s: a.no + " · " + U.money(a.balance, a.currency) });
      }
    });

    (GP.state.transactions || []).forEach(function (t) {
      if (String(t.ref).toLowerCase().indexOf(q) !== -1) {
        out.push({ t: "Transaction", n: t.type.replace(/_/g, " "), s: t.ref + " · " + t.status + " · " + U.money(t.amount, t.currency) });
      }
    });

    (GP.presence.all() || []).forEach(function (p) {
      var hay = [p.name, p.serial, p.ip, p.device, p.city, p.country].join(" ").toLowerCase();
      if (hay.indexOf(q) !== -1) out.push({ t: "Device", n: p.name, s: p.serial + " · " + (p.ip || "—") + " · " + (p.city || p.tz || "") });
    });

    (GP.state.audit || []).forEach(function (a) {
      if (String(a.action).toLowerCase().indexOf(q) !== -1 || String(a.detail).toLowerCase().indexOf(q) !== -1) {
        out.push({ t: "Audit", n: a.action, s: a.detail });
      }
    });

    box.innerHTML = out.slice(0, 14).map(function (r) {
      return '<div class="gr-item"><span><b>' + U.esc(r.t) + "</b> · " + U.esc(r.n) + "</span><span>" + U.esc(r.s) + "</span></div>";
    }).join("") || '<div class="gr-item"><span>No matching record in the Global Pilgrim index.</span></div>';
  }

  /* ------------------------------------------------------------------
     IP + GEOLOCATION
     ------------------------------------------------------------------ */
  async function resolveIP() {
    /* Provider chain: ipwho.is → ipapi.co → ipify (IP only). */
    try {
      var r = await fetch("https://ipwho.is/", { cache: "no-store" });
      if (r.ok) {
        var d = await r.json();
        if (d && d.success !== false && d.ip) {
          myIP = d.ip;
          myGeo = {
            city: d.city || "", region: d.region || "", country: d.country || "",
            lat: d.latitude, lng: d.longitude,
            isp: (d.connection && d.connection.isp) || "", type: (d.connection && d.connection.type) || ""
          };
          cacheGeo(); paintGeo(); return;
        }
      }
    } catch (e) { }

    try {
      var r2 = await fetch("https://ipapi.co/json/", { cache: "no-store" });
      if (r2.ok) {
        var d2 = await r2.json();
        if (d2 && d2.ip && !d2.error) {
          myIP = d2.ip;
          myGeo = {
            city: d2.city || "", region: d2.region || "", country: d2.country_name || "",
            lat: d2.latitude, lng: d2.longitude,
            isp: d2.org || "", type: d2.version || ""
          };
          cacheGeo(); paintGeo(); return;
        }
      }
    } catch (e2) { }

    try {
      var r3 = await fetch("https://api.ipify.org?format=json", { cache: "no-store" });
      var d3 = await r3.json();
      myIP = d3.ip || "—";
      var b = $("ipBadge"); if (b) b.textContent = "IP " + myIP;
      localStorage.setItem("gp_last_ip", myIP);
      if (map) map.setView([6.5244, 3.3792], 11);
    } catch (e3) { }
  }

  function cacheGeo() {
    try {
      localStorage.setItem("gp_last_ip", myIP);
      if (myGeo) {
        localStorage.setItem("gp_last_city", myGeo.city || "");
        localStorage.setItem("gp_last_country", myGeo.country || "");
        localStorage.setItem("gp_last_lat", String(myGeo.lat || ""));
        localStorage.setItem("gp_last_lng", String(myGeo.lng || ""));
      }
    } catch (e) { }
  }

  function paintGeo() {
    var b = $("ipBadge"); if (b) b.textContent = "IP " + myIP;
    if (!myGeo) return;
    var set = function (id, v) { var e = $(id); if (e) e.textContent = v || "—"; };
    set("mCoords", (myGeo.lat != null ? Number(myGeo.lat).toFixed(5) + ", " + Number(myGeo.lng).toFixed(5) : "—"));
    set("mStreet", myGeo.isp ? myGeo.isp + " network" : "—");
    set("mCity", [myGeo.city, myGeo.region].filter(Boolean).join(", "));
    set("mCountry", myGeo.country);
    set("mNet", (myGeo.type || "unknown") + " · " + (navigator.connection ? navigator.connection.effectiveType : "n/a"));
    if (map && myGeo.lat != null) {
      map.setView([myGeo.lat, myGeo.lng], 12);
      if (meMarker) meMarker.setLatLng([myGeo.lat, myGeo.lng]);
      else meMarker = L.marker([myGeo.lat, myGeo.lng], { title: "This terminal" }).addTo(map).bindPopup("This terminal · " + myIP);
    }
  }

  /* ------------------------------------------------------------------
     MAP
     ------------------------------------------------------------------ */
  function initMap() {
    if (map || typeof L === "undefined") return;
    var el = $("map");
    if (!el) return;
    map = L.map(el, { zoomControl: true, attributionControl: false }).setView([6.5244, 3.3792], 11);
    osmLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 });
    satLayer = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19 });
    osmLayer.addTo(map);
    userLayer = L.layerGroup().addTo(map);

    var sat = $("btnSat"), street = $("btnStreet"), loc = $("btnLocate");
    if (sat) sat.addEventListener("click", function () { map.removeLayer(osmLayer); satLayer.addTo(map); });
    if (street) street.addEventListener("click", function () { map.removeLayer(satLayer); osmLayer.addTo(map); });
    if (loc) loc.addEventListener("click", function () { locateMe(false); });

    if (myGeo && myGeo.lat != null) paintGeo();
  }

  function locateMe(quiet) {
    if (!navigator.geolocation) {
      if (!quiet) U.toast("Geolocation is not available in this browser", "err");
      return;
    }
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lat = pos.coords.latitude, lng = pos.coords.longitude, acc = pos.coords.accuracy;
      var set = function (id, v) { var e = $(id); if (e) e.textContent = v; };
      set("mCoords", lat.toFixed(5) + ", " + lng.toFixed(5));
      set("mAcc", "±" + Math.round(acc) + " m");
      localStorage.setItem("gp_last_lat", String(lat));
      localStorage.setItem("gp_last_lng", String(lng));
      if (map) {
        map.setView([lat, lng], 16);
        if (meMarker) meMarker.setLatLng([lat, lng]);
        else meMarker = L.marker([lat, lng], { title: "This terminal" }).addTo(map);
        meMarker.bindPopup("This terminal · " + myIP + "<br>±" + Math.round(acc) + " m").openPopup();
        L.circle([lat, lng], { radius: acc, color: "#d4af37", fillOpacity: 0.08, weight: 1 }).addTo(map);
      }
      if (!quiet) U.toast("Location locked", "ok");
      reverseGeocode(lat, lng);
    }, function (err) {
      if (!quiet) U.toast("Location unavailable: " + err.message, "err");
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
  }

  async function reverseGeocode(lat, lng) {
    try {
      var r = await fetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=" + lat + "&lon=" + lng, { headers: { "Accept": "application/json" } });
      if (!r.ok) return;
      var d = await r.json();
      var a = d.address || {};
      var set = function (id, v) { var e = $(id); if (e) e.textContent = v || "—"; };
      set("mStreet", [a.house_number, a.road].filter(Boolean).join(" ") || a.suburb || a.neighbourhood || "—");
      set("mCity", [a.city || a.town || a.village || a.county, a.state].filter(Boolean).join(", "));
      set("mCountry", a.country);
      localStorage.setItem("gp_last_city", a.city || a.town || "");
      localStorage.setItem("gp_last_country", a.country || "");
    } catch (e) { }
  }

  /* ------------------------------------------------------------------
     DEVICE FORENSICS
     ------------------------------------------------------------------ */
  function renderDevice() {
    var d = GP.device.info();
    var serial = $("devSerial");
    if (serial) serial.textContent = d.serial;
    var rows = [
      ["Device type", d.deviceType],
      ["Operating system", d.os],
      ["Browser", d.browser],
      ["Platform", d.platform],
      ["CPU cores", String(d.cores)],
      ["Device memory", d.memory === "n/a" ? "n/a" : d.memory + " GB"],
      ["Screen", d.screen + " @ " + d.dpr + "x"],
      ["Language", d.lang],
      ["Time zone", d.tz],
      ["Connection", d.connection + (d.online ? " · online" : " · offline")],
      ["Serial code", d.serial],
      ["PIN", "•••• (held by owner)"],
      ["IP address", myIP],
      ["User agent", d.ua]
    ];
    var box = $("devInfo");
    if (box) box.innerHTML = rows.map(function (r) {
      return '<div class="kv"><span>' + U.esc(r[0]) + "</span><b>" + U.esc(r[1]) + "</b></div>";
    }).join("");
  }

  /* ------------------------------------------------------------------
     CAMERA
     ------------------------------------------------------------------ */
  S.startCamera = async function () {
    try {
      if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
      var devId = val("camDevice");
      var constraints = {
        video: devId ? { deviceId: { exact: devId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { facingMode: "user", width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: true
      };
      stream = await navigator.mediaDevices.getUserMedia(constraints);
      var v = $("cam");
      v.srcObject = stream;
      await v.play().catch(function () { });
      camReady = true;
      $("camNoSig").style.display = "none";
      var track = stream.getVideoTracks()[0];
      var st = track.getSettings();
      $("camRes").textContent = (st.width || 0) + "×" + (st.height || 0) + " · " + (st.frameRate ? Math.round(st.frameRate) + "fps" : "");
      startMicMeter();
      await listCameras();
      U.toast("Camera live", "ok");
    } catch (e) {
      $("camNoSig").style.display = "flex";
      $("camNoSig").textContent = "Camera unavailable: " + e.message;
      U.toast("Camera permission denied or unavailable", "err");
    }
  };

  async function listCameras() {
    try {
      var devs = await navigator.mediaDevices.enumerateDevices();
      var cams = devs.filter(function (d) { return d.kind === "videoinput"; });
      var sel = $("camDevice");
      if (!sel) return;
      sel.innerHTML = cams.map(function (c, i) {
        return '<option value="' + U.esc(c.deviceId) + '">' + U.esc(c.label || "Camera " + (i + 1)) + "</option>";
      }).join("");
    } catch (e) { }
  }

  function startMicMeter() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      var src = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      var data = new Uint8Array(analyser.frequencyBinCount);
      var bar = $("micBar");
      var loop = function () {
        analyser.getByteFrequencyData(data);
        var sum = 0;
        for (var i = 0; i < data.length; i++) sum += data[i];
        var pct = Math.min(100, (sum / data.length) * 1.6);
        if (bar) bar.style.width = pct + "%";
        micRAF = requestAnimationFrame(loop);
      };
      loop();
    } catch (e) { }
  }

  S.snapshot = function () {
    var v = $("cam");
    if (!camReady || !v.videoWidth) { U.toast("Start the camera first", "err"); return; }
    var cv = document.createElement("canvas");
    cv.width = v.videoWidth; cv.height = v.videoHeight;
    var cx = cv.getContext("2d");
    cx.drawImage(v, 0, 0);
    cx.fillStyle = "rgba(0,0,0,.6)";
    cx.fillRect(0, cv.height - 34, cv.width, 34);
    cx.fillStyle = "#f0cd5f";
    cx.font = "16px monospace";
    cx.fillText("GLOBAL PILGRIM · " + new Date().toLocaleString("en-GB") + " · " + GP.device.serial(), 12, cv.height - 12);
    var url = cv.toDataURL("image/jpeg", 0.9);
    addShot(url, "SNAP " + new Date().toLocaleTimeString("en-GB"));
    GP.audit("SECURITY_SNAPSHOT", "Camera snapshot captured at security terminal", GP.OWNER.name);
    U.toast("Snapshot saved", "ok");
  };

  function addShot(url, label, isVideo) {
    var g = $("camGallery");
    if (!g) return;
    var d = document.createElement("div");
    d.className = "shot";
    d.innerHTML = (isVideo ? '<video src="' + url + '" controls muted></video>' : '<img src="' + url + '" alt="capture">') +
      '<span class="s-t">' + U.esc(label) + "</span>";
    g.prepend(d);
    if (g.children.length > 12) g.lastChild.remove();
  }

  S.toggleRecord = function () {
    if (!stream) { U.toast("Start the camera first", "err"); return; }
    if (!window.MediaRecorder) { U.toast("Recording is not supported here", "err"); return; }
    var dot = $("recDot");
    if (!recording) {
      chunks = [];
      try {
        recorder = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" : "video/webm" });
      } catch (e) { U.toast("Recorder error: " + e.message, "err"); return; }
      recorder.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
      recorder.onstop = function () {
        var blob = new Blob(chunks, { type: "video/webm" });
        addShot(URL.createObjectURL(blob), "REC " + new Date().toLocaleTimeString("en-GB"), true);
        U.toast("Recording saved to gallery", "ok");
      };
      recorder.start(1000);
      recording = true;
      if (dot) dot.classList.add("on");
      $("btnRec").textContent = "⏹ Stop";
      GP.audit("SECURITY_RECORDING", "Camera recording started", GP.OWNER.name);
    } else {
      recorder.stop();
      recording = false;
      if (dot) dot.classList.remove("on");
      $("btnRec").textContent = "⏺ Record";
    }
  };

  S.setZoom = function (z) {
    var v = $("cam");
    var label = $("zoomVal");
    if (label) label.textContent = Number(z).toFixed(1) + "×";
    if (!stream) return;
    var track = stream.getVideoTracks()[0];
    var caps = track.getCapabilities ? track.getCapabilities() : {};
    if (caps.zoom) {
      var zr = caps.zoom;
      var target = zr.min + (zr.max - zr.min) * ((z - 1) / 4);
      track.applyConstraints({ advanced: [{ zoom: target }] }).catch(function () { });
    } else if (v) {
      v.style.transform = "scale(" + z + ")";
    }
  };

  S.toggleVoice = function () {
    var out = $("voiceOut");
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      if (out) out.textContent = "Voice recognition is not supported by this browser. Microphone level is still monitored.";
      U.toast("Speech recognition unavailable", "err");
      return;
    }
    if (recognition) {
      recognition.stop(); recognition = null;
      if (out) out.textContent = "Voice recognition stopped.";
      return;
    }
    recognition = new SR();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-NG";
    recognition.onresult = function (e) {
      var txt = "";
      for (var i = e.resultIndex; i < e.results.length; i++) txt += e.results[i][0].transcript;
      if (out) out.innerHTML = '<b style="color:var(--gold-2)">Heard:</b> ' + U.esc(txt.slice(-220));
    };
    recognition.onerror = function (e) {
      if (out) out.textContent = "Voice error: " + e.error;
    };
    try { recognition.start(); if (out) out.textContent = "Listening…"; }
    catch (e) { if (out) out.textContent = "Could not start voice capture: " + e.message; }
  };

  S.nearbyCamera = function () {
    /* Enumerates every video input the host exposes — including USB, IP
       and virtual cameras bridged onto this machine's network — then
       switches the live feed to the selected one. */
    listCameras().then(function () {
      var sel = $("camDevice");
      var n = sel ? sel.options.length : 0;
      U.toast(n > 1 ? n + " cameras detected on this network" : "Only one camera detected", n > 1 ? "ok" : "warn");
      if (n > 1 && sel) {
        sel.selectedIndex = (sel.selectedIndex + 1) % n;
        S.startCamera();
      }
    });
  };

  /* ------------------------------------------------------------------
     USERS
     ------------------------------------------------------------------ */
  function renderUsers() {
    var body = $("usersBody");
    if (!body) return;
    var q = val("userFilter").toLowerCase();
    var list = (GP.presence.all() || []).slice();
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="9" class="muted">No presence records yet. Every sign-in is captured here automatically.</td></tr>';
      return;
    }
    var rows = list.filter(function (p) {
      if (!q) return true;
      return [p.name, p.serial, p.ip, p.device, p.city, p.country, p.role].join(" ").toLowerCase().indexOf(q) !== -1;
    });
    body.innerHTML = rows.map(function (p) {
      var loc = [p.city, p.country].filter(Boolean).join(", ") || p.tz || "—";
      return "<tr>" +
        "<td><b>" + U.esc(p.name) + "</b></td>" +
        "<td>" + U.esc(p.role) + "</td>" +
        "<td>" + U.esc(p.device) + "</td>" +
        '<td class="mono" style="font-size:.68rem">' + U.esc(p.serial) + "</td>" +
        '<td class="mono" style="font-size:.68rem">' + U.esc(p.ip || "—") + "</td>" +
        "<td>" + U.esc(loc) + "</td>" +
        "<td>" + U.esc(p.connection || "—") + (p.online ? ' <span class="dot live"></span>' : "") + "</td>" +
        "<td>" + U.fmtDate(p.ts) + "</td>" +
        '<td><button class="btn btn-xs btn-ghost" data-loc="' + U.esc(p.id) + '">Locate</button></td>' +
        "</tr>";
    }).join("");

    Array.prototype.forEach.call(body.querySelectorAll("[data-loc]"), function (b) {
      b.addEventListener("click", function () { focusUser(b.getAttribute("data-loc")); });
    });
  }

  function focusUser(id) {
    var p = (GP.presence.all() || []).find(function (x) { return x.id === id; });
    if (!p) return;
    if (!map) return;
    var lat = p.lat || (myGeo && myGeo.lat) || 6.5244;
    var lng = p.lng || (myGeo && myGeo.lng) || 3.3792;
    map.setView([lat, lng], 15);
    L.marker([lat, lng]).addTo(map)
      .bindPopup("<b>" + U.esc(p.name) + "</b><br>" + U.esc(p.device) + "<br>" + U.esc(p.serial) + "<br>IP " + U.esc(p.ip || "—"))
      .openPopup();
    var set = function (i, v) { var e = $(i); if (e) e.textContent = v; };
    set("mCoords", lat.toFixed(5) + ", " + lng.toFixed(5));
    set("mCity", [p.city, p.country].filter(Boolean).join(", ") || p.tz || "—");
    set("mNet", (p.connection || "unknown") + " · serial " + p.serial);
    U.toast("Located " + p.name, "ok");
  }

  /* ------------------------------------------------------------------
     ALARMS
     ------------------------------------------------------------------ */
  function raiseAlarm(level, title, detail) {
    GP.state.alarms = GP.state.alarms || [];
    GP.state.alarms.unshift({
      id: U.uid("ALM"), ts: U.now(), level: level, title: title, detail: detail,
      ip: myIP, serial: GP.device.serial(), device: GP.device.summary()
    });
    if (GP.state.alarms.length > 200) GP.state.alarms.length = 200;
    GP.notify("CUS-0001", "Security alarm · " + level, title + " — " + detail, "bad");
    GP.audit("SECURITY_ALARM", level + " · " + title + " · " + detail, "SECURITY TERMINAL");
    GP.save(true);
    renderAlarms();
  }
  S.raiseAlarm = raiseAlarm;

  function renderAlarms() {
    var box = $("alarmList");
    var cnt = $("alarmCount");
    var list = GP.state.alarms || [];
    var open = list.filter(function (a) { return !a.ack; });
    if (cnt) { cnt.textContent = open.length; cnt.className = "badge " + (open.length ? "err" : "ok"); }

    var high = list.filter(function (a) { return a.level === "HIGH"; }).length;
    var badge = $("threatBadge");
    if (badge) {
      var lvl = high > 0 ? "HIGH" : list.length > 3 ? "ELEVATED" : "LOW";
      badge.textContent = "THREAT LEVEL: " + lvl;
      badge.className = "badge " + (lvl === "HIGH" ? "err" : lvl === "ELEVATED" ? "warn" : "ok");
    }

    if (!box) return;
    box.innerHTML = list.length ? list.slice(0, 30).map(function (a) {
      var cls = a.level === "HIGH" ? "" : a.level === "MEDIUM" ? " med" : " low";
      var ico = a.level === "HIGH" ? "🚨" : a.level === "MEDIUM" ? "⚠" : "ℹ";
      return '<div class="alarm' + cls + '">' +
        '<span class="a-ico">' + ico + "</span>" +
        '<div class="a-b"><span class="a-t">' + U.esc(a.title) + "</span>" + U.esc(a.detail) +
        '<span class="a-m">' + U.fmtDate(a.ts) + " · " + U.esc(a.ip || "—") + " · " + U.esc(a.serial || "") + "</span></div></div>";
    }).join("") : '<div class="alarm-empty">No threats detected. The terminal is watching.</div>';
  }

  /* ------------------------------------------------------------------
     AUDIT FEED
   ------------------------------------------------------------------ */
  function renderAudit() {
    var box = $("auditList");
    var cnt = $("auditCount");
    var list = GP.state.audit || [];
    if (cnt) cnt.textContent = list.length;
    if (!box) return;
    box.innerHTML = list.slice(0, 40).map(function (a) {
      return '<div class="feed-item">' +
        '<div class="fi-name">' + U.esc(a.action.replace(/_/g, " ")) + "</div>" +
        '<div class="fi-sub">' + U.esc(a.detail) + "</div>" +
        '<div class="fi-sub mono">' + U.fmtDate(a.ts) + " · " + U.esc(a.actor) + "</div></div>";
    }).join("") || '<div class="muted">No audit entries.</div>';
  }

  /* ------------------------------------------------------------------
     WIRING
     ------------------------------------------------------------------ */
  document.addEventListener("DOMContentLoaded", function () {
    S.init().then(function () {
      var b;
      if ((b = $("btnCam"))) b.addEventListener("click", S.startCamera);
      if ((b = $("btnSnap"))) b.addEventListener("click", S.snapshot);
      if ((b = $("btnRec"))) b.addEventListener("click", S.toggleRecord);
      if ((b = $("btnVoice"))) b.addEventListener("click", S.toggleVoice);
      if ((b = $("btnNearby"))) b.addEventListener("click", S.nearbyCamera);
      if ((b = $("zoom"))) b.addEventListener("input", function () { S.setZoom(b.value); });
      if ((b = $("btnPingAll"))) b.addEventListener("click", function () {
        renderUsers(); U.toast("Presence refreshed", "ok");
      });
      if ((b = $("userFilter"))) b.addEventListener("input", U.debounce(renderUsers, 200));
      if ((b = $("btnLock"))) b.addEventListener("click", function () {
        sessionStorage.removeItem("gp_security_gate");
        if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
        location.reload();
      });
      setInterval(function () {
        var st = $("camStamp");
        if (st) st.textContent = new Date().toLocaleString("en-GB");
      }, 1000);
    }).catch(function (e) {
      console.error(e);
      U.toast("Security terminal failed to start: " + e.message, "err");
    });
  });
})();
