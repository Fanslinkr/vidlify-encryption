// vidlify e2e: file encryption, key vault, login key
(function () {
  "use strict";

  var TAG = 16;
  var subtle = window.crypto && window.crypto.subtle;
  var te = new TextEncoder();
  var td = new TextDecoder();
  var KEY_RE = /^[A-Za-z0-9_-]{22}$/;
  /* Key lists in the local storage of this browser. Every key is filed under its account the moment it is saved:
       vidlify-keys            keys of uploads made without an account
       vidlify-keys:<id>       account <id> while it is logged in here: copy of its vault plus its new keys
       vidlify-keys-new:<id>   keys of account <id> that are not saved in its vault yet. They wait here until
                               that account is logged in again. No other account reads, merges or removes them.
       vidlify-keys-unclaimed  keys from the shared list of older versions that belong to some other account.
                               Nobody reads them, the server tells each account which of them are its own. */
  var GUEST = "vidlify-keys", ACCT = "vidlify-keys:", FRESH = "vidlify-keys-new:", HOLD = "vidlify-keys-unclaimed";
  /* two markers without keys in them. Their names do not start with "vidlify-keys", so "does this browser hold
     any key" is simply: is there an entry whose name starts with "vidlify-keys" */
  var HOLD_SEEN = "vidlify-keylist-seen", SORTED = "vidlify-keylist-sorted", ASKED = "vidlify-keylist-asked";
  var userMeta = document.querySelector('meta[name="vidlify-user"]');
  var uid = userMeta ? userMeta.content : "";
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
  function ls(name, value) {
    try {
      if (value === undefined) return localStorage.getItem(name);
      if (value === null) localStorage.removeItem(name); else localStorage.setItem(name, value);
    } catch (e) { return null; }
    return null;
  }
  function readMap(name) {
    try {
      var v = JSON.parse(localStorage.getItem(name) || "{}");
      return v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch (e) { return {}; }
  }
  function writeMap(name, map) {
    try {
      if (map && Object.keys(map).length) localStorage.setItem(name, JSON.stringify(map));
      else localStorage.removeItem(name);
    } catch (e) { /* private mode */ }
  }
  function addTo(name, more) {
    var map = readMap(name), id, n = 0;
    for (id in more) if (map[id] !== more[id]) { map[id] = more[id]; n++; }
    if (n) writeMap(name, map);
  }
  function pick(name, id) {
    var map = readMap(name);
    return Object.prototype.hasOwnProperty.call(map, id) && typeof map[id] === "string" ? map[id] : "";
  }
  function storeNames(prefix) {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(prefix) === 0) out.push(k);
      }
    } catch (e) { /* storage blocked */ }
    return out;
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
    /* Only for keys that belong to whoever uses this page: an upload it just made, a file or folder of its own.
       Logged in, the key goes to that account's lists and nowhere else. */
    remember: function (id, keyText) {
      var one = {};
      one[id] = keyText;
      if (!uid) { addTo(GUEST, one); return; }
      if (pick(ACCT + uid, id) === keyText && !pick(FRESH + uid, id)) return; /* already saved in the account */
      addTo(FRESH + uid, one);
      addTo(ACCT + uid, one);
      clearTimeout(pushTimer);
      pushTimer = setTimeout(function () { E.vaultSync(); }, 800);
    },
    /* Own lists first. The list of uploads without an account is the same for everybody on this browser. Logged
       in, it is only read once it holds nothing of an older version that could belong to another account. */
    recall: function (id) {
      var text = uid ? pick(ACCT + uid, id) || pick(FRESH + uid, id) : "";
      return text || (!uid || ls(SORTED) ? pick(GUEST, id) : "");
    }
  };
  window.VE2E = E;

  var VAULT = "vidlify-vault", PENDING = "vidlify-vault-pending", ITER = 600000;
  var csrfMeta = document.querySelector('meta[name="csrf-token"]');
  var csrf = csrfMeta ? csrfMeta.content : "";
  var vaultMaster = null;
  var vaultState = { on: false, stale: false };
  var pushTimer = null;

  /* Lists of older versions: one "vidlify-keys" for everybody who used this browser, later with the account it
     was last synced for (owner) and a marker for keys that were not saved in that account yet (dirty). */
  (function () {
    var OLD_OWNER = "vidlify-keys-owner", OLD_DIRTY = "vidlify-keys-dirty";
    /* That list can also hold keys of guests or other accounts of this browser, so it is not moved into the
       owner's lists as a whole: it stays where it is and sortOldKeys asks the server which keys belong to
       the account that logs in (only those go to its vault, the others stay apart). */
    if (ls(OLD_OWNER)) ls(SORTED, null);
    ls(OLD_OWNER, null);
    ls(OLD_DIRTY, null);
    /* A list without owner can hold keys of accounts. sortOldKeys asks the server at the next login. */
    if (!ls(SORTED) && !Object.keys(readMap(GUEST)).length) ls(SORTED, "1");
    /* The working list of an account only stays while that account is logged in. Its keys are saved in its
       vault, the ones that are not wait in its own "not saved yet" list. */
    storeNames(ACCT).forEach(function (name) { if (!uid || name !== ACCT + uid) ls(name, null); });
  })();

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
  /* The browser keeps only the vault master key (never the key from the password: that one would allow a login) */
  function storedVault() {
    try { var v = JSON.parse(ls(VAULT) || "null"); return v && v.u === uid ? v : null; } catch (e) { return null; }
  }
  function activeMaster() {
    var v = storedVault();
    return v && v.m && !v.k ? v.m : "";
  }
  function keepMaster(raw) { ls(VAULT, JSON.stringify({ u: uid, m: b64u(raw) })); }
  function api(method, body) {
    return fetch("/api/vault", {
      method: method, credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf, "X-Requested-With": "XMLHttpRequest" },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { return r.json().then(function (j) { j.status = r.status; return j; }); });
  }

  /* Opens the vault with a password key held in memory (or makes a new one) and returns the master key bytes.
     Rejects with "stale" when the wrap does not fit this password key. */
  function openWithKek(kekText, tries) {
    tries = tries || 0;
    return Promise.all([aesKey(kekText), api("GET")]).then(function (r) {
      var kek = r[0], res = r[1];
      if (!res.ok) throw "offline";
      if (res.vault) {
        return vopen(kek, res.vault.wrap, "vv1:wrap").then(null, function () { throw "stale"; });
      }
      var raw = crypto.getRandomValues(new Uint8Array(32));
      return Promise.all([aesKey(b64u(raw)), seal(kek, raw, "vv1:wrap")]).then(function (p) {
        /* starts empty, vaultSync adds the keys of this browser that belong to this account */
        return seal(p[0], te.encode("{}"), "vv1:data").then(function (data) {
          return api("PUT", { wrap: p[1], data: data, ver: 0 });
        });
      }).then(function (put) {
        if (put.status === 409 && tries < 2) return openWithKek(kekText, tries + 1);
        if (!put.ok) throw "offline";
        return raw;
      });
    });
  }

  var boot = Promise.resolve();
  if (subtle) {
    var pend = ss(PENDING), pendKek = "";
    ss(PENDING, null);
    if (pend && uid) {
      try { pend = JSON.parse(pend); } catch (e) { pend = null; }
      if (pend && pend.k && userMeta.dataset.passwordOk === "1") pendKek = pend.k;
    }
    pend = null;
    var old = uid ? storedVault() : null;
    var oldKek = old && old.k ? old.k : "";
    if (oldKek) ls(VAULT, null); /* old format with the password key: never keep it */
    if (!uid || (ls(VAULT) && !activeMaster())) ls(VAULT, null);
    var useKek = pendKek || oldKek;
    pendKek = oldKek = "";
    if (useKek && uid) {
      boot = openWithKek(useKek).then(function (raw) {
        keepMaster(raw);
        vaultState.stale = false;
      }, function (err) {
        /* a master that is already stored stays, vaultSync checks it */
        if (err === "stale" && !activeMaster()) vaultState.stale = true;
      });
      useKek = "";
    }
  }

  function postJson(url, body) {
    return fetch(url, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf, "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); });
  }
  /* Keys an older version left in the shared list, or that were set aside here before: the server says which
     belong to the account that is logged in now ("mine") and which to uploads without an account ("guest").
     Mine move to this account's lists, guest keys stay in the shared list, the rest is set aside for its owner. */
  function sortOldKeys() {
    if (!uid) { ss(ASKED, null); return Promise.resolve(); }
    /* An upload without an account moves into the account at the sign-up or login. Its key has to follow, so
       keys in the shared list are looked up again once per login and whenever the list has changed. */
    var names = uid + ":" + Object.keys(readMap(GUEST)).sort().join(","), waiting = names !== uid + ":" && ss(ASKED) !== names;
    var fromGuest = !ls(SORTED) || waiting, seen = ls(HOLD_SEEN) || ",";
    var fromHold = seen.indexOf("," + uid + ",") === -1;
    var guest = fromGuest ? readMap(GUEST) : {}, hold = fromHold ? readMap(HOLD) : {};
    var pool = {}, id;
    for (id in guest) pool[id] = guest[id];
    for (id in hold) pool[id] = hold[id];
    var ids = Object.keys(pool).slice(0, 2000);
    if (!ids.length) { if (fromGuest) ls(SORTED, "1"); return Promise.resolve(); }
    return postJson("/api/vault/owned", { ids: ids }).then(function (res) {
      if (!res || !res.ok) return;
      var mine = {}, isGuest = {}, own = {}, rest = {}, more = false;
      (res.mine || []).forEach(function (x) { mine[x] = true; });
      (res.guest || []).forEach(function (x) { isGuest[x] = true; });
      var g = readMap(GUEST), h = readMap(HOLD);
      ids.forEach(function (x) {
        delete h[x];
        if (mine[x] === true) { own[x] = pool[x]; delete g[x]; }
        else if (isGuest[x] === true) g[x] = pool[x];
        else { rest[x] = pool[x]; delete g[x]; if (!Object.prototype.hasOwnProperty.call(hold, x)) more = true; }
      });
      /* first to the lists of this account, then out of the shared ones */
      addTo(FRESH + uid, own);
      addTo(ACCT + uid, own);
      for (id in rest) h[id] = rest[id];
      writeMap(HOLD, h);
      writeMap(GUEST, g);
      ss(ASKED, uid + ":" + Object.keys(g).sort().join(","));
      if (Object.keys(pool).length <= ids.length) ls(SORTED, "1");
      /* other accounts look again only when something new was set aside */
      ls(HOLD_SEEN, more ? "," + uid + "," : (fromHold ? seen + uid + "," : seen));
    }).catch(function () { /* next page load tries again */ });
  }

  /* The part after the # that the page for one-time codes kept while the visitor logged in or signed up */
  E.keptHash = function () {
    var name = "vidlify-link-key:" + location.pathname, value = ss(name) || "";
    if (value) ss(name, null);
    return value;
  };

  var syncing = null;
  function vaultStale() {
    /* this account's keys have no vault behind them any more, so they wait in its "not saved yet" list */
    addTo(FRESH + uid, readMap(ACCT + uid));
    ls(VAULT, null); vaultMaster = null; vaultState.on = false; vaultState.stale = true;
  }
  /* takes out of the "not saved yet" list what is in the vault now */
  function savedInVault(inVault) {
    var fresh = readMap(FRESH + uid), id;
    for (id in fresh) if (inVault[id] === fresh[id]) delete fresh[id];
    writeMap(FRESH + uid, fresh);
  }
  function vaultSync(tries) {
    var masterText = activeMaster();
    if (!E.ok || !uid || !masterText) return Promise.resolve(false);
    tries = tries || 0;
    return Promise.all([aesKey(masterText), api("GET")]).then(function (r) {
      var master = r[0], res = r[1];
      if (!res.ok) return false;
      /* vault was removed (password reset with a recovery code): the stored master is of no use any more */
      if (!res.vault) { vaultStale(); return false; }
      return vopen(master, res.vault.data, "vv1:data").then(null, function () {
        vaultStale();
        throw "stale";
      }).then(function (plain) {
        vaultMaster = master;
        var remote = JSON.parse(td.decode(plain)) || {};
        var merged = {}, changed = false, id;
        for (id in remote) if (KEY_RE.test(remote[id])) merged[id] = remote[id];
        /* Only the two lists of this account are merged. Lists of other accounts and the shared list of
           uploads without an account never go into a vault. */
        var local = readMap(ACCT + uid), fresh = readMap(FRESH + uid);
        for (id in fresh) local[id] = fresh[id];
        for (id in local) if (KEY_RE.test(local[id]) && merged[id] !== local[id]) { merged[id] = local[id]; changed = true; }
        writeMap(ACCT + uid, merged);
        vaultState.on = true;
        vaultState.stale = false;
        if (!changed) { savedInVault(merged); return true; }
        return seal(vaultMaster, te.encode(JSON.stringify(merged)), "vv1:data").then(function (data) {
          return api("PUT", { wrap: res.vault.wrap, data: data, ver: res.vault.ver });
        }).then(function (put) {
          if (put.status === 409 && tries < 2) return vaultSync(tries + 1);
          if (put.ok) savedInVault(merged);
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
  E.ready = uid
    ? Promise.race([boot.then(sortOldKeys).then(function () { return activeMaster() ? E.vaultSync() : false; }),
      new Promise(function (res) { setTimeout(res, 6000); })])
    : Promise.resolve(false);

  /* Log out: keys that are not saved in the account yet get one more try, so they can leave this browser too.
     If that does not work they stay in the "not saved yet" list of this account, for its next login. */
  if (uid) document.addEventListener("submit", function (e) {
    var form = e.target;
    var action = form && form.getAttribute ? String(form.getAttribute("action") || "").split(/[?#]/)[0] : "";
    if (!/\/logout$/.test(action) || form.dataset.keysDone === "1") return;
    if (!E.ok || !activeMaster() || !Object.keys(readMap(FRESH + uid)).length) return;
    e.preventDefault();
    form.dataset.keysDone = "1";
    clearTimeout(pushTimer);
    var go = function () { form.submit(); };
    var again = function () { return Object.keys(readMap(FRESH + uid)).length ? E.vaultSync() : true; };
    Promise.race([E.vaultSync().then(again), new Promise(function (res) { setTimeout(res, 4000); })]).then(go, go);
  }, true);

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
  /* Old accounts send the plain password once more so the server can switch them to the login key. Once this
     browser has seen an account with the login key, it never sends the plain password for that name again,
     whatever the server answers later. The flag is no secret, only "this name uses the login key". */
  var PW1 = "vidlify-pw1:";
  /* the flag is stored under a hash of the name, so the name itself does not stay in the browser after logout */
  function pwFlag(name) {
    return subtle.digest("SHA-256", te.encode(PW1 + String(name || "").trim().toLowerCase())).then(function (buf) {
      return PW1 + b64u(new Uint8Array(buf).slice(0, 12));
    });
  }
  if (subtle && uid && userMeta.dataset.pwScheme === "1" && userMeta.dataset.name) {
    pwFlag(userMeta.dataset.name).then(function (flag) { ls(flag, "1"); });
  }
  E.needsLegacy = function (name) {
    return pwFlag(name).then(function (flag) {
      if (ls(flag)) return false;
      if (uid && userMeta.dataset.pwScheme) return userMeta.dataset.pwScheme === "0";
      return fetch("/api/pw-scheme", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf, "X-Requested-With": "XMLHttpRequest" },
        body: JSON.stringify({ username: name })
      }).then(function (r) { return r.json(); }).then(function (j) { return !!j.legacy; }, function () { return false; });
    });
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
  /* Name or password changed after they were turned into keys, but before the form was sent (question answered
     with no, sign-up check still running): the next submit has to do it again. */
  document.addEventListener("input", function (e) {
    var form = e.target && e.target.form;
    if (form && form.dataset.pwDone === "1") restoreForm(form);
    else if (form && form.dataset.pwDone === "0") form.dataset.pwDone = "again";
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
    form.dataset.pwDone = "0";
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
      if (form.dataset.pwDone === "again") {
        if (btn) btn.disabled = false;
        restoreForm(form);
        if (form.requestSubmit) form.requestSubmit(); else form.submit();
        return;
      }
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
      var on = !!activeMaster();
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
        return openWithKek(keys.kek).then(null, function (err) {
          throw new Error(err === "stale" ? "Your saved keys could not be opened with this password." : "Something went wrong. Please try again.");
        });
      }).then(function (raw) {
        keys = null;
        keepMaster(raw);
        vaultState.stale = false;
        return E.vaultSync();
      }).then(function () {
        vform.reset(); showState();
      }).catch(function (err) {
        vstate.textContent = tr((err && err.message) || "Something went wrong. Please try again.");
      }).then(function () { btn.disabled = false; });
    });
  }

  function dec(n, d) {
    try { return n.toLocaleString((document.documentElement.lang || "en") + "-u-nu-latn", { minimumFractionDigits: d, maximumFractionDigits: d }); }
    catch (e) { return n.toFixed(d); }
  }
  function fmtSize(bytes) {
    if (bytes >= 1073741824) return dec(bytes / 1073741824, 2) + " GB";
    if (bytes >= 1048576) return dec(bytes / 1048576, 1) + " MB";
    if (bytes >= 1024) return Math.round(bytes / 1024) + " KB";
    return bytes + " B";
  }
  /* A name the uploader chose, for the page: no invisible characters, so no right to left override that makes
     "photo[RLO]gpj.exe" look like a picture. The server does the same for files it can read. */
  E.showName = function (name) {
    return String(name || "").replace(/[\u007f-\u009f\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]+/g, "");
  };
  /* a long name is cut like on the server: the extension stays, and no half character at the end */
  E.cutName = function (name) {
    var ext = (/\.[^.\s]{1,12}$/.exec(name) || [""])[0];
    return name.length > 200 ? name.slice(0, 200 - ext.length).replace(/[\ud800-\udbff]$/, "") + ext : name;
  };
  function cleanName(name) {
    return E.cutName((E.showName(name) || "file").replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, "_")) || "file";
  }

  /* Files that play right on the page: only these media types, each one file that holds everything it needs.
     Playlists and manifests (HLS, DASH, PLS, SMIL and the like) name other addresses the browser would load,
     so they and every type that is not listed are download only. e2e-sw.js has the same list and check. */
  var PLAY_TYPES = {
    "video/mp4": "video", "video/webm": "video", "video/ogg": "video", "video/quicktime": "video",
    "video/x-matroska": "video", "video/x-m4v": "video", "video/3gpp": "video",
    "audio/mpeg": "audio", "audio/mp3": "audio", "audio/mp4": "audio", "audio/x-m4a": "audio", "audio/aac": "audio",
    "audio/ogg": "audio", "audio/opus": "audio", "audio/wav": "audio", "audio/x-wav": "audio", "audio/wave": "audio",
    "audio/flac": "audio", "audio/x-flac": "audio", "audio/webm": "audio"
  };
  function playType(mime) {
    var t = String(mime || "").split(";")[0].trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(PLAY_TYPES, t) ? t : "";
  }
  /* The type is only what the uploader wrote. The first bytes have to be a real media container as well: a
     playlist is text and never passes, whatever type it claims. */
  function looksLikeMedia(buf) {
    var b = new Uint8Array(buf);
    var at = function (pos, text) {
      for (var i = 0; i < text.length; i++) if (b[pos + i] !== text.charCodeAt(i)) return false;
      return true;
    };
    var frame = function (pos) { return b[pos] === 0xff && (b[pos + 1] & 0xe0) === 0xe0; }; /* MP3 or AAC */
    if (b.length < 16) return false;
    if (at(4, "ftyp") || at(4, "styp") || at(4, "moov") || at(4, "mdat") || at(4, "free") || at(4, "wide") || at(4, "skip")) return true;
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return true; /* WebM, Matroska */
    if (at(0, "OggS") || at(0, "fLaC") || (at(0, "RIFF") && at(8, "WAVE"))) return true;
    if (at(0, "ID3")) {
      /* tag in front of MP3, AAC or FLAC: the sound has to start right behind it, if that is in this piece */
      var pos = 10 + ((b[6] & 0x7f) << 21 | (b[7] & 0x7f) << 14 | (b[8] & 0x7f) << 7 | (b[9] & 0x7f));
      while (pos < b.length && b[pos] === 0) pos++;
      return pos + 4 > b.length || frame(pos) || at(pos, "fLaC");
    }
    return frame(0);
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
    var previewIdle = preview.cloneNode(true);
    var busy = false;
    var current = null;
    /* A new version of the worker gets a new address, so a browser that still runs the old one installs it
       right now. Right after that the old one is still "active", the new one is the one to talk to. */
    var SW_VER = 2, SW_URL = "/e2e-sw.js?v=" + SW_VER;
    var newestWorker = function (reg) { return reg.installing || reg.waiting || reg.active; };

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
          if (r.status !== 206 && !(r.status === 200 && count === 1)) {
            var e = new Error("The server did not send this part (" + r.status + ").");
            e.final = r.status < 500;
            throw e;
          }
          return r.arrayBuffer();
        })
        .then(function (buf) {
          if (buf.byteLength !== end - start + 1) throw new Error("The download was cut off.");
          return buf;
        })
        .catch(function (err) {
          /* without the server (outage, restart) it waits about 80 seconds: a large download cannot be continued later */
          if ((tries || 0) >= (err.final ? 3 : 14)) throw err instanceof TypeError ? new Error("The download failed.") : err;
          return new Promise(function (res) { setTimeout(res, Math.min(10000, 800 * ((tries || 0) + 1))); })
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
      var kind = PLAY_TYPES[playType(mime)];
      if (!kind) return "";
      var probe = document.createElement(kind);
      return probe.canPlayType && probe.canPlayType(playType(mime)) ? kind : "";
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
      var type = playType(m.t);
      var sw = "serviceWorker" in navigator && window.ReadableStream;
      if (!sw) {
        if ((m.s || 0) > 300 * 1048576) return false;
        var parts = [];
        say("Decrypting for playback");
        decryptAll(current.key, function (plain) { parts.push(plain); }).then(function () {
          progress(null);
          say("Extra security: decrypted in your browser. We cannot read this file.");
          if (!parts.length || !looksLikeMedia(parts[0])) return; /* not a media file after all: download only */
          var src = URL.createObjectURL(new Blob(parts, { type: type }));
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
        }).catch(function () { progress(null); });
        return true;
      }
      var token = E.keyText(crypto.getRandomValues(new Uint8Array(12)));
      var msg = { type: "e2e-play", v: SW_VER, token: token, keyText: current.text, url: box.dataset.url, total: total,
                  chunk: chunk, size: m.s, mime: type };
      var keepAlive = null;
      var activate = function (reg) {
        var w = newestWorker(reg);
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
      navigator.serviceWorker.register(SW_URL, { scope: "/e2e-play/" }).then(activate).then(function (w) {
        return new Promise(function (res, rej) {
          var ch = new MessageChannel();
          var timer = setTimeout(function () { rej(new Error("worker timeout")); }, 5000);
          /* The worker checks the type itself, and the first bytes once it has them. It says "refused" when
             this is not a media file after all: then the player goes away and the file is download only. */
          ch.port1.onmessage = function (ev) {
            var d = ev.data || {};
            clearTimeout(timer);
            if (d.ready && d.v === SW_VER) { res(); return; }
            clearInterval(keepAlive);
            if (preview.querySelector("iframe")) {
              var idle = previewIdle.cloneNode(true);
              preview.textContent = "";
              preview.className = idle.className;
              while (idle.firstChild) preview.appendChild(idle.firstChild);
            }
            rej(new Error("not playable"));
          };
          w.postMessage(msg, [ch.port2]);
          keepAlive = setInterval(function () { try { w.postMessage(msg); } catch (e) { /* worker replaced */ } }, 5000);
          /* a worker the browser stopped and started again asks for this file once more */
          navigator.serviceWorker.addEventListener("message", function (ev) {
            var d = ev.data || {};
            if (d.type === "e2e-again" && d.token === token && ev.source) { w = ev.source; w.postMessage(msg); }
          });
          navigator.serviceWorker.startMessages();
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
          nameEl.textContent = E.showName(meta.n) || tr("file");
          if (meta.n) nameEl.setAttribute("translate", "no"); /* a name the uploader chose, not a text of ours */
          document.title = (E.showName(meta.n) || tr("file")) + " · " + box.dataset.site;
          infoEl.textContent = fmtSize(meta.s || 0) + (meta.t ? ", " + meta.t : "");
          keyForm.classList.add("hidden");
          dlBtn.classList.remove("hidden");
          dlBtn.disabled = false;
          say("Extra security: decrypted in your browser. We cannot read this file.");
          var link = box.dataset.page + "#" + text;
          if (shareInput) { shareInput.value = link; shareInput.closest(".panel").classList.remove("hidden"); }
          Array.prototype.forEach.call(document.querySelectorAll("[data-enc-report]"), function (a) { a.href = a.href.split("#")[0] + "#" + text; });
          Array.prototype.forEach.call(box.querySelectorAll("[data-copy-text]"), function (b) { b.setAttribute("data-copy-text", link); });
          /* only the account the file belongs to keeps the key, not everybody who may open or manage it */
          if (box.dataset.remember === "1") E.remember(id, text);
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
        var sw = newestWorker(reg);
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
      return navigator.serviceWorker.register(SW_URL, { scope: "/e2e-dl/" }).then(activated).then(function (sw) {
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
      var inLink = E.findKey(location.hash) || E.findKey(E.keptHash());
      (inLink ? Promise.resolve() : E.ready).then(function () {
        var first = inLink || E.recall(id);
        if (first) unlock(first, false);
        else { keyForm.classList.remove("hidden"); say("This file has extra security. The key is missing from the link."); }
      });
      /* the whole link pasted into the same tab only changes the part after the #, the page does not load again */
      window.addEventListener("hashchange", function () {
        var text = E.findKey(location.hash);
        if (text && !current) unlock(text, false);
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
        if (title && (placeholder === "Encrypted file" || placeholder === tr("Encrypted file"))) title.textContent = E.showName(meta.n) || placeholder;
        if (hint) hint.textContent = meta.t || "";
        Array.prototype.forEach.call(row.querySelectorAll("a[data-enc-link]"), function (a) { a.href = a.href.split("#")[0] + "#" + text; });
        Array.prototype.forEach.call(row.querySelectorAll("[data-copy-text]"), function (b) {
          b.setAttribute("data-copy-text", b.getAttribute("data-copy-text").split("#")[0] + "#" + text);
        });
      }).catch(function () { /* key does not fit, leave the row as it is */ });
    });
  });

  /* Upload form: with "Extra security" on, the file must never leave as a plain form post. The upload script
     (app.js) takes the form over and marks it. If that script did not load, the plain post is stopped here. */
  document.addEventListener("submit", function (e) {
    var form = e.target;
    var sw = form && form.querySelector ? form.querySelector('input[name="encrypt"]') : null;
    if (!sw || !sw.checked || form.dataset.encUpload === "1") return;
    e.preventDefault();
    window.alert(tr("Extra security could not start. Nothing was uploaded. Reload the page and try again."));
  }, true);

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
