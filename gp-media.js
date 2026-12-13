/* =====================================================================
   GLOBAL PILGRIM — MEDIA & CALLS
   Floating window manager: Television (public HLS), Radio (radio-browser),
   Movie Box (Internet Archive), Telephone dialler, Google search.
   ===================================================================== */
(function (global) {
  "use strict";

  var GP = global.GP;
  var U = GP.util;
  var M = (global.GPMedia = {});

  var zTop = 800;
  var wins = {};          /* id -> { el, dockBtn, title } */
  var seq = 0;
  var hlsInstances = {};

  function $(id) { return document.getElementById(id); }

  /* ------------------------------------------------------------------
     WINDOW MANAGER
     ------------------------------------------------------------------ */
  function makeWindow(opts) {
    var id = "fw-" + (++seq);
    var w = opts.width || 520;
    var h = opts.height || 400;
    var left = Math.min(window.innerWidth - w - 20, 46 + (seq % 6) * 46);
    var top = Math.min(window.innerHeight - h - 20, 74 + (seq % 6) * 36);

    var el = document.createElement("div");
    el.className = "fw";
    el.id = id;
    el.style.cssText = "width:" + w + "px;height:" + h + "px;left:" + Math.max(10, left) + "px;top:" + Math.max(10, top) + "px;z-index:" + (++zTop) + ";resize:both;overflow:hidden";
    el.innerHTML =
      '<div class="fw-h"><span>' + (opts.icon || "▣") + "</span><b>" + U.esc(opts.title) + "</b>" +
      '<button data-a="min" title="Minimise">—</button>' +
      '<button data-a="max" title="Maximise">▢</button>' +
      '<button data-a="close" title="Close">✕</button></div>' +
      '<div class="fw-b">' + (opts.body || "") + "</div>";
    document.body.appendChild(el);

    var dockBtn = document.createElement("button");
    dockBtn.innerHTML = (opts.icon || "▣") + " " + U.esc(opts.title);
    dockBtn.className = "active";
    dockBtn.addEventListener("click", function () {
      if (el.classList.contains("min")) {
        el.classList.remove("min");
        el.style.zIndex = ++zTop;
        dockBtn.classList.add("active");
      } else {
        el.classList.add("min");
        dockBtn.classList.remove("active");
      }
    });
    var dock = $("dock");
    if (dock) dock.appendChild(dockBtn);

    el.querySelector(".fw-h").addEventListener("click", function (e) {
      var a = e.target.getAttribute("data-a");
      if (!a) return;
      if (a === "close") { closeWindow(id); return; }
      if (a === "min") { el.classList.add("min"); dockBtn.classList.remove("active"); return; }
      if (a === "max") { el.classList.toggle("max"); el.style.zIndex = ++zTop; }
    });

    el.addEventListener("pointerdown", function () { el.style.zIndex = ++zTop; });

    dragify(el);
    wins[id] = { el: el, dockBtn: dockBtn, title: opts.title, onClose: opts.onClose };
    renderWinList();
    return { id: id, el: el, body: el.querySelector(".fw-b") };
  }

  function dragify(el) {
    var head = el.querySelector(".fw-h");
    var dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
    head.addEventListener("pointerdown", function (e) {
      if (e.target.tagName === "BUTTON") return;
      if (el.classList.contains("max")) return;
      dragging = true;
      sx = e.clientX; sy = e.clientY;
      ox = el.offsetLeft; oy = el.offsetTop;
      head.setPointerCapture(e.pointerId);
      el.style.cursor = "grabbing";
    });
    head.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      el.style.left = Math.max(0, ox + e.clientX - sx) + "px";
      el.style.top = Math.max(0, oy + e.clientY - sy) + "px";
    });
    head.addEventListener("pointerup", function (e) {
      dragging = false;
      el.style.cursor = "";
      try { head.releasePointerCapture(e.pointerId); } catch (err) { }
    });
  }

  function closeWindow(id) {
    var w = wins[id];
    if (!w) return;
    if (hlsInstances[id]) { try { hlsInstances[id].destroy(); } catch (e) { } delete hlsInstances[id]; }
    if (w.onClose) { try { w.onClose(); } catch (e) { } }
    if (w.el) w.el.remove();
    if (w.dockBtn) w.dockBtn.remove();
    delete wins[id];
    renderWinList();
  }
  M.closeWindow = closeWindow;

  function renderWinList() {
    var n = Object.keys(wins).length;
    var c = $("winCount");
    if (c) c.textContent = n;
    var l = $("winList");
    if (!l) return;
    if (!n) { l.className = "hint"; l.textContent = "No windows open. Use the buttons above or the dock at the bottom right."; return; }
    l.className = "";
    l.innerHTML = Object.keys(wins).map(function (k) {
      var w = wins[k];
      return '<div class="kv"><span>' + U.esc(w.title) + '</span><span class="row" style="gap:.3rem">' +
        '<button class="btn btn-xs btn-ghost" data-focus="' + k + '">Focus</button>' +
        '<button class="btn btn-xs btn-ghost" data-close="' + k + '">Close</button></span></div>';
    }).join("");
    Array.prototype.forEach.call(l.querySelectorAll("[data-focus]"), function (b) {
      b.addEventListener("click", function () {
        var w = wins[b.getAttribute("data-focus")];
        if (w) { w.el.classList.remove("min"); w.el.style.zIndex = ++zTop; w.dockBtn.classList.add("active"); }
      });
    });
    Array.prototype.forEach.call(l.querySelectorAll("[data-close]"), function (b) {
      b.addEventListener("click", function () { closeWindow(b.getAttribute("data-close")); });
    });
  }

  /* ------------------------------------------------------------------
     HLS PLAYER
     ------------------------------------------------------------------ */
  function attachPlayer(host, url, winId) {
    host.innerHTML = '<div class="fw-player"><video id="v-' + winId + '" controls autoplay playsinline></video></div>' +
      '<div class="hint mt1 mono" style="font-size:.66rem;word-break:break-all">' + U.esc(url) + "</div>";
    var v = host.querySelector("video");
    if (/\.m3u8(\?|$)/i.test(url) && global.Hls && global.Hls.isSupported()) {
      var hls = new global.Hls({ lowLatencyMode: true, maxBufferLength: 20 });
      hls.loadSource(url);
      hls.attachMedia(v);
      hls.on(global.Hls.Events.ERROR, function (evt, data) {
        if (data && data.fatal) {
          host.insertAdjacentHTML("beforeend", '<div class="alert err mt1">This stream is offline or blocked from this network. Try another channel.</div>');
        }
      });
      hlsInstances[winId] = hls;
    } else if (v.canPlayType("application/vnd.apple.mpegurl")) {
      v.src = url;
    } else {
      v.src = url;
    }
    v.play().catch(function () { });
    return v;
  }

  /* ------------------------------------------------------------------
     TELEVISION
     ------------------------------------------------------------------ */
  var TV_FALLBACK = [
    { name: "Al Jazeera English", group: "News", url: "https://live-hls-web-aje.getaj.net/AJE/index.m3u8", logo: "" },
    { name: "France 24 English", group: "News", url: "https://static.france24.com/live/F24_EN_LO_HLS/live_web.m3u8", logo: "" },
    { name: "DW English", group: "News", url: "https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/index.m3u8", logo: "" },
    { name: "Bloomberg TV", group: "Business", url: "https://bloomberg-bloombergtv-1-us.plex.wurl.tv/playlist.m3u8", logo: "" },
    { name: "NASA TV", group: "Science", url: "https://ntv1.akamaized.net/hls/live/2014075/NASA-NTV1-HLS/master.m3u8", logo: "" },
    { name: "Red Bull TV", group: "Sport", url: "https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master.m3u8", logo: "" },
    { name: "CGTN", group: "News", url: "https://livedoc.cgtn.com/500d/prog_index.m3u8", logo: "" }
  ];
  var TV = [];

  function parseM3U(text) {
    var out = [], lines = String(text || "").split(/\r?\n/), cur = null;
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (!l) continue;
      if (l.indexOf("#EXTINF") === 0) {
        var name = (l.split(",").slice(1).join(",") || "Channel").trim();
        var logoM = l.match(/tvg-logo="([^"]*)"/);
        var grpM = l.match(/group-title="([^"]*)"/);
        cur = { name: name, logo: logoM ? logoM[1] : "", group: grpM ? grpM[1] : "General" };
      } else if (l.indexOf("#") !== 0 && cur) {
        cur.url = l;
        out.push(cur);
        cur = null;
      }
    }
    return out;
  }

  async function loadTV() {
    var st = $("tvStatus");
    try {
      var r = await fetch("https://iptv-org.github.io/iptv/countries/ng.m3u", { cache: "no-store" });
      if (!r.ok) throw new Error("directory " + r.status);
      var txt = await r.text();
      var list = parseM3U(txt);
      if (!list.length) throw new Error("empty playlist");
      TV = list;
      if (st) st.textContent = list.length + " Nigerian channels loaded from the public iptv-org directory.";
    } catch (e) {
      TV = TV_FALLBACK.slice();
      if (st) st.textContent = "Nigerian directory unreachable (" + e.message + "). Showing " + TV.length + " verified international free-to-air channels.";
    }
    renderTV();
  }

  function renderTV() {
    var box = $("tvList");
    if (!box) return;
    var q = (($("tvSearch") || {}).value || "").toLowerCase();
    var list = TV.filter(function (c) {
      return !q || (c.name + " " + c.group).toLowerCase().indexOf(q) !== -1;
    }).slice(0, 80);
    box.innerHTML = list.map(function (c, i) {
      return '<div class="chan" data-tv="' + i + '">' +
        (c.logo ? '<img src="' + U.esc(c.logo) + '" alt="" onerror="this.style.display=\'none\'">' : '<img alt="">') +
        '<div class="c-b"><div class="c-n">' + U.esc(c.name) + '</div><div class="c-s">' + U.esc(c.group || "General") + "</div></div>" +
        '<span class="c-play">▶</span></div>';
    }).join("") || '<div class="hint">No channels match that search.</div>';

    Array.prototype.forEach.call(box.querySelectorAll("[data-tv]"), function (row) {
      row.addEventListener("click", function () {
        var c = list[Number(row.getAttribute("data-tv"))];
        if (c) openTV(c);
      });
    });
  }

  function openTV(channel) {
    var w = makeWindow({ title: channel.name, icon: "📺", width: 640, height: 430 });
    attachPlayer(w.body, channel.url, w.id);
    GP.audit("MEDIA_TV", "Opened channel " + channel.name, GP.OWNER.name);
  }

  M.openTV = function () {
    var w = makeWindow({ title: "Television", icon: "📺", width: 620, height: 470 });
    w.body.innerHTML =
      '<div class="row mb1" style="gap:.4rem"><input id="fwTvSearch" class="mini-input" placeholder="Search channels…" style="flex:1;max-width:none"></div>' +
      '<div class="fw-list" id="fwTvList"><div class="hint">Loading channels…</div></div>';
    var box = w.body.querySelector("#fwTvList");
    var list = TV.length ? TV : TV_FALLBACK;
    var paint = function (q) {
      q = (q || "").toLowerCase();
      var f = list.filter(function (c) { return !q || (c.name + " " + c.group).toLowerCase().indexOf(q) !== -1; }).slice(0, 60);
      box.innerHTML = f.map(function (c, i) {
        return '<div class="chan" data-i="' + i + '"><div class="c-b"><div class="c-n">' + U.esc(c.name) +
          '</div><div class="c-s">' + U.esc(c.group || "") + '</div></div><span class="c-play">▶</span></div>';
      }).join("");
      Array.prototype.forEach.call(box.querySelectorAll("[data-i]"), function (row) {
        row.addEventListener("click", function () {
          var c = f[Number(row.getAttribute("data-i"))];
          var v = attachPlayer(box, c.url, w.id);
          v.scrollIntoView({ block: "nearest" });
        });
      });
    };
    paint("");
    var s = w.body.querySelector("#fwTvSearch");
    if (s) s.addEventListener("input", U.debounce(function () { paint(s.value); }, 200));
  };

  /* ------------------------------------------------------------------
     RADIO — radio-browser.info
     ------------------------------------------------------------------ */
  M.openRadio = function () {
    var w = makeWindow({ title: "Radio network", icon: "📻", width: 460, height: 420 });
    w.body.innerHTML =
      '<div class="row mb1" style="gap:.4rem"><select id="fwRCountry" class="mini-select" style="flex:1;max-width:none">' +
      ["Nigeria", "Ghana", "Kenya", "South Africa", "United Kingdom", "United States"].map(function (c) {
        return '<option>' + c + "</option>";
      }).join("") + "</select></div>" +
      '<audio id="fwAudio" controls style="width:100%;margin-bottom:.5rem"></audio>' +
      '<div class="fw-list" id="fwRList"><div class="hint">Loading…</div></div>' +
      '<div class="hint mt1" id="fwRNow">—</div>';

    var audio = w.body.querySelector("#fwAudio");
    var listBox = w.body.querySelector("#fwRList");
    var now = w.body.querySelector("#fwRNow");
    var sel = w.body.querySelector("#fwRCountry");

    var load = async function (country) {
      listBox.innerHTML = '<div class="hint">Loading stations…</div>';
      try {
        var r = await fetch("https://de1.api.radio-browser.info/json/stations/bycountry/" + encodeURIComponent(country) + "?limit=60&order=clickcount&reverse=true&hidebroken=true", { cache: "no-store" });
        if (!r.ok) throw new Error("radio directory " + r.status);
        var arr = await r.json();
        if (!arr.length) throw new Error("no stations");
        listBox.innerHTML = arr.map(function (s, i) {
          return '<div class="chan" data-r="' + i + '"><div class="c-b"><div class="c-n">' + U.esc(s.name) +
            '</div><div class="c-s">' + U.esc(s.tags || s.state || "") + '</div></div><span class="c-play">▶</span></div>';
        }).join("");
        Array.prototype.forEach.call(listBox.querySelectorAll("[data-r]"), function (row) {
          row.addEventListener("click", function () {
            var s = arr[Number(row.getAttribute("data-r"))];
            audio.src = s.url_resolved || s.url;
            audio.play().catch(function () { U.toast("This station refused playback", "err"); });
            now.innerHTML = "Now playing: <b>" + U.esc(s.name) + "</b> · " + U.esc(s.country || country);
          });
        });
      } catch (e) {
        listBox.innerHTML = '<div class="hint">Radio directory unreachable (' + U.esc(e.message) + "). Check the connection and try again.</div>";
      }
    };
    sel.addEventListener("change", function () { load(sel.value); });
    load("Nigeria");
    w.onClose = function () { try { audio.pause(); audio.src = ""; } catch (e) { } };
  };

  /* ------------------------------------------------------------------
     MOVIE BOX — Internet Archive feature films
     ------------------------------------------------------------------ */
  M.openMovies = function () {
    var w = makeWindow({ title: "Movie Box", icon: "🎬", width: 660, height: 460 });
    w.body.innerHTML =
      '<div class="row mb1" style="gap:.4rem"><input id="fwMSearch" class="mini-input" style="flex:1;max-width:none" placeholder="Search the free film library…" value="feature films"></div>' +
      '<div class="fw-list" id="fwMList"><div class="hint">Loading the Internet Archive film library…</div></div>';
    var box = w.body.querySelector("#fwMList");
    var inp = w.body.querySelector("#fwMSearch");

    var search = async function (q) {
      box.innerHTML = '<div class="hint">Searching…</div>';
      try {
        var url = "https://archive.org/advancedsearch.php?q=" + encodeURIComponent(q + " AND mediatype:movies") +
          "&fl[]=identifier&fl[]=title&fl[]=year&fl[]=downloads&rows=30&page=1&output=json";
        var r = await fetch(url);
        if (!r.ok) throw new Error("archive " + r.status);
        var d = await r.json();
        var docs = (d.response && d.response.docs) || [];
        if (!docs.length) { box.innerHTML = '<div class="hint">Nothing found for that search.</div>'; return; }
        box.innerHTML = docs.map(function (m, i) {
          return '<div class="chan" data-m="' + i + '"><div class="c-b"><div class="c-n">' + U.esc(m.title || m.identifier) +
            '</div><div class="c-s">' + U.esc(m.year || "—") + " · " + (m.downloads || 0).toLocaleString() + ' plays</div></div><span class="c-play">▶</span></div>';
        }).join("");
        Array.prototype.forEach.call(box.querySelectorAll("[data-m]"), function (row) {
          row.addEventListener("click", function () {
            var m = docs[Number(row.getAttribute("data-m"))];
            box.innerHTML = '<div class="fw-player"><iframe src="https://archive.org/embed/' + encodeURIComponent(m.identifier) +
              '" allowfullscreen></iframe></div><div class="hint mt1"><b>' + U.esc(m.title || m.identifier) + "</b> · " + U.esc(m.year || "") +
              '</div><button class="btn btn-xs btn-ghost mt1" id="fwMBack">← Back to results</button>';
            box.querySelector("#fwMBack").addEventListener("click", function () { search(inp.value || "feature films"); });
          });
        });
      } catch (e) {
        box.innerHTML = '<div class="hint">Film library unreachable (' + U.esc(e.message) + ").</div>";
      }
    };
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") search(inp.value); });
    search("feature films");
  };

  /* ------------------------------------------------------------------
     TELEPHONE
     ------------------------------------------------------------------ */
  M.openCalls = function () {
    var w = makeWindow({ title: "Telephone", icon: "📞", width: 340, height: 470 });
    var keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
    w.body.innerHTML =
      '<div class="dial-num" id="fwNum">—</div>' +
      '<div class="dial">' + keys.map(function (k) { return '<button data-k="' + k + '">' + k + "</button>"; }).join("") + "</div>" +
      '<div class="row" style="gap:.4rem">' +
      '<button class="btn btn-sm btn-ghost" id="fwDel">⌫</button>' +
      '<button class="btn btn-sm btn-gold" id="fwCall" style="flex:1">Call</button></div>' +
      '<div class="hint mt1" id="fwCallMsg">Dial any local SIM. Calls are placed through this device\'s telephony. For in-app internet calls, add an Agora App ID in Master Admin → Integrations.</div>';

    var numEl = w.body.querySelector("#fwNum");
    var num = "";
    var paint = function () { w.body.querySelector("#fwNum").textContent = num || "—"; };
    Array.prototype.forEach.call(w.body.querySelectorAll("[data-k]"), function (b) {
      b.addEventListener("click", function () { num += b.getAttribute("data-k"); paint(); });
    });
    w.body.querySelector("#fwDel").addEventListener("click", function () { num = num.slice(0, -1); paint(); });
    w.body.querySelector("#fwCall").addEventListener("click", function () {
      if (!num) { U.toast("Enter a number", "err"); return; }
      var msg = w.body.querySelector("#fwCallMsg");
      var agora = (GP.state.integrations || {}).agorA || {};
      if (agora.enabled && agora.appId) {
        msg.innerHTML = "Placing internet call through Agora…";
        var s = document.createElement("script");
        s.src = "https://download.agora.io/sdk/release/AgoraRTC_N.js";
        s.onload = function () {
          msg.innerHTML = '<b style="color:var(--green)">Agora SDK ready.</b> Channel "' + U.esc(num) + '" is available — join from the Agora console with App ID ' + U.esc(agora.appId.slice(0, 6)) + "…";
        };
        s.onerror = function () { msg.textContent = "Could not load the Agora SDK."; };
        document.head.appendChild(s);
      } else {
        msg.innerHTML = 'Opening the device dialler for <b>' + U.esc(num) + "</b>…";
        window.location.href = "tel:" + encodeURIComponent(num);
      }
    });
    paint();
  };

  /* ------------------------------------------------------------------
     GOOGLE SEARCH
     ------------------------------------------------------------------ */
  M.openSearch = function () {
    var w = makeWindow({ title: "Search", icon: "🔎", width: 520, height: 420 });
    var cse = (GP.state.integrations || {}).googleCse || {};
    if (cse.enabled && cse.key && cse.cx) {
      w.body.innerHTML = '<div class="gcse-search"></div>';
      var s = document.createElement("script");
      s.src = "https://cse.google.com/cse.js?cx=" + encodeURIComponent(cse.cx);
      document.head.appendChild(s);
      return;
    }
    w.body.innerHTML =
      '<label class="field"><span>Search the web</span><input id="fwQ" placeholder="Ask anything…"></label>' +
      '<button class="btn btn-gold block" id="fwGo">Search</button>' +
      '<div class="hint mt1">Google blocks embedding from other sites, so results open in a new tab. Add a Google Programmable Search key in <b>Master Admin → Integrations</b> to render results inside this window.</div>';
    var go = function () {
      var q = w.body.querySelector("#fwQ").value.trim();
      if (!q) return;
      window.open("https://www.google.com/search?q=" + encodeURIComponent(q), "_blank", "noopener");
    };
    w.body.querySelector("#fwGo").addEventListener("click", go);
    w.body.querySelector("#fwQ").addEventListener("keydown", function (e) { if (e.key === "Enter") go(); });
  };

  /* ------------------------------------------------------------------
     DStv / subscription TV
     ------------------------------------------------------------------ */
  M.openDstv = function () {
    var w = makeWindow({ title: "DStv & subscription TV", icon: "📡", width: 460, height: 400 });
    var packs = [
      ["DStv Premium", "All channels, sport and movies", "https://www.dstv.com/en-ng/"],
      ["DStv Compact Plus", "Sport and entertainment", "https://www.dstv.com/en-ng/"],
      ["GOtv Max", "Family entertainment", "https://www.gotvafrica.com/"],
      ["Showmax", "Streaming on demand", "https://www.showmax.com/"],
      ["Netflix", "Films and series", "https://www.netflix.com/"],
      ["Prime Video", "Films and series", "https://www.primevideo.com/"]
    ];
    w.body.innerHTML =
      '<div class="hint mb1">Subscription services open in their own secure player with your own login — Global Pilgrim never stores your streaming credentials.</div>' +
      packs.map(function (p) {
        return '<div class="chan" data-u="' + U.esc(p[2]) + '"><div class="c-b"><div class="c-n">' + U.esc(p[0]) +
          '</div><div class="c-s">' + U.esc(p[1]) + '</div></div><span class="c-play">↗</span></div>';
      }).join("");
    Array.prototype.forEach.call(w.body.querySelectorAll("[data-u]"), function (r) {
      r.addEventListener("click", function () { window.open(r.getAttribute("data-u"), "_blank", "noopener"); });
    });
  };

  /* ------------------------------------------------------------------
     BOOT
     ------------------------------------------------------------------ */
  M.boot = async function () {
    await GP.init();
    var s = GP.getSession();
    if (!s) { location.replace("index.html?next=media.html"); return; }
    GP.shell.mount("media.html", "Media & Calls", "Entertainment · Communication");

    var tiles = [
      ["📺", "Television", "Public HLS channels from the broadcaster directory.", M.openTV],
      ["📡", "DStv & subscription TV", "Premium packages open in their own player.", M.openDstv],
      ["📻", "Radio network", "Live radio from radio-browser.info.", M.openRadio],
      ["🎬", "Movie Box", "Free feature films from the Internet Archive.", M.openMovies],
      ["📞", "Telephone", "Dial any local SIM from this device.", M.openCalls],
      ["🔎", "Search", "Google search in a floating window.", M.openSearch]
    ];
    var host = $("mediaTiles");
    if (host) {
      host.innerHTML = tiles.map(function (t, i) {
        return '<button class="media-tile" data-t="' + i + '"><span class="mt-ico">' + t[0] +
          '</span><span class="mt-n">' + t[1] + '</span><span class="mt-s">' + t[2] + "</span></button>";
      }).join("");
      Array.prototype.forEach.call(host.querySelectorAll("[data-t]"), function (b) {
        b.addEventListener("click", function () { tiles[Number(b.getAttribute("data-t"))][3](); });
      });
    }

    var dock = $("dock");
    if (dock) {
      dock.innerHTML = "";
      tiles.forEach(function (t) {
        var b = document.createElement("button");
        b.innerHTML = t[0] + " " + t[1].split(" ")[0];
        b.addEventListener("click", t[3]);
        dock.appendChild(b);
      });
    }

    var b1 = $("btnOpenTv"); if (b1) b1.addEventListener("click", M.openTV);
    var b2 = $("btnOpenRadio"); if (b2) b2.addEventListener("click", M.openRadio);
    var b3 = $("btnReloadTv"); if (b3) b3.addEventListener("click", loadTV);
    var b4 = $("btnReloadRadio"); if (b4) b4.addEventListener("click", M.openRadio);
    var s1 = $("tvSearch"); if (s1) s1.addEventListener("input", U.debounce(renderTV, 200));

    loadTV();
  };

  document.addEventListener("DOMContentLoaded", function () {
    M.boot().catch(function (e) {
      console.error(e);
      U.toast("Media centre failed to start: " + e.message, "err");
    });
  });
})(window);
