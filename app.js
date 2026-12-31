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
    /* the key of an encrypted file or folder is only in the address: another language keeps it */
    langPick.addEventListener("click", function (e) {
      var a = e.target.closest("a[href]");
      if (a && location.hash.length > 20) a.hash = location.hash;
    });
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

  function copyOld(text, btn) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    ta.remove();
    /* in-app browsers can refuse both ways: then say how to copy by hand instead of doing nothing */
    if (ok) confirmCopy(btn); else toast(tr("Copying is blocked here. Press and hold the link to copy it."));
  }
  function copy(text, btn) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { confirmCopy(btn); }, function () { copyOld(text, btn); });
      return;
    }
    copyOld(text, btn);
  }
  /* Phones: the system share sheet (WhatsApp, Telegram, mail ...) for buttons with data-share-url */
  var canShare = typeof navigator.share === "function";
  function showShareButtons(root) {
    if (!canShare) return;
    (root || document).querySelectorAll("[data-share-url].hidden").forEach(function (b) { b.classList.remove("hidden"); });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-share-url]");
    if (!b || !canShare) return;
    e.preventDefault();
    navigator.share({ url: b.getAttribute("data-share-url"), title: b.getAttribute("data-share-title") || document.title })
      .catch(function () { /* closed by the user */ });
  });
  document.addEventListener("DOMContentLoaded", function () { showShareButtons(); });
  /* the language entry of the phone menu opens the picker in the footer */
  document.addEventListener("click", function (e) {
    var a = e.target.closest(".nav-lang");
    if (!a) return;
    var pick = document.getElementById("lang-pick");
    if (!pick) return;
    e.preventDefault();
    var tb = document.querySelector(".topbar.nav-open .nav-toggle");
    if (tb) tb.click();
    pick.open = true;
    pick.scrollIntoView({ block: "end", behavior: "smooth" });
  });

  var chat = document.querySelector("[data-chat]");
  if (chat) {
    var fmtTime = function (ts) {
      try {
        var l = document.documentElement.lang || "en";
        return new Date(ts * 1000).toLocaleString(l === "en" ? "en-GB" : l + "-u-nu-latn", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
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
      bubble.dir = "auto";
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

  /* A picture for a cover: cut to a square and made small in the browser */
  window.vidlifySquare = function (file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var side = Math.min(img.naturalWidth, img.naturalHeight), size = Math.min(1000, side), c = document.createElement("canvas");
        URL.revokeObjectURL(url);
        if (!side) { reject(); return; }
        c.width = c.height = size;
        var g = c.getContext("2d");
        g.fillStyle = "#141415"; g.fillRect(0, 0, size, size);
        g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
        c.toBlob(function (b) { if (b) resolve(b); else reject(); }, "image/jpeg", .9);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(); };
      img.src = url;
    });
  };
  /* Edit page of an audio file: new cover and preview */
  var coverIn = document.querySelector("[data-cover-input]");
  if (coverIn) coverIn.addEventListener("change", function () {
    var pic = coverIn.files[0];
    if (!pic) return;
    window.vidlifySquare(pic).then(function (blob) {
      try {
        var dt = new DataTransfer();
        dt.items.add(new File([blob], "cover.jpg", { type: "image/jpeg" }));
        coverIn.files = dt.files;
      } catch (e) { /* old browser: the picture is sent as it is */ }
      var show = document.createElement("img");
      show.alt = ""; show.src = URL.createObjectURL(blob);
      var box = document.querySelector("[data-cover-pic]");
      box.innerHTML = ""; box.appendChild(show);
      var rm = document.querySelector('[name="cover_remove"]');
      if (rm) rm.checked = false;
    }, function () { coverIn.value = ""; toast("This picture could not be used as a cover. Please pick a JPG, PNG or WebP file."); });
  });
  var prevField = document.querySelector("[data-preview-field]");
  if (prevField) {
    var prevSel = prevField.querySelector("select"), prevPass = prevField.querySelector("[data-preview-pass]");
    var prevShow = function () {
      prevPass.hidden = prevSel.value === "0";
      prevPass.querySelector("input").required = prevSel.value !== "0" && !prevField.hasAttribute("data-has-pass");
    };
    prevSel.addEventListener("change", prevShow);
    prevShow();
  }

  /* Lists that are short on phones: the button shows the rest */
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-show-all]");
    if (!b) return;
    var box = b.closest(b.getAttribute("data-show-all"));
    if (box) {
      box.classList.add("is-all");
      var next = box.querySelector(".foot-x, details:nth-of-type(5) > summary");
      if (next) next.focus({ preventScroll: true });
    }
    b.remove();
  });
  /* Cards to swipe on the home page: the dots follow */
  document.querySelectorAll("[data-swipe]").forEach(function (row) {
    var dots = row.nextElementSibling ? row.nextElementSibling.children : [];
    row.addEventListener("scroll", function () {
      var max = row.scrollWidth - row.clientWidth;
      var n = max > 0 ? Math.round(Math.abs(row.scrollLeft) / max * (dots.length - 1)) : 0;
      for (var i = 0; i < dots.length; i++) dots[i].classList.toggle("on", i === n);
    }, { passive: true });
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
        /* nothing changed: say what can be set here instead */
        var plain = mode === "open" && dl && dl.checked && pv && pv.checked;
        sum.textContent = plain && sum.dataset.idle ? tr(sum.dataset.idle) : parts.join(", ");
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
    else if (pw.value && pw.value.length < 8) msg = tr("The password needs at least 8 characters.");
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
      // uploads without an account are deleted after a few days, a later end date would promise too much
      var f = e.target.closest("form"), keep = f && f.dataset.guest === "1" ? parseInt(f.dataset.keepDays, 10) || 3 : 0;
      var t = new Date(Date.now() + (keep || 7) * 86400000);
      d.value = t.toISOString().slice(0, 10);
      if (keep) d.dataset.last = d.value;
    }
    var err = box.querySelector(".prot-error");
    if (err) err.hidden = true;
  });
  // no max attribute: the browser would refuse the form because of a field that is hidden or in a closed box
  document.addEventListener("change", function (e) {
    var last = e.target.matches && e.target.matches("[data-expiry-date]") && e.target.dataset.last;
    if (last && e.target.value > last) e.target.value = last;
  });
  document.addEventListener("input", function (e) {
    if (e.target.name !== "password" || !e.target.closest("[data-prot]")) return;
    var err = e.target.closest("[data-prot]").querySelector(".prot-error");
    if (err && !err.hidden) { err.hidden = true; e.target.removeAttribute("aria-invalid"); }
  });

  /* Auto submitting selects: with the mouse a pick submits at once. With the keyboard, arrow keys only
     change the choice; Enter or leaving the field submits it, so one arrow key does not move a file. */
  var keySel = null;
  function autoSubmit(sel) {
    var f = sel.form;
    if (sel.dataset.sent === sel.value) return;
    sel.dataset.sent = sel.value;
    if (f.requestSubmit) f.requestSubmit(); else f.submit();
  }
  document.addEventListener("keydown", function (e) {
    var sel = e.target;
    if (!(sel.matches && sel.matches("select[data-autosubmit]") && sel.form)) return;
    if (e.key === "Enter" && keySel === sel) { e.preventDefault(); keySel = null; autoSubmit(sel); return; }
    if (e.key !== "Tab") keySel = sel;
  });
  document.addEventListener("focusout", function (e) {
    // In the move dialog leaving the field (Tab to "Cancel") must not move anything: Enter or "Move here" do
    if (keySel && e.target === keySel) { var sel = keySel; keySel = null; if (sel.value !== sel.dataset.start && !sel.closest("dialog")) autoSubmit(sel); }
  });
  document.addEventListener("focusin", function (e) {
    var sel = e.target;
    if (sel.matches && sel.matches("select[data-autosubmit]")) { sel.dataset.start = sel.value; delete sel.dataset.sent; }
  });
  document.addEventListener("change", function (e) {
    var sel = e.target;
    if (sel.matches && sel.matches("select[data-autosubmit]") && sel.form && keySel !== sel) autoSubmit(sel);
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
        el.textContent = v.toLocaleString((document.documentElement.lang || "en") + "-u-nu-latn", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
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
      if (sub) sub.textContent = tr("Any type of file, up to " + o.dataset.maxLabel + " per file");
      var same = spaceSel.value === startSpace;
      form.dataset.folder = same ? startFolder : "";
      var fIn = form.querySelector('input[name="folder"]');
      if (fIn) fIn.disabled = !same;
      var tgt = document.querySelector(".up-target");
      if (tgt) tgt.classList.toggle("hidden", !same);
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
      /* The switch only works while the encryption script (e2e.js, loaded after this one) is really there.
         Until then it is off, and it stays off if that script never arrives. */
      var encReady = function () {
        var hasCrypto = !!(window.crypto && window.crypto.subtle);
        var ok = hasCrypto && !!(window.VE2E && window.VE2E.ok);
        encBox.disabled = !ok;
        encBox.parentNode.title = ok ? "" : tr(hasCrypto ? "Extra security could not load. Reload the page."
          : "Extra security needs a secure connection (https)");
        if (!ok && encBox.checked) { encBox.checked = false; encNote.classList.add("hidden"); }
      };
      encBox.disabled = true;
      document.addEventListener("DOMContentLoaded", encReady);
      window.addEventListener("load", encReady);
      if (window.VE2E || document.readyState === "complete") encReady();
      encBox.addEventListener("change", function () {
        encNote.classList.toggle("hidden", !encBox.checked);
        list.classList.toggle("is-enc", encBox.checked);
      });
      form.dataset.encUpload = "1"; /* this script uploads, e2e.js stops a plain form post with the switch on */
    }
    var items = [];
    var running = false;
    var countEl = document.getElementById("up-count");
    /* phones and tablets cannot drag files in: say tap instead */
    if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches && !window.matchMedia("(pointer: fine)").matches) {
      dzText.textContent = tr("What do you want to share?");
    }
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
      camera: '<path d="M4 7h3l2-2.5h6L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>',
      copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
      code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
      share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4"/><path d="m15.4 6.5-6.8 4"/>'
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

    function dec(n, d) {
      try { return n.toLocaleString((document.documentElement.lang || "en") + "-u-nu-latn", { minimumFractionDigits: d, maximumFractionDigits: d }); }
      catch (e) { return n.toFixed(d); }
    }
    function pctText(n) {
      try { return (n / 100).toLocaleString((document.documentElement.lang || "en") + "-u-nu-latn", { style: "percent" }); } catch (e) { return n + "%"; }
    }
    function fmtSize(bytes) {
      if (!bytes) return "0 KB";
      if (bytes >= 1073741824) return dec(bytes / 1073741824, 2) + " GB";
      if (bytes >= 1048576) return dec(bytes / 1048576, 1) + " MB";
      return Math.max(1, Math.round(bytes / 1024)) + " KB";
    }
    function fmtTime(sec) {
      if (!isFinite(sec) || sec < 0) return "";
      if (sec < 60) return Math.ceil(sec) + " s";
      if (sec < 3600) return Math.ceil(sec / 60) + " min";
      var min = Math.round(sec / 60);
      return Math.floor(min / 60) + " h " + min % 60 + " min";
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
      if (t.indexOf("audio/") === 0 || /\.(mp3|m4a|flac|wav|ogg|oga|opus|aac)$/.test(ext)) return "audio";
      if (t === "application/pdf") return "pdf";
      if (t.indexOf("text/") === 0) return "text";
      if (/\.(zip|rar|7z|tar|gz|tgz|bz2|xz)$/.test(ext)) return "archive";
      return "other";
    }

    function refresh() {
      var open = items.filter(function (i) { return i.state === "queued"; });
      actions.classList.toggle("hidden", !items.length);
      if (!items.length && totalBox) totalBox.classList.add("hidden");
      zone.classList.toggle("is-mini", !!items.length);
      if (countEl) {
        countEl.classList.toggle("hidden", !items.length);
      }
      ["audio", "video"].forEach(function (k) {
        var same = open.filter(function (i) { return i.kind === k; });
        same.forEach(function (i) { var a = i.row.querySelector(".us-all"); if (a) a.hidden = same.length < 2; });
      });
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
        var row = document.createElement("div"), kind = kindOf(file, ext);
        row.className = "up-item";
        row.dataset.state = "queued";
        row.dataset.kind = kind;
        row.innerHTML =
          '<span class="up-icon" title="' + esc((ext.slice(1) || "file").toUpperCase()) + '">' + svg(KIND_ICON[kind] || "file", 22) + '</span>' +
          '<div class="up-body"><div class="up-top"><strong class="up-name">' + esc(file.name) + '</strong>' +
          '<span class="up-size">' + fmtSize(file.size) + '</span></div>' +
          '<div class="up-bar"><span></span></div><div class="up-status">' + esc(tr("Ready to upload")) + '</div></div>' +
          '<div class="up-side"><button class="up-remove" type="button" aria-label="' + esc(tr("Remove")) + '">' + svg("x") + '</button></div>';
        var item = { file: file, row: row, state: "queued", loaded: 0, xhr: null, uploadId: null, kind: kind, ext: ext };
        if (file.size > maxBytes) {
          setError(item, tr("Too large. Up to " + form.dataset.maxLabel + " per file."));
          var up = (!spaceSel || spaceSel.value === "me") ? biggerPlan(file.size) : null;
          if (up) addUpgrade(item, up.text, form.dataset.plansUrl);
        }
        else if (file.size === 0) setError(item, tr("The file is empty."));
        else addSettings(item);
        row.querySelector(".up-remove").addEventListener("click", function () { removeItem(item); });
        addThumb(item);
        list.appendChild(row);
        items.push(item);
      });
      if (doneLink) doneLink.classList.add("hidden");
      /* many files: closed cards, so the list stays short */
      var queued = items.filter(function (i) { return i.state === "queued"; });
      if (queued.length > 3) queued.forEach(function (i) {
        var box = i.row.querySelector(".us");
        if (box && !box.dataset.used) box.open = false;
      });
      refresh();
    }

    /* ---- settings of one file, only those that fit its type */
    function sharedPass() { return (form.querySelector('.prot [name="password"]') || {}).value || ""; }
    function field(item, name) { return item.row.querySelector('[data-set="' + name + '"]'); }
    function setting(item, name) {
      var el = field(item, name);
      if (!el) return undefined;
      if (el.type === "checkbox") return el.checked;
      if (el.classList.contains("seg")) return (el.querySelector("input:checked") || {}).value;
      return el.value;
    }
    function previewOf(item) {
      if (item.kind !== "audio" || !setting(item, "preview")) return null;
      return { secs: parseInt(setting(item, "preview_secs"), 10) || 30,
               pass: setting(item, "preview_pass") || (protAccess() === "password" ? sharedPass() : "") };
    }
    var setNo = 0;
    function segHtml(name, label, options, chosen) {
      var id = "us" + (++setNo);
      return '<div class="seg" role="radiogroup" data-set="' + name + '" aria-label="' + esc(tr(label)) + '">' + options.map(function (o, i) {
        return '<input type="radio" name="' + id + '" id="' + id + i + '" value="' + o[0] + '"' + (o[0] === chosen ? " checked" : "") + '><label for="' + id + i + '"><bdi>' + esc(o[1]) + "</bdi></label>";
      }).join("") + "</div>";
    }
    function rowHtml(title, hint, control) {
      return '<div class="us-row"><div><b>' + esc(tr(title)) + "</b>" + (hint ? "<small>" + esc(tr(hint)) + "</small>" : "") + "</div>" + control + "</div>";
    }
    function switchHtml(name, label) {
      return '<label class="switch"><input type="checkbox" data-set="' + name + '" aria-label="' + esc(tr(label)) + '"><i aria-hidden="true"></i></label>';
    }
    function addSettings(item) {
      if (item.kind !== "audio" && item.kind !== "video") return;
      var html = "", guest = form.dataset.guest === "1";
      if (item.kind === "video") {
        html = rowHtml("Conversion", "Fast is ready sooner, Best looks sharpest",
            segHtml("quality", "Conversion", [["fast", tr("Fast")], ["good", tr("Good")], ["best", tr("Best")]], "good")) +
          (guest ? "" : rowHtml("Let viewers download videos in original quality", "", switchHtml("video_download", "Let viewers download videos in original quality"))) +
          rowHtml("Store videos as plain files, without a player", "", switchHtml("as_file", "Store videos as plain files, without a player"));
      } else {
        html = '<div class="us-fields"><label>' + esc(tr("Title")) + '<input data-set="title" maxlength="200" value="' + esc(item.file.name.replace(/\.[^.]+$/, "")) + '"></label>' +
          "<label>" + esc(tr("Artist")) + '<input data-set="artist" maxlength="200"></label></div>' +
          '<div class="us-row"><div><b>' + esc(tr("Cover")) + '</b><small data-cover-hint>' + esc(tr("Without a picture we draw one for you")) + '</small></div>' +
          '<span class="us-links"><label class="us-link"><span data-cover-label>' + esc(tr("Add a cover")) + '</span><input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-cover></label>' +
          '<button type="button" class="us-link us-dim" data-cover-off hidden>' + esc(tr("Remove")) + "</button></span></div>" +
          rowHtml("Audio preview", "Everyone hears only the start, the rest needs a password", switchHtml("preview", "Audio preview")) +
          '<div class="us-sub" hidden>' + segHtml("preview_secs", "Audio preview", [["15", "15 s"], ["30", "30 s"], ["60", "60 s"]], "30") +
          '<input type="password" data-set="preview_pass" maxlength="200" autocomplete="new-password" placeholder="' + esc(tr("Password, at least 8 characters")) + '" aria-label="' + esc(tr("Password")) + '"></div>';
      }
      var box = document.createElement("details");
      box.className = "us";
      box.open = true;
      box.innerHTML = "<summary>" + esc(tr("Settings")) + "</summary>" + html +
        '<button type="button" class="us-link us-all" hidden>' + esc(tr("Use these settings for all")) + "</button>";
      item.row.appendChild(box);
      var off = document.createElement("p");
      off.className = "us-enc";
      off.textContent = tr("With extra security there are no settings for this file.");
      item.row.appendChild(off);
      box.addEventListener("input", function (e) { box.dataset.used = "1"; if (e.target.dataset.set) e.target.dataset.touched = "1"; });
      box.addEventListener("change", function (e) { if (e.target.dataset.set === "preview") box.querySelector(".us-sub").hidden = !e.target.checked; });
      /* Enter in a field must not start the upload */
      box.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.tagName === "INPUT") e.preventDefault(); });
      box.querySelector(".us-all").addEventListener("click", function () { useForAll(item); });
      if (item.kind === "audio") {
        box.querySelector("[data-cover]").addEventListener("change", function () {
          var pic = this.files[0];
          this.value = "";
          if (pic) window.vidlifySquare(pic).then(function (blob) { setCover(item, blob, true); }, function () { toast("This picture could not be used as a cover. Please pick a JPG, PNG or WebP file."); });
        });
        box.querySelector("[data-cover-off]").addEventListener("click", function () { setCover(item, null, true); });
        readTags(item.file).then(function (t) {
          if (item.state !== "queued") return;
          ["title", "artist"].forEach(function (k) {
            var f = field(item, k);
            if (t[k] && !f.dataset.touched) { f.value = t[k]; f.dataset.touched = "1"; }
          });
          if (t.cover && item.cover === undefined) setCover(item, t.cover, false);
        }).catch(function () { /* the server reads the file again */ });
      }
    }
    /* own: picked here, so it is sent. The picture inside the file is read by the server itself. */
    function setCover(item, blob, own) {
      item.cover = own ? blob : undefined;
      item.noCover = own && !blob;
      if (item.coverUrl) URL.revokeObjectURL(item.coverUrl);
      item.coverUrl = blob ? URL.createObjectURL(blob) : "";
      item.coverBlob = blob;
      var icon = item.row.querySelector(".up-icon");
      icon.innerHTML = blob ? '<img src="' + item.coverUrl + '" alt="">' : svg("audio", 22);
      item.row.querySelector("[data-cover-label]").textContent = tr(blob ? "Choose another picture" : "Add a cover");
      item.row.querySelector("[data-cover-hint]").textContent = tr(!blob ? "Without a picture we draw one for you" : "You can change it any time");
      item.row.querySelector("[data-cover-off]").hidden = !blob;
    }
    function useForAll(from) {
      items.forEach(function (i) {
        if (i === from || i.kind !== from.kind || i.state !== "queued" || !i.row.querySelector(".us")) return;
        (from.kind === "video" ? ["quality", "video_download", "as_file"] : ["artist", "preview", "preview_secs", "preview_pass"]).forEach(function (k) {
          var a = field(from, k), b = field(i, k);
          if (!a || !b) return;
          if (a.type === "checkbox") { b.checked = a.checked; if (k === "preview") i.row.querySelector(".us-sub").hidden = !a.checked; }
          else if (a.classList.contains("seg")) { var v = setting(from, k); b.querySelectorAll("input").forEach(function (r) { r.checked = r.value === v; }); }
          else { b.value = a.value; b.dataset.touched = "1"; }
        });
        if (from.kind === "audio" && from.cover) setCover(i, from.cover, true);
      });
      toast("Saved.");
    }
    function addThumb(item) {
      if (item.state !== "queued" || !window.URL || (item.kind !== "video" && item.kind !== "image")) return;
      if (item.kind === "image" && (item.file.size > 30 * 1048576 || !/^image\/(jpeg|png|webp|gif|avif)$/.test(item.file.type))) return;
      var url = item.blobUrl = URL.createObjectURL(item.file), icon = item.row.querySelector(".up-icon");
      var m = document.createElement(item.kind === "video" ? "video" : "img");
      if (item.kind === "video") { m.muted = true; m.playsInline = true; m.preload = "metadata"; m.src = url + "#t=1"; }
      else { m.alt = ""; m.src = url; }
      /* the picture replaces the icon only when the browser can really show it */
      m.addEventListener(item.kind === "video" ? "loadeddata" : "load", function () { if (item.kind === "image" || m.videoWidth) { icon.innerHTML = ""; icon.appendChild(m); } });
      if (item.kind === "video") m.load();
    }
    /* Title, artist and cover from the start of an MP3 (ID3v2), so they can be seen before the upload */
    function readTags(file) {
      return file.slice(0, 10).arrayBuffer().then(function (head) {
        var h = new Uint8Array(head);
        if (h[0] !== 0x49 || h[1] !== 0x44 || h[2] !== 0x33) return {};
        var ver = h[3], flags = h[5], size = (h[6] & 127) << 21 | (h[7] & 127) << 14 | (h[8] & 127) << 7 | h[9] & 127;
        if (ver < 2 || ver > 4 || flags & 0x80 || size > 20 * 1048576) return {};
        return file.slice(10, 10 + size).arrayBuffer().then(function (buf) {
          var b = new Uint8Array(buf), out = {}, p = 0, idLen = ver === 2 ? 3 : 4, headLen = ver === 2 ? 6 : 10;
          if (flags & 0x40 && ver > 2) p = ver === 4 ? (b[0] << 21 | b[1] << 14 | b[2] << 7 | b[3]) : 4 + (b[0] << 24 | b[1] << 16 | b[2] << 8 | b[3]);
          function text(from, to, enc) {
            var name = ["windows-1252", "utf-16", "utf-16be", "utf-8"][enc] || "utf-8";
            return new TextDecoder(name).decode(b.subarray(from, to)).split("\0")[0].trim();
          }
          function zero(from, enc) {      /* the end of a text inside a frame */
            var wide = enc === 1 || enc === 2;
            for (var i = from; i < b.length; i += wide ? 2 : 1) if (!b[i] && (!wide || !b[i + 1])) return i + (wide ? 2 : 1);
            return b.length;
          }
          while (p + headLen < b.length && b[p]) {
            var id = String.fromCharCode.apply(null, b.subarray(p, p + idLen)), q = p + idLen, len;
            if (ver === 2) len = b[q] << 16 | b[q + 1] << 8 | b[q + 2];
            else if (ver === 4) len = (b[q] & 127) << 21 | (b[q + 1] & 127) << 14 | (b[q + 2] & 127) << 7 | b[q + 3] & 127;
            else len = b[q] * 16777216 + (b[q + 1] << 16) + (b[q + 2] << 8) + b[q + 3];
            var from = p + headLen, to = from + len;
            if (len <= 0 || to > b.length) break;
            if (id === "TIT2" || id === "TT2") out.title = text(from + 1, to, b[from]);
            else if (id === "TPE1" || id === "TP1") out.artist = text(from + 1, to, b[from]);
            else if ((id === "APIC" || id === "PIC") && !out.cover) {
              var enc = b[from], at = ver === 2 ? from + 4 : zero(from + 1, 0);
              at = zero(at + 1, enc);
              var png = b[at] === 0x89;
              if (png || b[at] === 0xff) out.cover = new Blob([b.subarray(at, to)], { type: png ? "image/png" : "image/jpeg" });
            }
            p = to;
          }
          return out;
        });
      });
    }
    /* The last step of an upload; for music with title, artist and cover */
    function finish(item) {
      var url = "/api/upload/" + item.uploadId + "/finish";
      if (item.kind !== "audio" || item.enc || !item.row.querySelector(".us")) return post(url, {});
      var data = new FormData();
      ["title", "artist"].forEach(function (k) { var f = field(item, k); if (f.dataset.touched) data.append(k, f.value); });
      if (item.cover) data.append("cover", item.cover, "cover.jpg");
      if (item.noCover) data.append("no_cover", "1");
      return fetch(url, { method: "POST", credentials: "same-origin", headers: { "X-CSRF-Token": csrf, "X-Requested-With": "XMLHttpRequest" }, body: data })
        .then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (d) {
            if (!r.ok || !d.ok) { var e = new Error(d.error || "Error " + r.status); e.data = d; e.status = r.status; throw e; }
            return d;
          });
        });
    }

    function removeItem(item) {
      if (item.state === "uploading") {
        item.cancelled = true;
        if (item.xhr) item.xhr.abort();
        if (item.uploadId) post("/api/upload/" + item.uploadId + "/cancel", {}).catch(function () {});
      }
      item.state = "removed";
      if (item.blobUrl) URL.revokeObjectURL(item.blobUrl);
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
    /* Offline: until the browser is online again. Online but the server cannot be reached: 10 seconds */
    function waitOnline() {
      if (navigator.onLine !== false) return wait(10000);
      return new Promise(function (r) {
        function back() { window.removeEventListener("online", back); setTimeout(r, 1500); }
        window.addEventListener("online", back);
      });
    }

    /* The short requests before and after the data: without a connection they wait like the data does, so one
       short outage does not fail every file that is left in the list. An answer of the server ends it. An error
       page without a message of ours (502, 521, ...) comes from the proxy in front while the server restarts. */
    function patient(item, send, since, saving) {
      return send().catch(function (err) {
        var data = err.data || {}, busy = data.received === -1;   /* the first "finish" is still being saved */
        var lost = !err.status || (err.status >= 502 && !data.error);
        since = since || Date.now();
        saving = busy ? saving || Date.now() : 0;
        if (!(busy || lost) || item.cancelled || Date.now() - since > 23 * 3600 * 1000 || (busy && Date.now() - saving > 600000)) throw err;
        if (!busy) setStatus(item, tr("Waiting for the connection. The upload continues by itself."));
        return (busy ? wait(3000) : waitOnline()).then(function () {
          if (item.cancelled) throw err;
          return patient(item, send, since, saving);
        });
      });
    }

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
      var total = batch.reduce(function (s, i) { return s + (i.state === "error" ? 0 : i.file.size); }, 0);  // a refused file is not "done"
      var loaded = batch.reduce(function (s, i) { return s + (i.state === "error" ? 0 : i.state === "done" ? i.file.size : i.loaded); }, 0);
      var done = batch.filter(function (i) { return i.state === "done"; }).length;
      var pct = total ? Math.floor(loaded / total * 100) : 0;
      trackSpeed(loaded);
      totalBar.style.width = pct + "%";
      totalLabel.textContent = tr("Total " + pct + "%");
      totalInfo.textContent = tr(done + " of " + batch.length + " done") + " · " + tr("{0} of {1}", [fmtSize(loaded), fmtSize(total)]) +
        (speed.value > 0 && loaded < total ? " · " + fmtSize(speed.value) + "/s · " + tr("{0} left", [fmtTime((total - loaded) / speed.value)]) : "");
      document.title = (running ? pct + "% · " : "") + baseTitle;
    }
    var baseTitle = document.title;

    /* true when no other tab of this browser is uploading the same file right now. Such an upload is not taken
       over: its settings (a password, a folder) would change, and Cancel here would end it over there. */
    function firstTab(item) {
      if (!navigator.locks) return Promise.resolve(true);
      return new Promise(function (resolve) {
        navigator.locks.request("vidlify-upload:" + item.file.size + ":" + item.file.name, { ifAvailable: true }, function (lock) {
          resolve(!!lock);
          return lock ? new Promise(function (done) { item.unlock = done; }) : null;
        }).catch(function () { resolve(true); });
      });
    }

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
        setStatus(item, '<span class="up-pct">' + pctText(Math.floor(loaded / file.size * 100)) + '</span> · ' +
          esc(tr("{0} of {1}", [fmtSize(loaded), fmtSize(file.size)])) +
          (rate ? " · " + fmtSize(rate) + "/s · " + esc(tr("{0} left", [fmtTime((file.size - loaded) / rate)])) : ""));
        updateTotal();
      }

      var E = window.VE2E;
      var useEnc = !!(encBox && encBox.checked);
      if (useEnc && !(E && E.ok)) {
        /* Extra security was asked for: never fall back to a plain upload */
        setError(item, "Extra security could not start. Nothing was uploaded. Reload the page and try again.");
        item.row.querySelector(".up-side").innerHTML = "";
        updateTotal();
        return Promise.resolve();
      }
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
      })().catch(function () {
        throw new Error("Extra security could not start. Nothing was uploaded. Reload the page and try again.");
      });

      var isGuest = !(document.querySelector('meta[name="vidlify-user"]') || {}).content;
      var flow = prep.then(function (enc) {
        item.enc = enc;
        /* An unfinished upload of the same file (closed tab, long outage): go on where it stopped */
        item.noResume = !!enc || isGuest;
        var resume = item.noResume ? Promise.resolve(null) : firstTab(item).then(function (first) {
          return first ? post("/api/upload/resume", initBody(null)) : null;
        }).then(function (r) {
          return r && r.upload_id ? r : null;
        }, function () { return null; });
        return resume.then(function (found) {
          if (found) { setStatus(item, tr("Continuing your earlier upload")); return found; }
          return startUpload(enc);
        });
      }).then(function (init) {
        return runUpload(init);
      });

      function startUpload(enc) {
        /* the same number on every try: the server lets go of the place of a try whose answer got lost */
        var start = Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
        return patient(item, function () {
          var body = initBody(enc);
          body.start = start;
          return post("/api/upload/init", body);
        });
      }

      /* The settings of the form: for a new upload and for one that goes on (it takes them over) */
      function initBody(enc) {
        var prev = enc ? null : previewOf(item);
        return {
          name: enc ? "encrypted.bin" : file.name, size: enc ? enc.total : file.size,
          /* tells a changed file of the same size from the one an earlier upload began with. A browser that does
             not know the time says "now": then nothing is sent */
          modified: enc || Math.abs(Date.now() - file.lastModified) < 1000 ? 0 : file.lastModified,
          visibility: (form.querySelector('[name="visibility"]:checked') || form.querySelector('[name="visibility"]')).value,
          as_file: enc ? true : setting(item, "as_file") === true,
          video_download: setting(item, "video_download") === true,
          quality: setting(item, "quality") || "good",
          preview_secs: prev ? prev.secs : 0,
          encrypted: !!enc, meta: enc ? enc.meta : "",
          encrypt: useEnc, /* the switch was on: the server refuses the upload if it is not encrypted */
          folder: form.dataset.folder || "",
          space: spaceSel ? spaceSel.value : "me",
          allow_download: protVal("allow_download"),
          show_preview: protVal("show_preview"),
          access: prev ? "password" : protAccess(),
          password: prev ? prev.pass : protAccess() === "password" ? sharedPass() : "",
          code_count: !prev && protAccess() === "codes" ? ((form.querySelector('[name="code_count"]') || {}).value || 1) : 0,
          expires: (form.querySelector('[name="expires"]') || {}).value || "never",
          expires_on: (form.querySelector('[name="expires_on"]') || {}).value || ""
        };
      }

      function runUpload(init) {
        var enc = item.enc;
        item.uploadId = init.upload_id;
        /* taken off the list while the server was still answering: give the reserved place back */
        if (item.cancelled) post("/api/upload/" + item.uploadId + "/cancel", {}).catch(function () {});
        if (enc && init.chunk_size !== chunkBytes) throw new Error("Please reload the page and try again.");
        var total = enc ? enc.total : file.size;
        var offset = init.received || 0, tries = 0, lostSince = 0;
        function piece() {
          if (!enc) return Promise.resolve({ blob: file.slice(offset, Math.min(file.size, offset + init.chunk_size)), base: offset });
          var index = Math.floor(offset / init.chunk_size);
          var from = index * enc.plain, to = Math.min(file.size, from + enc.plain);
          return file.slice(from, to).arrayBuffer()
            .then(function (buf) { return E.encryptChunk(enc.key, index, to >= file.size, buf); })
            .then(function (cipher) { return { blob: new Blob([cipher]), base: from }; }, function () {
              /* no retry and never a plain piece instead */
              var e = new Error("The file could not be encrypted. The upload was stopped.");
              e.fatal = true;
              throw e;
            });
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
            offset = received; tries = 0; lostSince = 0; show(plainDone());
            return next();
          }, function (err) {
            if (err.fatal) throw err;
            /* No connection (offline, or the server cannot be reached for a while, e.g. a restart): wait as
               long as the server keeps the upload (a day) and go on by itself where it stopped */
            if (navigator.onLine === false || err.message === "Connection lost") {
              if (!lostSince) lostSince = Date.now();
              if (Date.now() - lostSince > 23 * 3600 * 1000) throw err;
              /* A file that was moved, changed or deleted (or is a folder) fails in the same way: say so, waiting does not help */
              return file.slice(offset, offset + 1).arrayBuffer().then(function () {
                setStatus(item, tr("Waiting for the connection. The upload continues by itself."));
                return waitOnline().then(next);
              }, function () { throw new Error("The file could not be read."); });
            }
            if (tries >= 30) throw err;
            tries++;
            setStatus(item, tr("Connection lost, retry " + tries + " of 30"));
            return wait(Math.min(60000, 1000 * Math.pow(2, tries - 1))).then(next);
          });
        }
        return next();
      }

      return flow.then(function () {
        setStatus(item, tr("Saving"));
        item.row.querySelector(".up-side").innerHTML = '<span class="up-spinner"></span>';
        return patient(item, function () { return finish(item); });
      }).then(function (res) {
        item.state = "done";
        item.row.dataset.state = "done";
        item.loaded = file.size;
        setBar(item, 1);
        item.row.querySelector(".up-side").innerHTML = CHECK;
        var tail = item.enc ? "#" + item.enc.text : "";
        var fullUrl = res.full_url + tail;
        if (item.enc) window.VE2E.remember(res.id, item.enc.text);
        var ends = res.guest && form.querySelector("[data-expiry]"), endText = "";   /* an end the visitor picked */
        if (ends && ends.value !== "never") {
          var endDay = ends.value === "date" && form.querySelector("[data-expiry-date]").value;
          endText = endDay ? new Date(endDay + "T12:00").toLocaleDateString(document.documentElement.lang || undefined, { dateStyle: "long" })
            : ends.options[ends.selectedIndex].text;
        }
        var keepCard = res.guest && !endText && document.getElementById("anon-keepcard");
        if (keepCard && !keepCard.open) {   /* popup: what an account would change for this link */
          var showKeep = function () {
            if (keepCard.dataset.shown) return;
            keepCard.dataset.shown = "1";
            try { keepCard.showModal(); } catch (e) { keepCard.setAttribute("open", ""); }
          };
          setTimeout(showKeep, 900);   /* the link appears first, then the popup */
          var kc = keepCard.querySelector("[data-keep-close]");
          if (kc && !kc.dataset.bound) {
            kc.dataset.bound = "1";
            kc.addEventListener("click", function () { if (keepCard.close) keepCard.close(); else keepCard.removeAttribute("open"); });
            keepCard.addEventListener("click", function (ev) { if (ev.target === keepCard && keepCard.close) keepCard.close(); });
          }
        }
        var guestTail = res.guest ? " " + (endText ? esc(tr("Link works")) + ": " + esc(endText) + "." : tr("Kept for " + (form.dataset.keepDays || "3") + " days.")) + " " +
          (form.dataset.registerUrl && !keepCard && !endText ? '<a href="' + esc(form.dataset.registerUrl) + '">' + esc(tr("Keep it for good: create a free account")) + '</a> ' : "") : "";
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
          (canShare ? '<button class="btn btn-ghost btn-sm" type="button" data-share-url="' + esc(fullUrl) + '">' + svg("share", 14) + esc(tr("Share")) + '</button>' : "") +
          (res.embed ? '<button class="btn btn-ghost btn-sm" type="button" data-copy-text="' + esc(res.embed) + '">' + svg("code", 14) + esc(tr("Copy embed")) + '</button>' : "") +
          (res.direct && res.direct.link ?
            '<button class="btn btn-ghost btn-sm" type="button" data-copy-text="' + esc(res.direct.link) + '">' + svg("copy", 14) + esc(tr("Direct link")) + '</button>' +
            '<button class="btn btn-ghost btn-sm" type="button" data-copy-text="' + esc(res.direct.markdown) + '">' + svg("code", 14) + esc(tr("Markdown")) + '</button>' +
            '<button class="btn btn-ghost btn-sm" type="button" data-copy-text="' + esc(res.direct.bbcode) + '">' + svg("code", 14) + esc(tr("BBCode")) + '</button>' : "");
        item.row.querySelector(".up-body").appendChild(links);
      }).catch(function (err) {
        if (item.cancelled) return;
        /* a failed upload gives its reserved place back right away */
        if (item.uploadId) post("/api/upload/" + item.uploadId + "/cancel", {}).catch(function () {});
        setError(item, err.message || tr("Upload failed."));
        if (err.data && err.data.upgrade) addUpgrade(item, "", err.data.upgrade);
        item.row.querySelector(".up-side").innerHTML = "";
      }).then(function () {
        if (item.unlock) item.unlock();
        updateTotal();
      });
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
      var open = items.filter(function (i) { return i.state === "queued"; });
      for (var n = 0; n < open.length; n++) {
        var wants = !(encBox && encBox.checked) && previewOf(open[n]);
        if (wants && wants.pass.length < 8) {
          var card = open[n].row.querySelector(".us");
          if (card) card.open = true;
          open[n].row.querySelector('[data-set="preview_pass"]').focus();
          toast("Please enter a password with at least 8 characters");
          return;
        }
      }
      if (protAccess() === "password") {
        var pw = form.querySelector('[name="password"]');
        if (pw && pw.value.length < 8) {
          var box = document.getElementById("prot-box");
          if (box) box.open = true;
          pw.focus();
          toast("Please enter a password with at least 8 characters");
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
    /* An encrypted or anonymous upload cannot go on after this page is gone: give its reserved place back */
    window.addEventListener("pagehide", function (e) {
      if (e.persisted) return;
      items.forEach(function (i) {
        if (i.state !== "uploading" || !i.noResume || !i.uploadId) return;
        fetch("/api/upload/" + i.uploadId + "/cancel", { method: "POST", credentials: "same-origin", keepalive: true,
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf, "X-Requested-With": "XMLHttpRequest" }, body: "{}" }).catch(function () {});
      });
    });
  }

  /* Dashboard: one shared "Move to folder" dialog for every row. The row link (?move=<id>) is the fallback
     without JS, it shows a plain form for that row only. */
  var moveDlg = document.getElementById("move-dialog");
  if (moveDlg && typeof moveDlg.showModal === "function") {
    var moveForm = moveDlg.querySelector("form");
    var moveSel = moveForm.querySelector('select[name="target"]');
    var moveItem = moveForm.querySelector('input[name="item"]');
    var moveName = moveDlg.querySelector("[data-move-name]");
    var moveOpener = null;
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("[data-move-item]");
      if (!a || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      var from = a.getAttribute("data-move-from") || "";
      moveItem.value = a.getAttribute("data-move-item");
      var row = a.closest(".vrow"), title = row && row.querySelector(".vrow-title");
      if (moveName) moveName.textContent = title ? title.textContent.trim() : "";
      Array.prototype.forEach.call(moveSel.options, function (o, i) {
        if (i === 0) return;
        var hide = o.hasAttribute("data-top") ? !from : o.value === from;
        o.hidden = hide; o.disabled = hide;
      });
      moveSel.selectedIndex = 0;
      delete moveSel.dataset.sent;
      moveOpener = a;
      moveDlg.showModal();
      moveSel.focus();
    });
    moveForm.addEventListener("submit", function (e) {
      if (moveSel.selectedIndex <= 0 || !moveItem.value) { e.preventDefault(); moveSel.focus(); }
    });
    moveDlg.querySelector("[data-move-cancel]").addEventListener("click", function () { moveDlg.close(); });
    moveDlg.addEventListener("click", function (e) { if (e.target === moveDlg) moveDlg.close(); });
    moveDlg.addEventListener("close", function () {
      if (!moveOpener) return;
      // The opener sits in a row menu that closed when it was used: focus goes back to the menu button then
      var menu = moveOpener.closest("details");
      var back = menu && !menu.open ? menu.querySelector("summary") : moveOpener;
      if (back) back.focus();
      moveOpener = null;
    });
  }

  /* Small menus (details.pop): only one is open at a time, a click outside or Escape closes it,
     and a row menu closes after one of its actions was used. */
  document.addEventListener("toggle", function (e) {
    var d = e.target;
    if (!d.matches || !d.matches("details.pop") || !d.open) return;
    Array.prototype.forEach.call(document.querySelectorAll("details.pop[open]"), function (o) { if (o !== d) o.open = false; });
  }, true);
  document.addEventListener("click", function (e) {
    var open = document.querySelector("details.pop[open]");
    if (!open) return;
    if (!open.contains(e.target)) { open.open = false; return; }
    if (!open.classList.contains("row-menu")) return;
    var item = e.target.closest && e.target.closest(".pop-body a, .pop-body button");
    if (item && item.type !== "submit") setTimeout(function () { open.open = false; }, item.hasAttribute("data-copy-text") ? 900 : 0);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    var open = document.querySelector("details.pop[open]");
    if (!open) return;
    open.open = false;
    var sum = open.querySelector("summary");
    if (sum) sum.focus();
  });

  var watcher = document.querySelector("[data-status-ids]");
  if (watcher && watcher.dataset.statusIds) {
    var ids = watcher.dataset.statusIds.split(",").filter(Boolean);
    var reloadWhenReady = watcher.hasAttribute("data-reload-when-ready");
    var finished = {}, lastReload = Date.now();
    var busy = function () {
      var a = document.activeElement;
      return document.querySelector("dialog[open], details.pop[open]") ||
        (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT"));
    };
    var maybeReload = function () {
      if (busy()) { setTimeout(maybeReload, 3000); return; }
      if (maybeReload.sent) return;
      maybeReload.sent = true;
      window.location.reload();
    };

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
            if (v.status !== "queued" && v.status !== "processing") {
              done = true;
              finished[id] = v.status;
              ids = ids.filter(function (x) { return x !== id; });
              // Update the row in place; thumbnail and length come with the one reload at the end
              var badge = document.querySelector('[data-status="' + id + '"]');
              if (badge) {
                badge.className = "badge status-" + v.status;
                badge.textContent = tr(v.status === "ready" ? "Ready" : v.status === "failed" ? "Failed" : v.status);
              }
              var bar = barEl && barEl.closest(".small-progress");
              if (bar) bar.remove();
              if (textEl) {
                if (v.status === "failed") { textEl.className = "error-text"; textEl.textContent = v.error || tr("Converting failed"); }
                else textEl.remove();
              }
              return;
            }
            if (barEl) barEl.style.width = v.progress + "%";
            if (textEl) textEl.textContent = tr((v.status === "queued" ? "Queued, " : "Converting, ") + v.progress + "%");
          });
          /* not in the answer: deleted in another tab, or a file that could not be converted and stays a file */
          if (data.videos) ids = ids.filter(function (id) {
            if (data.videos[id] || finished[id]) return !finished[id];
            done = true;
            finished[id] = "gone";
            return false;
          });
          if (done && reloadWhenReady) { window.location.reload(); return; }
          // Dashboard: one reload once every video on the page is done (at most every 20 s while others still
          // convert), never while the user is typing or has the move dialog open
          if (Object.keys(finished).length && (!ids.length || Date.now() - lastReload > 20000)) maybeReload();
          if (ids.length) setTimeout(poll, 2500);
        })
        .catch(function () { setTimeout(poll, 5000); });
    };
    setTimeout(poll, reloadWhenReady ? 1500 : 2500);
  }

  /* A second click on Send while the answer is still on its way made a second ticket, report or team. The same
     form with the same content goes out once in 8 seconds. On window, so every other script has had its say. */
  window.addEventListener("submit", function (e) {
    var f = e.target, b = e.submitter;
    if (e.defaultPrevented || !f || String(f.method).toLowerCase() !== "post" || !window.FormData || !window.URLSearchParams) return;
    var key = new URLSearchParams(new FormData(f)).toString() + "|" + (b ? b.name + "=" + b.value + "|" + (b.getAttribute("formaction") || "") : "");
    if (f.vlSent && f.vlSent.key === key && Date.now() - f.vlSent.at < 8000) { e.preventDefault(); return; }
    f.vlSent = { key: key, at: Date.now() };
  });
  window.addEventListener("pageshow", function (e) {
    if (e.persisted) Array.prototype.forEach.call(document.forms, function (f) { f.vlSent = null; });
  });

  /* After Back or a reload the browser puts old choices into the forms without telling the scripts: a hidden
     field stayed hidden, a price stayed the one of the default. Tell them. A script may answer by changing
     other fields, those get the visitor's own choice back. */
  window.addEventListener("pageshow", function (e) {
    var nav = window.performance && performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
    if (e.persisted || !nav || (nav.type !== "back_forward" && nav.type !== "reload")) return;
    var isTick = function (c) { return c.type === "checkbox" || c.type === "radio"; };
    var all = [];
    Array.prototype.forEach.call(document.querySelectorAll("main input, main select, main textarea"), function (c) {
      if (/^(hidden|file|password|submit|button)$/.test(c.type) || c.disabled || c.matches("[data-autosubmit]")) return;
      var moved = isTick(c) ? c.checked !== c.defaultChecked : c.tagName === "SELECT"
        ? Array.prototype.some.call(c.options, function (o) { return o.defaultSelected; }) ? !c.options[c.selectedIndex] || !c.options[c.selectedIndex].defaultSelected : c.selectedIndex > 0
        : c.value !== c.defaultValue;
      all.push({ c: c, was: isTick(c) ? c.checked : c.value, moved: moved });
    });
    if (!all.some(function (x) { return x.moved; })) return;
    [0, 1].forEach(function (round) {
      all.forEach(function (x) {
        var c = x.c, lost = (isTick(c) ? c.checked : c.value) !== x.was;
        if (lost) { if (isTick(c)) c.checked = x.was; else c.value = x.was; }
        if (!lost && (round || !x.moved || (c.type === "radio" && !c.checked))) return;
        c.dispatchEvent(new Event("input", { bubbles: true }));
        c.dispatchEvent(new Event("change", { bubbles: true }));
      });
    });
  });

  // Log out: jobs of the free tools that this browser remembers belong to the account that leaves
  document.addEventListener("submit", function (e) {
    if (!e.target || !e.target.getAttribute || !/\/logout$/.test(e.target.getAttribute("action") || "")) return;
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (k && k.indexOf("vidlify-tool:") === 0) localStorage.removeItem(k);
      }
    } catch (err) { /* storage blocked */ }
  }, true);

  // Live notice from the admin: shown until the visitor closes it, a new notice shows again
  var notice = document.querySelector("[data-notice]");
  if (notice) {
    var nid = notice.getAttribute("data-notice"), seen = "";
    try { seen = localStorage.getItem("vidlify-notice-closed") || ""; } catch (e) { /* storage blocked */ }
    if (seen !== nid) notice.hidden = false;
    var nclose = notice.querySelector("[data-notice-close]");
    if (nclose) nclose.addEventListener("click", function () {
      notice.hidden = true;
      try { localStorage.setItem("vidlify-notice-closed", nid); } catch (e) { /* storage blocked */ }
    });
  }
})();

// Replacements for inline on...= attributes, which the CSP (script-src with a nonce) does not run
document.addEventListener("click", function (e) {
  var t = e.target;
  if (!t || !t.closest) return;
  var sel = t.closest("[data-select-all]");
  if (sel && sel.select) sel.select();
  if (t.closest("[data-print]")) window.print();
});
document.addEventListener("submit", function (e) {
  if (e.target && e.target.matches && e.target.matches("form[data-no-submit]")) e.preventDefault();
}, true);

// Partner links: the first page after /r/<code> tells the server that a real person arrived (paid click).
// It is sent once the visitor has interacted with the page (scroll, tap, mouse, key) and stayed 5 seconds.
(function () {
  if (document.cookie.indexOf("vl_pc1=1") === -1) return;
  var m = document.querySelector('meta[name="csrf-token"]');
  if (!m || !window.fetch) return;
  var start = Date.now(), acted = false, sent = false;
  // Device signals like fingerprinting services use: canvas and audio rendering, the graphics card, and
  // checks for headless or faked browsers. Only hashes and names are sent, never the pictures themselves.
  function h(str) { var x = 2166136261; for (var i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0).toString(16); }
  function canvasHash() {
    try { var c = document.createElement("canvas"); c.width = 220; c.height = 40; var g = c.getContext("2d");
      g.textBaseline = "top"; g.font = "16px Arial"; g.fillStyle = "#f60"; g.fillRect(100, 1, 62, 20);
      g.fillStyle = "#069"; g.fillText("Vidlify \u2665 0.1 \ud83d\ude03", 2, 15); g.fillStyle = "rgba(102,204,0,0.7)"; g.fillText("Vidlify", 4, 17);
      return h(c.toDataURL()); } catch (e) { return ""; }
  }
  function gl() {
    try { var c = document.createElement("canvas"), x = c.getContext("webgl") || c.getContext("experimental-webgl");
      if (!x) return ["", ""]; var d = x.getExtension("WEBGL_debug_renderer_info");
      return [String(d ? x.getParameter(d.UNMASKED_VENDOR_WEBGL) : x.getParameter(x.VENDOR)).slice(0, 80),
              String(d ? x.getParameter(d.UNMASKED_RENDERER_WEBGL) : x.getParameter(x.RENDERER)).slice(0, 120)];
    } catch (e) { return ["", ""]; }
  }
  var audio = "";
  try { var AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (AC) { var ac = new AC(1, 5000, 44100), o = ac.createOscillator(), k = ac.createDynamicsCompressor();
      o.type = "triangle"; o.frequency.value = 10000; o.connect(k); k.connect(ac.destination); o.start(0);
      ac.startRendering().then(function (b) { var d = b.getChannelData(0), s = 0; for (var i = 4500; i < 5000; i++) s += Math.abs(d[i]); audio = s.toFixed(6); }).catch(function () {}); }
  } catch (e) {}
  function send() {
    if (sent || !acted || Date.now() - start < 5000) return;
    sent = true;
    var g = gl(), uad = navigator.userAgentData;
    var tz = "";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    var body = JSON.stringify({ w: screen.width, h: screen.height, tz: tz, touch: ("ontouchstart" in window) || navigator.maxTouchPoints > 0,
      wd: !!navigator.webdriver, act: true, langs: (navigator.languages || [navigator.language || ""]).slice(0, 6),
      dpr: window.devicePixelRatio || 1, cd: screen.colorDepth, hc: navigator.hardwareConcurrency || 0, dm: navigator.deviceMemory || 0,
      plat: (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "",
      cv: canvasHash(), au: audio, glv: g[0], glr: g[1], np: navigator.plugins ? navigator.plugins.length : -1,
      chr: typeof window.chrome === "object", uadp: uad ? String(uad.platform || "") : null,
      uadm: uad ? !!uad.mobile : null, otz: new Date().getTimezoneOffset(), ow: window.outerWidth, oh: window.outerHeight });
    fetch("/r/ok", { method: "POST", credentials: "same-origin", keepalive: true,
      headers: { "X-CSRF-Token": m.content, "Content-Type": "application/json" }, body: body }).catch(function () {});
  }
  function act(e) { if (e && e.isTrusted === false) return; acted = true; send(); }
  ["pointerdown", "pointermove", "scroll", "keydown", "touchstart", "wheel"].forEach(function (ev) {
    window.addEventListener(ev, act, { passive: true, once: false });
  });
  setInterval(send, 1000);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") send(); });
})();

// Booked banners next to videos and files: a view is counted once at least half of the banner was on screen
// for one second (each banner once per page).
(function () {
  var ads = document.querySelectorAll("[data-vad]");
  var m = document.querySelector('meta[name="csrf-token"]');
  if (!ads.length || !m || !window.fetch || !("IntersectionObserver" in window)) return;
  var timers = {};
  function send(el) {
    if (el.dataset.vadSent) return;
    el.dataset.vadSent = "1";
    fetch("/ads/v", { method: "POST", credentials: "same-origin", keepalive: true,
      headers: { "X-CSRF-Token": m.content, "Content-Type": "application/json" },
      body: JSON.stringify({ t: el.getAttribute("data-vad"), wd: !!navigator.webdriver }) }).catch(function () {});
  }
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      var el = e.target, k = el.getAttribute("data-vad");
      if (e.isIntersecting && e.intersectionRatio >= 0.5 && document.visibilityState === "visible") {
        if (!timers[k]) timers[k] = setTimeout(function () { send(el); io.unobserve(el); }, 1000);
      } else if (timers[k]) { clearTimeout(timers[k]); timers[k] = null; }
    });
  }, { threshold: [0, 0.5, 1] });
  ads.forEach(function (el) { io.observe(el); });
})();

// Booking form for ads: the price follows the number of views.
(function () {
  var f = document.querySelector("[data-ad-book]");
  if (!f) return;
  var v = f.querySelector("[data-ad-views]"), out = f.querySelector("[data-ad-price]");
  var per = parseInt(f.getAttribute("data-per1000"), 10) || 0;
  function upd() {
    var n = parseInt(v.value, 10) || 0, c = Math.floor(n * per / 1000);
    var text;
    try { text = (c / 100).toLocaleString((document.documentElement.lang || "en") + "-u-nu-latn", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    catch (e) { text = (c / 100).toFixed(2); }
    out.textContent = text + " €";
  }
  v.addEventListener("input", upd);
  upd();
})();

// Android phones in the browser: once in a while a small card at the bottom offers the app from Google Play.
// Not inside the app, not where somebody only watches or downloads something, logs in or pays.
(function () {
  var ua = navigator.userAgent || "", key = "vidlify-app-card", day = 86400000;
  if (!/Android/i.test(ua) || !/Mobile/i.test(ua) || /VidlifyApp|; wv\)|bot|crawl|spider/i.test(ua)) return;
  if (window.top !== window.self || window.matchMedia("(display-mode: standalone)").matches) return;
  var path = location.pathname.replace(/^\/([a-z]{2}(-[a-z]{2})?|fil)(?=\/|$)/, "") || "/";
  if (/^\/(v|f|s|unlock|login|register|forgot|recovery|storage|checkout|admin|report|cancel|app)(\/|$)/.test(path)) return;
  var until = 0;
  try { until = parseInt(localStorage.getItem(key), 10) || 0; } catch (e) { return; }  // cannot remember a "no": do not ask
  if (until > Date.now()) return;
  function rest(days) { try { localStorage.setItem(key, String(Date.now() + days * day)); } catch (e) { /* storage blocked */ } }

  setTimeout(function () {
    var a = document.activeElement, fb = document.querySelector(".fb-card:not([hidden])");  // also the support card
    if (fb || document.querySelector("dialog[open]") || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
    var card = document.createElement("aside");
    card.className = "appcard";
    card.setAttribute("aria-label", tr("Vidlify for Android"));
    card.innerHTML = '<div class="appcard-top"><span class="appcard-logo" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">' +
      '<path d="M6 3.5v17a.5.5 0 0 0 .77.42l13.08-8.5a.5.5 0 0 0 0-.84L6.77 3.08A.5.5 0 0 0 6 3.5Z"/></svg></span>' +
      '<div><b></b><p></p></div></div><div class="appcard-row"><button type="button" class="btn btn-ghost"></button>' +
      '<a class="btn btn-primary" target="_blank" rel="noopener"></a></div>';
    card.querySelector("b").textContent = tr("Vidlify for Android");
    card.querySelector("p").textContent = tr("Share straight from your gallery, and uploads keep running in the background.");
    var no = card.querySelector("button"), yes = card.querySelector("a");
    no.textContent = tr("Not now");
    yes.textContent = tr("Get the free app");
    yes.href = "https://play.google.com/store/apps/details?id=to.vidlify.app";
    function close(days) { rest(days); card.remove(); document.documentElement.classList.remove("has-appcard"); }
    no.addEventListener("click", function () { close(30); });
    yes.addEventListener("click", function () { setTimeout(function () { close(180); }, 300); });
    document.body.appendChild(card);
    document.documentElement.classList.add("has-appcard");
    rest(3);  // seen but not answered: ask again in three days at the earliest
  }, 4000);
})();
