// vidlify e2e: file encryption, key vault, login key
(function () {
  "use strict";

  var TAG = 16;
  var subtle = window.crypto && window.crypto.subtle;
  var te = new TextEncoder();
  var td = new TextDecoder();
  var KEY_RE = /^[A-Za-z0-9_-]{22}$/;
  var STORE = "vidlify-keys";
  function tr(text) { return window.vidlifyTr ? window.vidlifyTr(text) : text; }

  function b64u(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function unb64u(text) {
    var s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function iv(index) {
    var v = new Uint8Array(12);
    new DataView(v.buffer).setUint32(8, index);
    return v;
  }
  function metaIv() {
    var v = new Uint8Array(12);
    v.fill(255);
    return v;
  }
  function aad(index, last) { return te.encode("ve1:" + index + ":" + (last ? 1 : 0)); }
  function keys() {
    try { return JSON.parse(localStorage.getItem(STORE) || "{}") || {}; } catch (e) { return {}; }
  }

  var E = {
    ok: !!subtle,
    TAG: TAG,
    newKey: function () { return crypto.getRandomValues(new Uint8Array(16)); },
    keyText: b64u,
    findKey: function (text) {
      var part = String(text || "").trim();
      if (part.indexOf("#") !== -1) part = part.slice(part.lastIndexOf("#") + 1);
      return KEY_RE.test(part) ? part : "";
    },
    importKey: function (raw) { return subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]); },
    importText: function (text) { return E.importKey(unb64u(text)); },
    plainChunk: function (chunk) { return chunk - TAG; },
    cipherSize: function (size, chunk) { return size + Math.ceil(size / (chunk - TAG)) * TAG; },
    encryptChunk: function (key, index, last, buf) {
      return subtle.encrypt({ name: "AES-GCM", iv: iv(index), additionalData: aad(index, last) }, key, buf);
    },
    decryptChunk: function (key, index, last, buf) {
      return subtle.decrypt({ name: "AES-GCM", iv: iv(index), additionalData: aad(index, last) }, key, buf);
    },
    encryptMeta: function (key, meta) {
      return subtle.encrypt({ name: "AES-GCM", iv: metaIv(), additionalData: te.encode("ve1:meta") }, key, te.encode(JSON.stringify(meta)))
        .then(function (buf) { return b64u(new Uint8Array(buf)); });
    },
    decryptMeta: function (key, text) {
      return subtle.decrypt({ name: "AES-GCM", iv: metaIv(), additionalData: te.encode("ve1:meta") }, key, unb64u(text))
        .then(function (buf) { return JSON.parse(td.decode(buf)); });
    },
    remember: function (id, keyText) {
      try { var k = keys(); k[id] = keyText; localStorage.setItem(STORE, JSON.stringify(k)); } catch (e) { /* private mode */ }
    },
    recall: function (id) { return keys()[id] || ""; }
  };
  window.VE2E = E;

  var VAULT = "vidlify-vault", PENDING = "vidlify-vault-pending", ITER = 600000;
  var userMeta = document.querySelector('meta[name="vidlify-user"]');
  var uid = userMeta ? userMeta.content : "";
  var csrfMeta = document.querySelector('meta[name="csrf-token"]');
  var csrf = csrfMeta ? csrfMeta.content : "";
  var vaultMaster = null;
  var vaultState = { on: false, stale: false };

  function ls(name, value) {
    try {
      if (value === undefined) return localStorage.getItem(name);
      if (value === null) localStorage.removeItem(name); else localStorage.setItem(name, value);
    } catch (e) { return null; }
    return null;
  }
  function ss(name, value) {
    try {
      if (value === undefined) return sessionStorage.getItem(name);
      if (value === null) sessionStorage.removeItem(name); else sessionStorage.setItem(name, value);
    } catch (e) { return null; }
    return null;
  }
  function deriveKek(name, password) {
    var salt = te.encode("vidlify-vault-v1:" + String(name || "").trim().toLowerCase());
    return subtle.importKey("raw", te.encode(password), "PBKDF2", false, ["deriveBits"]).then(function (base) {
      return subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: ITER }, base, 256);
    }).then(function (bits) { return b64u(new Uint8Array(bits)); });
  }
  function aesKey(text) { return subtle.importKey("raw", unb64u(text), "AES-GCM", false, ["encrypt", "decrypt"]); }
  function seal(key, bytes, label) {
    var nonce = crypto.getRandomValues(new Uint8Array(12));
    return subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: te.encode(label) }, key, bytes).then(function (buf) {
      var out = new Uint8Array(12 + buf.byteLength);
      out.set(nonce, 0); out.set(new Uint8Array(buf), 12);
      return b64u(out);
    });
  }
  function vopen(key, text, label) {
    var all = unb64u(text);
    return subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12), additionalData: te.encode(label) }, key, all.slice(12))
      .then(function (buf) { return new Uint8Array(buf); });
  }
  function activeKek() {
    try { var v = JSON.parse(ls(VAULT) || "null"); return v && v.u === uid && v.k ? v.k : ""; } catch (e) { return ""; }
  }
  function api(method, body) {
    return fetch("/api/vault", {
      method: method, credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf, "X-Requested-With": "XMLHttpRequest" },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { return r.json().then(function (j) { j.status = r.status; return j; }); });
  }

  if (subtle) {
    var pend = ss(PENDING);
    if (pend && uid) {
      try { pend = JSON.parse(pend); } catch (e) { pend = null; }
      if (pend && pend.k && userMeta.dataset.passwordOk === "1") {
        ls(VAULT, JSON.stringify({ u: uid, k: pend.k }));
      }
    }
    ss(PENDING, null);
    if (!uid || (ls(VAULT) && !activeKek())) ls(VAULT, null);
  }

  var syncing = null;
  function vaultSync(tries) {
    var kekText = activeKek();
    if (!E.ok || !uid || !kekText) return Promise.resolve(false);
    tries = tries || 0;
    return Promise.all([aesKey(kekText), api("GET")]).then(function (r) {
      var kek = r[0], res = r[1];
      if (!res.ok) return false;
      var local = keys();
      if (!res.vault) {
        var raw = crypto.getRandomValues(new Uint8Array(32));
        return Promise.all([aesKey(b64u(raw)), seal(kek, raw, "vv1:wrap")]).then(function (p) {
          vaultMaster = p[0];
          return seal(vaultMaster, te.encode(JSON.stringify(local)), "vv1:data").then(function (data) {
            return api("PUT", { wrap: p[1], data: data, ver: 0 });
          });
        }).then(function (put) {
          if (put.status === 409 && tries < 2) return vaultSync(tries + 1);
          vaultState.on = !!put.ok;
          return !!put.ok;
        });
      }
      return vopen(kek, res.vault.wrap, "vv1:wrap").then(function (raw) {
        return aesKey(b64u(raw));
      }, function () {
        ls(VAULT, null); vaultState.stale = true;
        throw "stale";
      }).then(function (master) {
        vaultMaster = master;
        return vopen(master, res.vault.data, "vv1:data");
      }).then(function (plain) {
        var remote = JSON.parse(td.decode(plain)) || {};
        var merged = {}, changed = false, id;
        for (id in remote) if (KEY_RE.test(remote[id])) merged[id] = remote[id];
        var local = keys();
        for (id in local) if (KEY_RE.test(local[id]) && merged[id] !== local[id]) { merged[id] = local[id]; changed = true; }
        try { localStorage.setItem(STORE, JSON.stringify(merged)); } catch (e) { /* private mode */ }
        vaultState.on = true;
        if (!changed) return true;
        return seal(vaultMaster, te.encode(JSON.stringify(merged)), "vv1:data").then(function (data) {
          return api("PUT", { wrap: res.vault.wrap, data: data, ver: res.vault.ver });
        }).then(function (put) {
          if (put.status === 409 && tries < 2) return vaultSync(tries + 1);
          return !!put.ok;
        });
      });
    }).catch(function () { return false; });
  }
  E.vaultSync = function () {
    if (!syncing) syncing = vaultSync().then(function (v) { syncing = null; return v; });
    return syncing;
  };
  E.vaultState = vaultState;
  var pushTimer = null;
  var rememberLocal = E.remember;
  E.remember = function (id, keyText) {
    rememberLocal(id, keyText);
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { E.vaultSync(); }, 800);
  };
  E.ready = uid && activeKek()
    ? Promise.race([E.vaultSync(), new Promise(function (res) { setTimeout(res, 6000); })])
    : Promise.resolve(false);

  function loginKey(kekText) {
    return subtle.importKey("raw", unb64u(kekText), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
      .then(function (k) { return subtle.sign("HMAC", k, te.encode("vidlify-auth-v1")); })
      .then(function (sig) { return "va1." + b64u(new Uint8Array(sig)); });
  }
  E.passwordKeys = function (name, password) {
    return deriveKek(name, password).then(function (kek) {
      return loginKey(kek).then(function (auth) { return { kek: kek, auth: auth }; });
    });
  };
  E.needsLegacy = function (name) {
    if (uid && userMeta.dataset.pwScheme) return Promise.resolve(userMeta.dataset.pwScheme === "0");
    return fetch("/api/pw-scheme", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf, "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify({ username: name })
    }).then(function (r) { return r.json(); }).then(function (j) { return !!j.legacy; }, function () { return false; });
  };
  function hidden(form, name, value) {
    var el = form.querySelector('input[type="hidden"][name="' + name + '"]');
    if (!el) { el = document.createElement("input"); el.type = "hidden"; el.name = name; el.setAttribute("data-pw-added", ""); form.appendChild(el); }
    el.value = value;
  }
  function restoreForm(form) {
    Array.prototype.forEach.call(form.querySelectorAll("[data-pw-added]"), function (el) { el.parentNode.removeChild(el); });
    Array.prototype.forEach.call(form.querySelectorAll("[data-pw-name]"), function (el) { el.name = el.getAttribute("data-pw-name"); el.removeAttribute("data-pw-name"); });
    delete form.dataset.pwDone;
  }
  window.addEventListener("pageshow", function (ev) {
    if (ev.persisted) Array.prototype.forEach.call(document.querySelectorAll("form[data-pw]"), restoreForm);
  });
  if (subtle) document.addEventListener("submit", function (e) {
    var form = e.target;
    var mode = form && form.dataset && form.dataset.pw;
    if (!mode || form.dataset.pwDone === "1") return;
    var fields = Array.prototype.filter.call(form.querySelectorAll('input[type="password"][name]'), function (el) { return el.value; });
    if (!fields.length) return;
    var nameEl = form.querySelector('[name="login"], [name="username"]');
    var name = String((nameEl && nameEl.value) || form.dataset.user || (userMeta && userMeta.dataset.name) || "").trim().toLowerCase();
    var isNew = function (el) { return (mode === "new" || mode === "rewrap") && el.name !== "current"; };
    for (var i = 0; i < fields.length; i++) {
      if (isNew(fields[i]) && fields[i].value.length < 8) {
        fields[i].setCustomValidity(tr("The password must be at least 8 characters long."));
        fields[i].reportValidity();
        var f = fields[i];
        f.addEventListener("input", function () { f.setCustomValidity(""); }, { once: true });
        e.preventDefault();
        return;
      }
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    var btn = form.querySelector("button[type=submit]");
    if (btn) btn.disabled = true;
    var keys = {};
    var work = Promise.all(fields.map(function (el) {
      return E.passwordKeys(name, el.value).then(function (k) { keys[el.name] = k; });
    })).then(function () {
      var checks = fields.filter(function (el) { return !isNew(el); });
      return checks.length ? E.needsLegacy(name) : false;
    }).then(function (legacy) {
      fields.forEach(function (el) {
        hidden(form, el.name, keys[el.name].auth);
        if (legacy && !isNew(el)) hidden(form, el.name + "_legacy", el.value);
      });
      if (mode === "login" && keys.password) ss(PENDING, JSON.stringify({ k: keys.password.kek }));
      if ((mode === "new" || mode === "rewrap") && keys.password) ss(PENDING, JSON.stringify({ k: keys.password.kek }));
      if (mode !== "rewrap" || !keys.current || !keys.password) return;
      return api("GET").then(function (res) {
        if (!res.ok || !res.vault) return;
        return aesKey(keys.current.kek).then(function (oldKek) {
          return vopen(oldKek, res.vault.wrap, "vv1:wrap");
        }).then(function (raw) {
          return aesKey(keys.password.kek).then(function (newKek) { return seal(newKek, raw, "vv1:wrap"); });
        }).then(function (wrap) {
          hidden(form, "vault_wrap", wrap);
          hidden(form, "vault_ver", res.vault.ver);
        }, function () { /* wrong current password: the server says so */ });
      });
    });
    work.then(function () {
      fields.forEach(function (el) { el.setAttribute("data-pw-name", el.name); el.removeAttribute("name"); });
      form.dataset.pwDone = "1";
      if (btn) btn.disabled = false;
      if (form.requestSubmit) form.requestSubmit(); else form.submit();
    }, function () {
      if (btn) btn.disabled = false;
      restoreForm(form);
    });
  }, true);

  var vbox = document.getElementById("vault-box");
  if (vbox && E.ok && uid) {
    var vstate = document.getElementById("vault-state");
    var vform = document.getElementById("vault-form");
    var showState = function () {
      var on = !!activeKek();
      vform.classList.toggle("hidden", on);
      vstate.textContent = tr(on
        ? "On in this browser. The keys of your encrypted files are saved in your account, locked with your password, and come back on every device where you log in."
        : (vaultState.stale
          ? "Your password was changed on another device. Enter your current password to open your saved keys here."
          : "Enter your password once to save the keys of your encrypted files in your account and get them on every device."));
    };
    E.ready.then(showState);
    vform.addEventListener("submit", function (e) {
      e.preventDefault();
      var pw = vform.querySelector('input[type="password"]').value;
      var btn = vform.querySelector("button");
      btn.disabled = true;
      var keys, legacy;
      Promise.all([E.passwordKeys(vbox.dataset.name, pw), E.needsLegacy(vbox.dataset.name)]).then(function (r) {
        keys = r[0]; legacy = r[1];
        return fetch("/api/vault/check", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf, "X-Requested-With": "XMLHttpRequest" },
        body: JSON.stringify({ password: keys.auth, password_legacy: legacy ? pw : "" })
        });
      }).then(function (r) { return r.json(); }).then(function (res) {
        if (!res.ok) throw new Error(res.error || "The password is not right.");
        return keys.kek;
      }).then(function (text) {
        ls(VAULT, JSON.stringify({ u: uid, k: text }));
        vaultState.stale = false;
        return E.vaultSync();
      }).then(function () {
        vform.reset(); showState();
      }).catch(function (err) {
        vstate.textContent = tr((err && err.message) || "Something went wrong. Please try again.");
      }).then(function () { btn.disabled = false; });
    });
  }

  function fmtSize(bytes) {
    if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(2) + " GB";
    if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + " MB";
    if (bytes >= 1024) return Math.round(bytes / 1024) + " KB";
    return bytes + " B";
  }
  function cleanName(name) {
    return String(name || "file").replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, "_").slice(0, 200) || "file";
  }

  var box = document.getElementById("enc-file");
  if (box) {
    var id = box.dataset.id;
    var total = parseInt(box.dataset.size, 10);
    var chunk = parseInt(box.dataset.chunk, 10);
    var count = Math.max(1, Math.ceil(total / chunk));
    var nameEl = document.getElementById("enc-name");
    var infoEl = document.getElementById("enc-info");
    var stateEl = document.getElementById("enc-state");
    var keyForm = document.getElementById("enc-key-form");
    var dlBtn = document.getElementById("enc-download");
    var bar = document.getElementById("enc-bar");
    var preview = document.getElementById("enc-preview");
    var shareInput = document.getElementById("enc-link");
    var busy = false;
    var current = null;

    var say = function (text, bad) {
      stateEl.textContent = tr(text);
      stateEl.classList.toggle("error-text", !!bad);
    };
    var progress = function (frac) {
      bar.parentNode.classList.toggle("hidden", frac === null);
      if (frac !== null) bar.style.width = Math.round(frac * 100) + "%";
    };

    var fetchChunk = function (i, tries) {
      var start = i * chunk;
      var end = Math.min(total, start + chunk) - 1;
      return fetch(box.dataset.url, { headers: { Range: "bytes=" + start + "-" + end }, credentials: "same-origin" })
        .then(function (r) {
          if (r.status !== 206 && !(r.status === 200 && count === 1)) throw new Error("The server did not send this part (" + r.status + ").");
          return r.arrayBuffer();
        })
        .then(function (buf) {
          if (buf.byteLength !== end - start + 1) throw new Error("The download was cut off.");
          return buf;
        })
        .catch(function (err) {
          if ((tries || 0) >= 3) throw err;
          return new Promise(function (res) { setTimeout(res, 800 * ((tries || 0) + 1)); })
            .then(function () { return fetchChunk(i, (tries || 0) + 1); });
        });
    };

    var decryptAll = function (key, write) {
      var i = 0;
      var step = function () {
        if (i >= count) return Promise.resolve();
        var index = i++;
        return fetchChunk(index)
          .then(function (buf) {
            return E.decryptChunk(key, index, index === count - 1, buf).catch(function () {
              throw new Error("This part could not be decrypted. The key is wrong or the file is damaged.");
            });
          })
          .then(function (plain) { return write(plain); })
          .then(function () { progress(i / count); return step(); });
      };
      progress(0);
      return step();
    };

    var showPreview = function () {
      var m = current.meta;
      if (!/^image\/(png|jpeg|gif|webp|avif)$/.test(m.t || "") || m.s > 15 * 1048576) return;
      var parts = [];
      decryptAll(current.key, function (plain) { parts.push(plain); }).then(function () {
        var img = document.createElement("img");
        img.alt = "";
        img.src = URL.createObjectURL(new Blob(parts, { type: m.t }));
        preview.textContent = "";
        preview.appendChild(img);
        preview.classList.add("has-image");
        progress(null);
      }).catch(function () { progress(null); });
    };

    var playKind = function (mime) {
      var m = /^(video|audio)\//.exec(mime || "");
      if (!m) return "";
      var probe = document.createElement(m[1]);
      return probe.canPlayType && probe.canPlayType(mime) ? m[1] : "";
    };
    var mountPlayer = function (kind, build) {
      preview.textContent = "";
      preview.classList.remove("file-preview-icon");
      preview.classList.add(kind === "audio" ? "file-preview-audio" : "file-preview-player");
      build(preview);
    };
    var startPlayer = function () {
      var m = current.meta;
      var kind = playKind(m.t);
      if (!kind) return false;
      var sw = "serviceWorker" in navigator && window.ReadableStream;
      if (!sw) {
        if ((m.s || 0) > 300 * 1048576) return false;
        var parts = [];
        say("Decrypting for playback");
        decryptAll(current.key, function (plain) { parts.push(plain); }).then(function () {
          progress(null);
          var src = URL.createObjectURL(new Blob(parts, { type: m.t }));
          mountPlayer(kind, function (box2) {
            var vp = document.createElement("div");
            vp.className = "vp" + (kind === "audio" ? " vp-audio" : "");
            vp.setAttribute("data-vp", "");
            vp.dataset.brand = box.dataset.site;
            vp.dataset.id = id;
            var media = document.createElement(kind);
            media.setAttribute("playsinline", "");
            media.preload = "metadata";
            media.dataset.src = src;
            vp.appendChild(media);
            box2.appendChild(vp);
            var s = document.createElement("script");
            s.src = box.dataset.playerJs;
            document.body.appendChild(s);
          });
          say("Extra security: decrypted in your browser. We cannot read this file.");
        }).catch(function () { progress(null); });
        return true;
      }
      var token = E.keyText(crypto.getRandomValues(new Uint8Array(12)));
      var msg = { type: "e2e-play", token: token, keyText: current.text, url: box.dataset.url, total: total,
                  chunk: chunk, size: m.s, mime: m.t };
      var activate = function (reg) {
        var w = reg.active || reg.waiting || reg.installing;
        if (!w) throw new Error("no worker");
        if (w.state === "activated") return w;
        return new Promise(function (res, rej) {
          var timer = setTimeout(function () { rej(new Error("worker timeout")); }, 8000);
          w.addEventListener("statechange", function () {
            if (w.state === "activated") { clearTimeout(timer); res(w); }
            else if (w.state === "redundant") { clearTimeout(timer); rej(new Error("worker failed")); }
          });
        });
      };
      navigator.serviceWorker.register("/e2e-sw.js", { scope: "/e2e-play/" }).then(activate).then(function (w) {
        return new Promise(function (res) {
          var ch = new MessageChannel();
          var timer = setTimeout(res, 3000);
          ch.port1.onmessage = function () { clearTimeout(timer); res(); };
          w.postMessage(msg, [ch.port2]);
          setInterval(function () { try { w.postMessage(msg); } catch (e) { /* worker replaced */ } }, 5000);
        });
      }).then(function () {
        mountPlayer(kind, function (box2) {
          var frame = document.createElement("iframe");
          frame.className = "e2e-player-frame" + (kind === "audio" ? " is-audio" : "");
          frame.title = tr("Player");
          frame.allow = "autoplay; fullscreen; picture-in-picture";
          frame.setAttribute("allowfullscreen", "");
          frame.src = "/e2e-play/" + token + "/?id=" + encodeURIComponent(id) + (kind === "audio" ? "&a=1" : "");
          box2.appendChild(frame);
        });
      }).catch(function () { showPreview(); });
      return true;
    };

    var unlock = function (text, fromUser) {
      return E.importText(text).then(function (key) {
        return E.decryptMeta(key, box.dataset.meta).then(function (meta) {
          current = { text: text, key: key, meta: meta };
          nameEl.textContent = meta.n || tr("file");
          document.title = (meta.n || tr("file")) + " · " + box.dataset.site;
          infoEl.textContent = fmtSize(meta.s || 0) + (meta.t ? ", " + meta.t : "");
          keyForm.classList.add("hidden");
          dlBtn.classList.remove("hidden");
          dlBtn.disabled = false;
          say("Extra security: decrypted in your browser. We cannot read this file.");
          var link = box.dataset.page + "#" + text;
          if (shareInput) { shareInput.value = link; shareInput.closest(".panel").classList.remove("hidden"); }
          Array.prototype.forEach.call(document.querySelectorAll("[data-enc-report]"), function (a) { a.href = a.href.split("#")[0] + "#" + text; });
          Array.prototype.forEach.call(box.querySelectorAll("[data-copy-text]"), function (b) { b.setAttribute("data-copy-text", link); });
          if (box.dataset.manage === "1") E.remember(id, text);
          if (location.hash.slice(1) !== text && fromUser) history.replaceState(null, "", "#" + text);
          if (!startPlayer()) showPreview();
        });
      }).catch(function () {
        current = null;
        keyForm.classList.remove("hidden");
        dlBtn.classList.add("hidden");
        say(fromUser ? "This key does not fit this file." : "The key in this link does not fit this file.", true);
      });
    };

    var memorySink = function (name) {
      var parts = [];
      return {
        write: function (buf) { parts.push(buf); },
        close: function () {
          var a = document.createElement("a");
          var url = URL.createObjectURL(new Blob(parts, { type: "application/octet-stream" }));
          a.href = url;
          a.download = name;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
        },
        abort: function () { parts = []; }
      };
    };

    var workerSink = function (name, size) {
      if (!("serviceWorker" in navigator) || !window.ReadableStream || !window.MessageChannel) return Promise.reject(new Error("no worker"));
      var activated = function (reg) {
        var sw = reg.active || reg.waiting || reg.installing;
        if (!sw) throw new Error("no worker");
        if (sw.state === "activated") return sw;
        return new Promise(function (res, rej) {
          var timer = setTimeout(function () { rej(new Error("worker timeout")); }, 8000);
          sw.addEventListener("statechange", function () {
            if (sw.state === "activated") { clearTimeout(timer); res(sw); }
            else if (sw.state === "redundant") { clearTimeout(timer); rej(new Error("worker failed")); }
          });
        });
      };
      return navigator.serviceWorker.register("/e2e-sw.js", { scope: "/e2e-dl/" }).then(activated).then(function (sw) {
        var path = "/e2e-dl/" + E.keyText(crypto.getRandomValues(new Uint8Array(12))) + "/" + encodeURIComponent(name);
        var ch = new MessageChannel();
        var credits = 0, waiter = null, stopped = false, frame = null, ping = null;
        var stopErr = function () { var e = new Error("The download was stopped."); e.name = "AbortError"; return e; };
        var tidy = function () {
          clearInterval(ping);
          setTimeout(function () { if (frame) frame.remove(); }, 30000);
        };
        var sink = {
          write: function (buf) {
            if (stopped) return Promise.reject(stopErr());
            var send = function () { credits--; ch.port1.postMessage({ chunk: buf }, [buf]); };
            if (credits > 0) { send(); return Promise.resolve(); }
            return new Promise(function (res, rej) { waiter = { go: function () { send(); res(); }, stop: rej }; });
          },
          close: function () { ch.port1.postMessage({ done: true }); tidy(); },
          abort: function () { if (!stopped) ch.port1.postMessage({ abort: true }); tidy(); }
        };
        return new Promise(function (res, rej) {
          var timer = setTimeout(function () { rej(new Error("worker timeout")); }, 10000);
          ch.port1.onmessage = function (ev) {
            var m = ev.data || {};
            if (m.ready) {
              frame = document.createElement("iframe");
              frame.hidden = true;
              frame.src = path;
              document.body.appendChild(frame);
            } else if (m.started) {
              clearTimeout(timer);
              ping = setInterval(function () { sw.postMessage({ ping: true }); }, 10000);
              res(sink);
            } else if (m.pull) {
              credits++;
              if (waiter) { var w = waiter; waiter = null; w.go(); }
            } else if (m.cancel) {
              stopped = true;
              if (waiter) { var x = waiter; waiter = null; x.stop(stopErr()); }
            }
          };
          sw.postMessage({ type: "e2e-download", path: path, name: name, size: size }, [ch.port2]);
        });
      });
    };

    var pickerSink = function (name) {
      return window.showSaveFilePicker({ suggestedName: name }).then(function (handle) { return handle.createWritable(); }).then(function (out) {
        return { write: function (buf) { return out.write(buf); }, close: function () { return out.close(); }, abort: function () { return out.abort().catch(function () {}); } };
      });
    };

    var openSink = function (name, size) {
      var streamFrom = parseInt(box.dataset.streamFrom || "", 10) || 256 * 1048576;
      if (total <= streamFrom) return Promise.resolve(memorySink(name));
      return workerSink(name, size).catch(function () {
        if (window.showSaveFilePicker) return pickerSink(name);
        return memorySink(name);
      });
    };

    var download = function () {
      if (busy || !current) return;
      var name = cleanName(current.meta.n);
      var idle = "Extra security: decrypted in your browser. We cannot read this file.";
      busy = true;
      dlBtn.disabled = true;
      say("Downloading and decrypting");
      openSink(name, current.meta.s || 0).then(function (sink) {
        return decryptAll(current.key, function (plain) { return sink.write(plain); })
          .then(function () { return sink.close(); }, function (err) { sink.abort(); throw err; });
      }).then(function () {
        busy = false; dlBtn.disabled = false; progress(null);
        say("Saved as “" + name + "”.");
      }, function (err) {
        busy = false; dlBtn.disabled = false; progress(null);
        if (err && err.name === "AbortError") { say(idle); return; }
        say((err && err.message) || "The download failed.", true);
      });
    };

    dlBtn.addEventListener("click", download);
    keyForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = E.findKey(keyForm.querySelector("input").value);
      if (!text) { say("That does not look like a key. Paste the whole link or the part after the #.", true); return; }
      unlock(text, true);
    });

    if (!E.ok) {
      say("This browser cannot decrypt files here. Open the link over https in a current browser.", true);
    } else {
      var inLink = E.findKey(location.hash);
      (inLink ? Promise.resolve() : E.ready).then(function () {
        var first = inLink || E.recall(id);
        if (first) unlock(first, false);
        else { keyForm.classList.remove("hidden"); say("This file has extra security. The key is missing from the link."); }
      });
    }
  }

  if (E.ok) E.ready.then(function () {
    Array.prototype.forEach.call(document.querySelectorAll("[data-enc-row]"), function (row) {
      var text = E.recall(row.dataset.encRow);
      var hint = row.querySelector("[data-enc-hint]");
      if (!text) { if (hint) hint.textContent = tr("The key is not saved in this browser, use the link you copied after the upload"); return; }
      E.importText(text).then(function (key) { return E.decryptMeta(key, row.dataset.encMeta); }).then(function (meta) {
        var title = row.querySelector("[data-enc-title]");
        var placeholder = title && title.textContent.trim();
        if (title && (placeholder === "Encrypted file" || placeholder === tr("Encrypted file"))) title.textContent = meta.n || placeholder;
        if (hint) hint.textContent = meta.t ? meta.t + "," : "";
        Array.prototype.forEach.call(row.querySelectorAll("a[data-enc-link]"), function (a) { a.href = a.href.split("#")[0] + "#" + text; });
        Array.prototype.forEach.call(row.querySelectorAll("[data-copy-text]"), function (b) {
          b.setAttribute("data-copy-text", b.getAttribute("data-copy-text").split("#")[0] + "#" + text);
        });
      }).catch(function () { /* key does not fit, leave the row as it is */ });
    });
  });

  var details = document.querySelector('form textarea[name="details"]');
  var reportKey = E.findKey(location.hash);
  if (details && reportKey && /\/report\//.test(location.pathname)) {
    var keyLine = "\n\nKey for this file: " + reportKey;
    var optIn = document.createElement("label");
    optIn.className = "check";
    var tick = document.createElement("input");
    tick.type = "checkbox";
    tick.name = "send_key";
    tick.value = "1";
    tick.checked = details.value.indexOf(keyLine) !== -1;
    var tickText = document.createElement("span");
    tickText.textContent = tr("Send the key from my link along with the report, so the content can be checked. Without the key, nobody can open this file.");
    optIn.appendChild(tick);
    optIn.appendChild(tickText);
    details.parentNode.parentNode.insertBefore(optIn, details.parentNode.nextSibling);
    details.form.addEventListener("submit", function () {
      details.value = details.value.split(keyLine).join("");
      if (tick.checked) details.value += keyLine;
    });
  }
})();
