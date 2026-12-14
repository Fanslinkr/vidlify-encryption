// vidlify frontend
var tr = window.vidlifyTr || function (text, args) {
  var tab = window.VIDLIFY_I18N || {};
  if (text === null || text === undefined) return text;
  var s = String(text), k = s.replace(/\s+/g, " ").trim();
  if (args) {
    return (tab[k] !== undefined ? tab[k] : k).replace(/\{(\d+)\}/g, function (_, i) { return args[+i] !== undefined ? String(args[+i]) : ""; });
  }
  if (!k) return s;
  if (tab[k] !== undefined) return s.replace(k, tab[k]);
  var tokens = [];
  var pat = k.replace(/“[^”]*”|"[^"]*"|\d+(?:[.,:]\d+)*/g, function (m) { tokens.push(m); return "{" + (tokens.length - 1) + "}"; });
  if (tokens.length && tab[pat] !== undefined) {
    return tab[pat].replace(/\{(\d+)\}/g, function (_, i) { return tokens[+i] !== undefined ? tokens[+i] : ""; });
  }
  return s;
};
window.vidlifyTr = tr;

(function () {
  var csrf = (document.querySelector('meta[name="csrf-token"]') || {}).content || "";

  var langPick = document.querySelector(".lang-pick");
  if (langPick) {
    document.addEventListener("click", function (e) { if (langPick.open && !langPick.contains(e.target)) langPick.open = false; });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && langPick.open) { langPick.open = false; langPick.querySelector("summary").focus(); } });
  }

  var navToggle = document.querySelector(".nav-toggle");
  if (navToggle) {
    var topbar = navToggle.closest(".topbar");
    var setNav = function (open) {
      topbar.classList.toggle("nav-open", open);
      document.documentElement.classList.toggle("nav-lock", open);
      navToggle.setAttribute("aria-expanded", open ? "true" : "false");
      navToggle.setAttribute("aria-label", open ? tr("Close menu") : tr("Menu"));
    };
    navToggle.addEventListener("click", function () { setNav(!topbar.classList.contains("nav-open")); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && topbar.classList.contains("nav-open")) { setNav(false); navToggle.focus(); } });
    document.addEventListener("click", function (e) { if (topbar.classList.contains("nav-open") && !topbar.contains(e.target)) setNav(false); });
    window.addEventListener("resize", function () { if (window.innerWidth > 720) setNav(false); });
  }

  function toast(text) {
    text = tr(text);
    var el = document.createElement("div");
    el.className = "toast";
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 1900);
  }

  var CHECK_SVG = '<svg class="i" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

  function confirmCopy(btn) {
    if (!btn) { toast("Copied"); return; }
    if (btn.classList.contains("copied")) return;
    btn.classList.add("copied");
    if (btn.classList.contains("btn")) {
      var before = btn.innerHTML;
      btn.innerHTML = CHECK_SVG + tr("Copied");
      setTimeout(function () { btn.innerHTML = before; btn.classList.remove("copied"); }, 1400);
    } else {
      setTimeout(function () { btn.classList.remove("copied"); }, 1400);
      toast("Link copied");
    }
  }

  function copy(text, btn) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { confirmCopy(btn); });
      return;
    }
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); confirmCopy(btn); } catch (e) { /* ignore */ }
    ta.remove();
  }

  var chat = document.querySelector("[data-chat]");
  if (chat) {
    var fmtTime = function (ts) {
      try {
        return new Date(ts * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      } catch (e) { return ""; }
    };
    Array.prototype.forEach.call(chat.querySelectorAll("time[data-ts]"), function (t) {
      t.textContent = fmtTime(+t.getAttribute("data-ts"));
    });
    var chatAdmin = chat.getAttribute("data-admin") === "1";
    var lastMsgId = function () {
      var items = chat.querySelectorAll("[data-id]");
      return items.length ? +items[items.length - 1].getAttribute("data-id") : 0;
    };
    var addMsg = function (m) {
      if (chat.querySelector('[data-id="' + m.id + '"]')) return;
      var mine = (m.author === "admin") === chatAdmin;
      var li = document.createElement("li");
      li.className = "msg " + (mine ? "msg-out" : "msg-in") + " msg-fresh";
      li.setAttribute("data-id", m.id);
      var bubble = document.createElement("div");
      bubble.className = "msg-bubble";
      bubble.textContent = m.body;
      var meta = document.createElement("div");
      meta.className = "msg-meta";
      meta.textContent = tr(mine ? chat.getAttribute("data-me") : chat.getAttribute("data-them")) + " · " + fmtTime(m.ts);
      li.appendChild(bubble);
      li.appendChild(meta);
      chat.appendChild(li);
    };
    var statusEl = document.querySelector("[data-chat-status]");
    var pollChat = function () {
      if (document.hidden) return;
      fetch(chat.getAttribute("data-poll") + "?after=" + lastMsgId(), { credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (!d) return;
          var nearEnd = window.innerHeight + window.scrollY > document.body.scrollHeight - 240;
          d.messages.forEach(addMsg);
          if (d.messages.length && nearEnd) chat.lastElementChild.scrollIntoView({ block: "nearest", behavior: "smooth" });
          if (statusEl && d.status) {
            statusEl.textContent = tr(d.status_label);
            statusEl.className = "chat-status conv-status conv-" + d.status;
          }
        })
        .catch(function () { /* try again on the next round */ });
    };
    setInterval(pollChat, 8000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) pollChat(); });
    var replyBox = document.getElementById("reply-body");
    if (replyBox) {
      replyBox.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && replyBox.value.trim()) {
          e.preventDefault();
          replyBox.form.requestSubmit ? replyBox.form.requestSubmit() : replyBox.form.submit();
        }
      });
    }
    if (!location.hash && chat.lastElementChild && chat.lastElementChild.getBoundingClientRect().bottom > window.innerHeight) {
      chat.lastElementChild.scrollIntoView({ block: "end" });
    }
  }

  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-copy], [data-copy-text]");
    if (!btn) return;
    if (btn.hasAttribute("data-copy-text")) {
      copy(btn.getAttribute("data-copy-text"), btn);
    } else {
      var input = btn.parentElement.querySelector("input, textarea");
      if (input) copy(input.value, btn);
    }
  });

  ["contextmenu", "dragstart"].forEach(function (type) {
    document.addEventListener(type, function (e) {
      if (e.target.closest && e.target.closest("[data-no-save]")) e.preventDefault();
    });
  });

  document.querySelectorAll("[data-prot]").forEach(function (box) {
    var sum = document.getElementById("prot-sum");
    function update() {
      var acc = box.querySelector('[name="access"]:checked');
      var mode = acc ? acc.value : "open";
      box.querySelectorAll(".prot-extra").forEach(function (x) { x.hidden = x.getAttribute("data-for") !== mode; });
      if (sum) {
        var dl = box.querySelector('input[type="checkbox"][name="allow_download"]');
        var pv = box.querySelector('input[type="checkbox"][name="show_preview"]');
        var parts = [{ open: tr("Anyone with the link"), password: tr("Password"), codes: tr("One time codes") }[mode]];
        parts.push(dl && dl.checked ? tr("downloads on") : tr("view only"));
        if (pv && !pv.checked || mode !== "open") parts.push(tr("no link preview"));
        sum.textContent = parts.join(", ");
      }
    }
    box.addEventListener("change", update);
    update();
  });

  document.addEventListener("submit", function (e) {
    var box = e.target.querySelector && e.target.querySelector("[data-prot]");
    if (!box) return;
    var acc = box.querySelector('[name="access"]:checked');
    var pw = box.querySelector('[name="password"]');
    var err = box.querySelector(".prot-access .prot-error");
    var exp = box.querySelector("[data-expiry]");
    if (exp && exp.value === "date") {
      var day = box.querySelector("[data-expiry-date]");
      var eErr = box.querySelector(".prot-expiry .prot-error");
      var today = new Date().toISOString().slice(0, 10);
      var eMsg = !day.value ? tr("Please pick the day the link should stop working.") : (day.value < today ? tr("Please pick a day in the future.") : "");
      if (eMsg) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (eErr) { eErr.textContent = eMsg; eErr.hidden = false; }
        day.setAttribute("aria-invalid", "true");
        day.focus();
        return;
      }
    }
    if (!acc || acc.value !== "password" || !pw) return;
    var msg = "";
    if (!pw.value && !box.hasAttribute("data-has-pass")) msg = tr("Please enter a password.");
    else if (pw.value && pw.value.length < 4) msg = tr("The password needs at least 4 characters.");
    if (!msg) { if (err) err.hidden = true; pw.removeAttribute("aria-invalid"); return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (err) { err.textContent = msg; err.hidden = false; pw.setAttribute("aria-describedby", err.id); }
    pw.setAttribute("aria-invalid", "true");
    pw.focus();
  }, true);
  document.addEventListener("submit", function (e) {
    var f = e.target;
    if (!f.matches || !f.matches("[data-star]") || !window.fetch) return;
    e.preventDefault();
    var b = f.querySelector(".star-btn");
    fetch(f.action, { method: "POST", body: new FormData(f), headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" }, credentials: "same-origin" })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res.ok) return;
        b.classList.toggle("is-on", res.starred);
        b.setAttribute("aria-pressed", res.starred ? "true" : "false");
        b.title = res.starred ? tr("Remove star") : tr("Star");
        if (!res.starred && /[?&]show=starred/.test(location.search)) {
          var row = f.closest(".vrow");
          if (row) row.remove();
        }
      })
      .catch(function () { f.submit(); });
  });

  document.addEventListener("change", function (e) {
    if (!e.target.matches || !e.target.matches("[data-expiry]")) return;
    var box = e.target.closest(".prot-expiry");
    var d = box.querySelector("[data-expiry-date]");
    d.hidden = e.target.value !== "date";
    if (!d.hidden && !d.value) {
      var t = new Date(Date.now() + 7 * 86400000);
      d.value = t.toISOString().slice(0, 10);
    }
    var err = box.querySelector(".prot-error");
    if (err) err.hidden = true;
  });
  document.addEventListener("input", function (e) {
    if (e.target.name !== "password" || !e.target.closest("[data-prot]")) return;
    var err = e.target.closest("[data-prot]").querySelector(".prot-error");
    if (err && !err.hidden) { err.hidden = true; e.target.removeAttribute("aria-invalid"); }
  });

  document.addEventListener("change", function (e) {
    var sel = e.target;
    if (sel.matches && sel.matches("select[data-autosubmit]") && sel.form) {
      var f = sel.form;
      if (f.requestSubmit) f.requestSubmit(); else f.submit();
    }
  });

  document.addEventListener("submit", function (e) {
    var form = e.target;
    if (form.dataset.confirm && !window.confirm(form.dataset.confirm)) {
      e.preventDefault();
      return;
    }
    if (form.dataset.prompt) {
      var answer = window.prompt(tr(form.dataset.prompt), "");
      if (answer === null) { e.preventDefault(); return; }
      var field = form.querySelector('[name="' + form.dataset.promptField + '"]');
      if (field) field.value = answer;
    }
  });

  var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var revealables = document.querySelectorAll("[data-reveal]");
  if (revealables.length) {
    if (calm || !("IntersectionObserver" in window)) {
      revealables.forEach(function (el) { el.classList.add("in"); });
    } else {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) { entry.target.classList.add("in"); io.unobserve(entry.target); }
        });
      }, { rootMargin: "0px 0px -10% 0px" });
      revealables.forEach(function (el) { io.observe(el); });
    }
  }

  var packet = document.querySelector(".privacy .packet");
  var seenIp = document.querySelector("[data-seen-ip]");
  var packetIp = document.querySelector("[data-packet-ip]");
  if (packet && seenIp && packetIp && !calm) {
    var ips = ["185.65.134.82", "193.32.249.70", "146.70.117.34", "45.83.220.198", "185.213.154.7"];
    var hop = 0;
    var scramble = function (el, to) {
      var step = 0;
      var timer = setInterval(function () {
        step++;
        if (step >= 12) { clearInterval(timer); el.textContent = to; return; }
        el.textContent = to.replace(/\d/g, function (d, i) {
          return i < step * to.length / 12 ? d : String(Math.floor(Math.random() * 10));
        });
      }, 40);
    };
    var nextHop = function () {
      var ip = ips[hop++ % ips.length];
      var dur = (parseFloat(getComputedStyle(packet).animationDuration) || 3.6) * 1000;
      packetIp.textContent = ip;
      setTimeout(function () { scramble(seenIp, ip); }, dur * .78);
    };
    packet.addEventListener("animationstart", nextHop);
    packet.addEventListener("animationiteration", nextHop);
  }

  var secTabs = document.querySelectorAll(".sec-tab");
  if (secTabs.length > 1) {
    var showSec = function (tab) {
      Array.prototype.forEach.call(secTabs, function (t) {
        var on = t === tab;
        t.setAttribute("aria-selected", on ? "true" : "false");
        t.tabIndex = on ? 0 : -1;
        document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
      });
    };
    Array.prototype.forEach.call(secTabs, function (tab, i) {
      tab.addEventListener("click", function () { showSec(tab); });
      tab.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        var next = secTabs[(i + (e.key === "ArrowRight" ? 1 : secTabs.length - 1)) % secTabs.length];
        next.focus();
        showSec(next);
      });
    });
    showSec(document.querySelector('.sec-tab[aria-selected="true"]') || secTabs[0]);
  }
  var lockName = document.querySelector("[data-lock-name]");
  if (lockName && !calm) {
    var plainName = lockName.textContent;
    var junk = function (len) {
      var chars = "abcdef0123456789", out = "";
      for (var k = 0; k < len; k++) out += chars.charAt(Math.floor(Math.random() * chars.length));
      return out;
    };
    var morph = function (to, done) {
      var step = 0, len = plainName.length;
      var timer = setInterval(function () {
        step++;
        if (step > len) { clearInterval(timer); lockName.textContent = to; if (done) done(); return; }
        lockName.textContent = to.slice(0, step) + junk(len - step);
      }, 45);
    };
    var locked = false;
    setInterval(function () {
      locked = !locked;
      var art = lockName.closest(".art-file");
      if (locked) morph(junk(plainName.length), function () { art.classList.add("locked"); });
      else { art.classList.remove("locked"); morph(plainName); }
    }, 2600);
    var rows = document.querySelectorAll("[data-lock-row]");
    var hexRow = function () {
      var out = [];
      for (var g = 0; g < 5; g++) out.push(junk(4));
      return out.join(" ");
    };
    var turn = 0;
    setInterval(function () {
      var row = rows[turn++ % rows.length];
      if (!row) return;
      row.textContent = hexRow();
      row.classList.add("fresh");
      setTimeout(function () { row.classList.remove("fresh"); }, 500);
    }, 900);
  }

  if (!calm) {
    document.querySelectorAll(".stat > span").forEach(function (el) {
      var raw = el.textContent.trim();
      var m = raw.match(/^([\d,]+(?:\.\d+)?)(\s*[A-Za-z]*)$/);
      if (!m) return;
      var target = parseFloat(m[1].replace(/,/g, ""));
      if (!target) return;
      var decimals = (m[1].split(".")[1] || "").length;
      var suffix = m[2] || "";
      var start = null;
      var step = function (t) {
        if (start === null) start = t;
        var k = Math.min(1, (t - start) / 800);
        var v = target * (1 - Math.pow(1 - k, 3));
        el.textContent = v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
        if (k < 1) requestAnimationFrame(step);
      };
      el.textContent = (0).toFixed(decimals) + suffix;
      requestAnimationFrame(step);
    });
  }

  var form = document.getElementById("upload-form");
  if (form) {
    var input = document.getElementById("file-input");
    var zone = document.getElementById("dropzone");
    var dzText = document.getElementById("dz-text");
    var btn = document.getElementById("upload-btn");
    var actions = document.getElementById("upload-actions");
    var list = document.getElementById("upload-list");
    var doneLink = document.getElementById("upload-done");
    var totalBox = document.getElementById("upload-total");
    var totalBar = document.getElementById("total-bar");
    var totalLabel = document.getElementById("total-label");
    var totalInfo = document.getElementById("total-info");
    var maxBytes = parseInt(form.dataset.maxMb, 10) * 1024 * 1024;
    var spaceSel = form.elements && form.elements.namedItem ? form.elements.namedItem("space") : null;
    var startSpace = spaceSel ? spaceSel.value : "me";
    var startFolder = form.dataset.folder;
    function applySpace(initial) {
      if (!spaceSel) return;
      var o = spaceSel.options[spaceSel.selectedIndex];
      maxBytes = parseInt(o.dataset.maxMb, 10) * 1024 * 1024;
      form.dataset.maxLabel = o.dataset.maxLabel;
      var sub = form.querySelector(".dz-limit");
      if (sub) sub.textContent = o.dataset.maxLabel;
      var same = spaceSel.value === startSpace;
      form.dataset.folder = same ? startFolder : "";
      var fIn = form.querySelector('input[name="folder"]');
      if (fIn) fIn.disabled = !same;
      var tgt = document.querySelector(".up-target");
      if (tgt) tgt.hidden = !same;
      var quota = document.querySelector(".up-head .quota");
      if (quota) quota.hidden = spaceSel.value !== "me";
      if (initial && spaceSel.value === "me") return;
      if (spaceSel.value === "me" && !initial) {
        var ex0 = form.querySelector('[name="expires"]');
        if (ex0) { ex0.value = "never"; ex0.dispatchEvent(new Event("change", { bubbles: true })); }
        var dl0 = form.querySelector('input[type="checkbox"][name="allow_download"]');
        if (dl0 && !dl0.checked) { dl0.checked = true; dl0.dispatchEvent(new Event("change", { bubbles: true })); }
        return;
      }
      if (o.dataset.expiry) {
        var ex = form.querySelector('[name="expires"]');
        if (ex) { ex.value = o.dataset.expiry; ex.dispatchEvent(new Event("change", { bubbles: true })); }
      }
      var dl = form.querySelector('input[type="checkbox"][name="allow_download"]');
      if (dl && o.dataset.noDownload !== undefined) { dl.checked = o.dataset.noDownload !== "1"; dl.dispatchEvent(new Event("change", { bubbles: true })); }
    }
    if (spaceSel) { spaceSel.addEventListener("change", function () { applySpace(false); }); applySpace(true); }
    var videoExt = (form.dataset.videoExt || "").split(",");
    var encBox = form.querySelector('[name="encrypt"]');
    var encNote = document.getElementById("e2e-note");
    var chunkBytes = parseInt(form.dataset.chunk, 10);
    var e2eMax = parseInt(form.dataset.e2eMaxMb, 10) * 1048576;
    if (encBox) {
      if (!(window.crypto && window.crypto.subtle)) {
        encBox.disabled = true;
        encBox.parentNode.title = tr("Extra security needs a secure connection (https)");
      }
      encBox.addEventListener("change", function () { encNote.classList.toggle("hidden", !encBox.checked); });
    }
    var items = [];
    var running = false;
    var dzIdle = dzText.textContent;

    var PATHS = {
      film: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18"/><path d="M3 7.5h4"/><path d="M3 12h18"/><path d="M3 16.5h4"/><path d="M17 3v18"/><path d="M17 7.5h4"/><path d="M17 16.5h4"/>',
      image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
      audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
      archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
      text: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
      pdf: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 15h6"/>',
      file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
      x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
      check: '<path d="M20 6 9 17l-5-5"/>',
      copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
      code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>'
    };
    function protVal(name) {
      var el = form.querySelector('input[type="checkbox"][name="' + name + '"]');
      return !el || el.disabled ? true : el.checked;
    }
    function protAccess() {
      var el = form.querySelector('[name="access"]:checked');
      return el ? el.value : "open";
    }
    function svg(name, size, cls) {
      size = size || 16;
      return '<svg class="i ' + (cls || "") + '" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + PATHS[name] + '</svg>';
    }
    var KIND_ICON = { video: "film", image: "image", audio: "audio", archive: "archive", text: "text", pdf: "pdf", other: "file" };
    var CHECK = svg("check", 18, "up-check");

    function fmtSize(bytes) {
      if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(2) + " GB";
      if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + " MB";
      return Math.max(1, Math.round(bytes / 1024)) + " KB";
    }
    function fmtTime(sec) {
      if (!isFinite(sec) || sec < 0) return "";
      if (sec < 60) return Math.ceil(sec) + " s";
      if (sec < 3600) return Math.ceil(sec / 60) + " min";
      return Math.floor(sec / 3600) + " h " + Math.round((sec % 3600) / 60) + " min";
    }
    function esc(text) {
      var d = document.createElement("div");
      d.textContent = text;
      return d.innerHTML.replace(/"/g, "&quot;");
    }
    function kindOf(file, ext) {
      var t = file.type || "";
      if (videoExt.indexOf(ext) !== -1 || t.indexOf("video/") === 0) return "video";
      if (t.indexOf("image/") === 0) return "image";
      if (t.indexOf("audio/") === 0) return "audio";
      if (t === "application/pdf") return "pdf";
      if (t.indexOf("text/") === 0) return "text";
      if (/\.(zip|rar|7z|tar|gz|tgz|bz2|xz)$/.test(ext)) return "archive";
      return "other";
    }

    function refresh() {
      var open = items.filter(function (i) { return i.state === "queued"; });
      actions.classList.toggle("hidden", !items.length);
      if (!running) {
        btn.disabled = !open.length;
        btn.textContent = open.length
          ? (open.length === 1 ? tr("Upload 1 file") : tr("Upload " + open.length + " files"))
          : tr("Choose more files");
        if (!open.length) btn.disabled = false;
      }
      dzText.textContent = dzIdle;
    }

    function addFiles(fileList) {
      Array.prototype.forEach.call(fileList, function (file) {
        var ext = (file.name.match(/\.[^.]+$/) || [""])[0].toLowerCase();
        var row = document.createElement("div");
        row.className = "up-item";
        row.dataset.state = "queued";
        row.innerHTML =
          '<span class="up-icon" title="' + esc((ext.slice(1) || "file").toUpperCase()) + '">' + svg(KIND_ICON[kindOf(file, ext)] || "file", 18) + '</span>' +
          '<div class="up-body"><div class="up-top"><strong class="up-name">' + esc(file.name) + '</strong>' +
          '<span class="up-size">' + fmtSize(file.size) + '</span></div>' +
          '<div class="up-bar"><span></span></div><div class="up-status">' + esc(tr("Ready to upload")) + '</div></div>' +
          '<div class="up-side"><button class="up-remove" type="button" aria-label="' + esc(tr("Remove")) + '">' + svg("x") + '</button></div>';
        var item = { file: file, row: row, state: "queued", loaded: 0, xhr: null, uploadId: null };
        if (file.size > maxBytes) {
          setError(item, tr("Too large. Up to " + form.dataset.maxLabel + " per file."));
          var up = (!spaceSel || spaceSel.value === "me") ? biggerPlan(file.size) : null;
          if (up) addUpgrade(item, up.text, form.dataset.plansUrl);
        }
        else if (file.size === 0) setError(item, tr("The file is empty."));
        row.querySelector(".up-remove").addEventListener("click", function () { removeItem(item); });
        list.appendChild(row);
        items.push(item);
      });
      if (doneLink) doneLink.classList.add("hidden");
      refresh();
    }

    function removeItem(item) {
      if (item.state === "uploading") {
        item.cancelled = true;
        if (item.xhr) item.xhr.abort();
        if (item.uploadId) post("/api/upload/" + item.uploadId + "/cancel", {}).catch(function () {});
      }
      item.state = "removed";
      item.row.classList.add("leaving");
      setTimeout(function () { item.row.remove(); }, 250);
      items = items.filter(function (i) { return i !== item; });
      refresh();
    }

    function setStatus(item, html) { item.row.querySelector(".up-status").innerHTML = html; }
    function setBar(item, frac) { item.row.querySelector(".up-bar span").style.width = Math.min(100, frac * 100) + "%"; }
    function setError(item, text) {
      item.state = "error";
      item.row.dataset.state = "error";
      setBar(item, 1);
      setStatus(item, esc(tr(text)));
    }
    function biggerPlan(size) {
      var list = [];
      try { list = JSON.parse(form.dataset.upgrades || "[]"); } catch (e) { list = []; }
      for (var i = 0; i < list.length; i++) if (size <= list[i].file_mb * 1048576) return list[i];
      return null;
    }
    function addUpgrade(item, text, url) {
      if (!url) return;
      var st = item.row.querySelector(".up-status");
      st.innerHTML += (text ? " " + esc(text) : "") + ' <a class="up-upgrade" href="' + esc(url) + '">' + esc(tr("See plans")) + '</a>';
    }

    function post(url, body) {
      return fetch(url, {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf, "X-Requested-With": "XMLHttpRequest" },
        body: JSON.stringify(body)
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) {
          if (!r.ok || !data.ok) { var e = new Error(data.error || "Error " + r.status); e.data = data; e.status = r.status; throw e; }
          return data;
        });
      });
    }

    function sendChunk(item, offset, blob, onProgress) {
      return new Promise(function (resolve, reject) {
        var xhr = new XMLHttpRequest();
        item.xhr = xhr;
        xhr.open("POST", "/api/upload/" + item.uploadId + "/chunk?offset=" + offset);
        xhr.setRequestHeader("X-CSRF-Token", csrf);
        xhr.setRequestHeader("X-Requested-With", "XMLHttpRequest");
        xhr.setRequestHeader("Content-Type", "application/octet-stream");
        xhr.upload.onprogress = function (ev) { onProgress(ev.loaded); };
        xhr.onload = function () {
          var data = {};
          try { data = JSON.parse(xhr.responseText); } catch (e) { /* ignore */ }
          if (xhr.status === 200 && data.ok) return resolve(data.received);
          if (xhr.status === 409 && typeof data.received === "number") return resolve(data.received);
          var err = new Error(data.error || "Error " + xhr.status);
          err.fatal = xhr.status >= 400 && xhr.status < 500;
          reject(err);
        };
        xhr.onerror = function () { reject(new Error("Connection lost")); };
        xhr.onabort = function () { var e = new Error("Cancelled"); e.fatal = true; reject(e); };
        xhr.send(blob);
      });
    }

    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

    var speed = { samples: [], value: 0 };
    function trackSpeed(totalLoaded) {
      var t = Date.now();
      speed.samples.push([t, totalLoaded]);
      while (speed.samples.length > 2 && t - speed.samples[0][0] > 5000) speed.samples.shift();
      var first = speed.samples[0];
      speed.value = t > first[0] ? (totalLoaded - first[1]) / ((t - first[0]) / 1000) : 0;
    }

    function updateTotal() {
      var batch = items.filter(function (i) { return i.inBatch; });
      var total = batch.reduce(function (s, i) { return s + i.file.size; }, 0);
      var loaded = batch.reduce(function (s, i) { return s + (i.state === "done" || i.state === "error" ? i.file.size : i.loaded); }, 0);
      var done = batch.filter(function (i) { return i.state === "done" || i.state === "error"; }).length;
      var pct = total ? Math.floor(loaded / total * 100) : 0;
      trackSpeed(loaded);
      totalBar.style.width = pct + "%";
      totalLabel.textContent = tr("Total " + pct + "%");
      totalInfo.textContent = tr(done + " of " + batch.length + " done") + " · " + tr("{0} of {1}", [fmtSize(loaded), fmtSize(total)]) +
        (speed.value > 0 && loaded < total ? " · " + fmtSize(speed.value) + "/s · " + tr("{0} left", [fmtTime((total - loaded) / speed.value)]) : "");
      document.title = (running ? pct + "% · " : "") + baseTitle;
    }
    var baseTitle = document.title;

    function uploadItem(item) {
      var file = item.file;
      var started = Date.now();
      item.state = "uploading";
      item.row.dataset.state = "uploading";
      item.row.querySelector(".up-side").innerHTML = '<button class="up-remove" type="button" aria-label="' + esc(tr("Cancel")) + '">' + svg("x") + '</button>';
      item.row.querySelector(".up-remove").addEventListener("click", function () { removeItem(item); });
      setStatus(item, tr("Preparing"));

      function show(loaded) {
        item.loaded = loaded;
        var secs = (Date.now() - started) / 1000;
        var rate = secs > 0.5 ? loaded / secs : 0;
        setBar(item, loaded / file.size);
        setStatus(item, '<span class="up-pct">' + Math.floor(loaded / file.size * 100) + '%</span> · ' +
          esc(tr("{0} of {1}", [fmtSize(loaded), fmtSize(file.size)])) +
          (rate ? " · " + fmtSize(rate) + "/s · " + esc(tr("{0} left", [fmtTime((file.size - loaded) / rate)])) : ""));
        updateTotal();
      }

      var E = window.VE2E;
      var useEnc = !!(encBox && encBox.checked && E && E.ok);
      if (useEnc && e2eMax && file.size > e2eMax) {
        setError(item, tr("Too large for extra security. It works for files up to " + form.dataset.e2eMaxLabel + "."));
        item.row.querySelector(".up-side").innerHTML = "";
        updateTotal();
        return Promise.resolve();
      }
      var prep = !useEnc ? Promise.resolve(null) : (function () {
        var raw = E.newKey();
        return E.importKey(raw).then(function (key) {
          return E.encryptMeta(key, { n: file.name, t: file.type || "", s: file.size }).then(function (meta) {
            return { key: key, meta: meta, text: E.keyText(raw), plain: E.plainChunk(chunkBytes), total: E.cipherSize(file.size, chunkBytes) };
          });
        });
      })();

      return prep.then(function (enc) {
        item.enc = enc;
        return post("/api/upload/init", {
          name: enc ? "encrypted.bin" : file.name, size: enc ? enc.total : file.size,
          visibility: (form.querySelector('[name="visibility"]:checked') || form.querySelector('[name="visibility"]')).value,
          as_file: enc ? true : form.querySelector('[name="as_file"]').checked,
          video_download: !!(form.querySelector('[name="video_download"]') || {}).checked,
          encrypted: !!enc, meta: enc ? enc.meta : "",
          folder: form.dataset.folder || "",
          space: spaceSel ? spaceSel.value : "me",
          allow_download: protVal("allow_download"),
          show_preview: protVal("show_preview"),
          access: protAccess(),
          password: protAccess() === "password" ? (form.querySelector('[name="password"]') || {}).value || "" : "",
          code_count: protAccess() === "codes" ? ((form.querySelector('[name="code_count"]') || {}).value || 1) : 0,
          expires: (form.querySelector('[name="expires"]') || {}).value || "never",
          expires_on: (form.querySelector('[name="expires_on"]') || {}).value || ""
        });
      }).then(function (init) {
        var enc = item.enc;
        item.uploadId = init.upload_id;
        if (enc && init.chunk_size !== chunkBytes) throw new Error("Please reload the page and try again.");
        var total = enc ? enc.total : file.size;
        var offset = 0, tries = 0;
        function piece() {
          if (!enc) return Promise.resolve({ blob: file.slice(offset, Math.min(file.size, offset + init.chunk_size)), base: offset });
          var index = Math.floor(offset / init.chunk_size);
          var from = index * enc.plain, to = Math.min(file.size, from + enc.plain);
          return file.slice(from, to).arrayBuffer()
            .then(function (buf) { return E.encryptChunk(enc.key, index, to >= file.size, buf); })
            .then(function (cipher) { return { blob: new Blob([cipher]), base: from }; });
        }
        function plainDone() {
          if (!enc) return offset;
          return offset >= total ? file.size : Math.floor(offset / init.chunk_size) * enc.plain;
        }
        function next() {
          if (item.cancelled) { var e = new Error("Cancelled"); e.fatal = true; throw e; }
          if (offset >= total) return null;
          return piece().then(function (part) {
            return sendChunk(item, offset, part.blob, function (sent) { show(Math.min(file.size, part.base + sent)); });
          }).then(function (received) {
            offset = received; tries = 0; show(plainDone());
            return next();
          }, function (err) {
            if (err.fatal || tries >= 5) throw err;
            tries++;
            setStatus(item, tr("Connection lost, retry " + tries + " of 5"));
            return wait(1000 * Math.pow(2, tries - 1)).then(next);
          });
        }
        return next();
      }).then(function () {
        setStatus(item, tr("Saving"));
        item.row.querySelector(".up-side").innerHTML = '<span class="up-spinner"></span>';
        return post("/api/upload/" + item.uploadId + "/finish", {});
      }).then(function (res) {
        item.state = "done";
        item.row.dataset.state = "done";
        item.loaded = file.size;
        setBar(item, 1);
        item.row.querySelector(".up-side").innerHTML = CHECK;
        var tail = item.enc ? "#" + item.enc.text : "";
        var fullUrl = res.full_url + tail;
        if (item.enc) window.VE2E.remember(res.id, item.enc.text);
        var guestTail = res.guest ? " " + tr("Kept for " + (form.dataset.keepDays || "3") + " days.") + " " : "";
        var anonId = res.guest && document.querySelector(".anon-id");
        if (anonId) { anonId.textContent = res.id; anonId.closest("div").classList.add("is-real"); }
        setStatus(item, guestTail + (res.kind === "video" ? tr("Uploaded, the player is being prepared. ")
          : item.enc ? tr("Done, with extra security. Keep the link, the key is only in there. ") : tr("Done. ")) +
          '<a href="' + esc(res.url + tail) + '" target="_blank">' + tr("Open") + '</a>' +
          (res.access === "password" ? " " + tr("Protected with your password.") : "") +
          (res.codes && res.codes.length ? " " + tr(res.codes.length + (res.codes.length === 1 ? " code ready:" : " codes ready:")) +
            ' <span class="mono">' + esc(res.codes.slice(0, 3).join(", ")) + (res.codes.length > 3 ? ", ..." : "") + '</span>' +
            (res.manage_access ? ' <a href="' + esc(res.manage_access) + '" target="_blank">' + tr("All codes") + '</a>' : "") : ""));
        var links = document.createElement("div");
        links.className = "up-links";
        links.innerHTML = '<button class="id-tag" type="button" title="' + esc(tr("Copy link")) + '" data-copy-text="' + esc(fullUrl) + '"><span>' + esc(res.id) + '</span>' + svg("copy", 12) + '</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-copy-text="' + esc(fullUrl) + '">' + svg("copy", 14) + esc(tr("Copy link")) + '</button>' +
          (res.embed ? '<button class="btn btn-ghost btn-sm" type="button" data-copy-text="' + esc(res.embed) + '">' + svg("code", 14) + esc(tr("Copy embed")) + '</button>' : "");
        item.row.querySelector(".up-body").appendChild(links);
      }).catch(function (err) {
        if (item.cancelled) return;
        setError(item, err.message || tr("Upload failed."));
        if (err.data && err.data.upgrade) addUpgrade(item, "", err.data.upgrade);
        item.row.querySelector(".up-side").innerHTML = "";
      }).then(updateTotal);
    }

    input.addEventListener("change", function () { addFiles(input.files); input.value = ""; });

    var dragDepth = 0;
    window.addEventListener("dragenter", function (e) {
      if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types, "Files") === -1) return;
      e.preventDefault(); dragDepth++;
      zone.classList.add("drag");
      dzText.textContent = tr("Drop to add");
    });
    window.addEventListener("dragover", function (e) { e.preventDefault(); });
    window.addEventListener("dragleave", function () {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) { zone.classList.remove("drag"); dzText.textContent = dzIdle; }
    });
    window.addEventListener("drop", function (e) {
      e.preventDefault(); dragDepth = 0;
      zone.classList.remove("drag");
      if (e.dataTransfer && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
    });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (running) return;
      if (protAccess() === "password") {
        var pw = form.querySelector('[name="password"]');
        if (pw && pw.value.length < 4) {
          var box = document.getElementById("prot-box");
          if (box) box.open = true;
          pw.focus();
          toast("Please enter a password with at least 4 characters");
          return;
        }
      }
      var batch = items.filter(function (i) { return i.state === "queued"; });
      if (!batch.length) { input.click(); return; }
      running = true;
      items.forEach(function (i) { i.inBatch = batch.indexOf(i) !== -1; });
      speed.samples = [];
      btn.disabled = true;
      btn.textContent = tr("Uploading");
      totalBox.classList.remove("hidden");
      updateTotal();
      var chain = Promise.resolve();
      batch.forEach(function (item) {
        chain = chain.then(function () { return item.state === "queued" ? uploadItem(item) : null; });
      });
      chain.then(function () {
        running = false;
        updateTotal();
        var ok = batch.filter(function (i) { return i.state === "done"; }).length;
        if (ok) {
          toast(ok === 1 ? "1 file uploaded" : ok + " files uploaded");
          if (doneLink) doneLink.classList.remove("hidden");
        }
        refresh();
      });
    });

    window.addEventListener("beforeunload", function (e) {
      if (running) { e.preventDefault(); e.returnValue = ""; }
    });
  }

  var watcher = document.querySelector("[data-status-ids]");
  if (watcher && watcher.dataset.statusIds) {
    var ids = watcher.dataset.statusIds.split(",").filter(Boolean);
    var reloadWhenReady = watcher.hasAttribute("data-reload-when-ready");

    var poll = function () {
      if (!ids.length) return;
      fetch("/api/status?ids=" + encodeURIComponent(ids.join(",")), { credentials: "same-origin" })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          var done = false;
          Object.keys(data.videos || {}).forEach(function (id) {
            var v = data.videos[id];
            var barEl = document.querySelector('[data-progress="' + id + '"]');
            var textEl = document.querySelector('[data-progress-text="' + id + '"]');
            if (barEl) barEl.style.width = v.progress + "%";
            if (textEl) textEl.textContent = tr((v.status === "queued" ? "Queued, " : "Converting, ") + v.progress + "%");
            if (v.status !== "queued" && v.status !== "processing") done = true;
          });
          if (done) { window.location.reload(); return; }
          setTimeout(poll, 2500);
        })
        .catch(function () { setTimeout(poll, 5000); });
    };
    setTimeout(poll, reloadWhenReady ? 1500 : 2500);
  }
})();
