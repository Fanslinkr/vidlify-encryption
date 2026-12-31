// streams decrypted downloads + media for e2e files
"use strict";

var waiting = new Map();

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (event) { event.waitUntil(self.clients.claim()); });

self.addEventListener("message", function (event) {
  var data = event.data || {};
  var port = event.ports && event.ports[0];
  if (data.type !== "e2e-download" || !port) return;
  var stream = new ReadableStream({
    start: function (ctrl) {
      port.onmessage = function (ev) {
        var m = ev.data || {};
        if (m.chunk) ctrl.enqueue(new Uint8Array(m.chunk));
        else if (m.done) { ctrl.close(); port.close(); }
        else if (m.abort) { ctrl.error(new Error("The download was stopped.")); port.close(); }
      };
    },
    pull: function () { port.postMessage({ pull: true }); },
    cancel: function () { port.postMessage({ cancel: true }); port.close(); }
  }, { highWaterMark: 1 });
  waiting.set(data.path, { stream: stream, name: data.name, size: data.size, port: port });
  port.postMessage({ ready: true });
});

self.addEventListener("fetch", function (event) {
  var path = new URL(event.request.url).pathname;
  var item = waiting.get(path);
  if (!item) return;
  waiting.delete(path);
  item.port.postMessage({ started: true });
  var headers = {
    "Content-Type": "application/octet-stream",
    "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(item.name).replace(/['()*]/g, function (c) { return "%" + c.charCodeAt(0).toString(16).toUpperCase(); }),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store"
  };
  if (item.size) headers["Content-Length"] = String(item.size);
  event.respondWith(new Response(item.stream, { headers: headers }));
});

var players = new Map();
var TAG = 16;
var VER = 2;
/* decrypted media is data, never a page: if its address is opened as a page nothing in it may run or load */
var SEALED = "sandbox; default-src 'none'";

/* Only these media types play in the page, each one file that holds everything it needs. A playlist or manifest
   (HLS, DASH, PLS, SMIL and the like) would make the browser load addresses the uploader chose. The page has the
   same list (e2e.js), but this worker does not trust what a page tells it. */
var PLAY_TYPES = [
  "video/mp4", "video/webm", "video/ogg", "video/quicktime", "video/x-matroska", "video/x-m4v", "video/3gpp",
  "audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/ogg", "audio/opus", "audio/wav",
  "audio/x-wav", "audio/wave", "audio/flac", "audio/x-flac", "audio/webm"
];
function playType(mime) {
  var t = String(mime || "").split(";")[0].trim().toLowerCase();
  return PLAY_TYPES.indexOf(t) !== -1 ? t : "";
}
/* The first bytes have to be a real media container as well. A playlist is text and never passes. */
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

function playIv(index) {
  var v = new Uint8Array(12);
  new DataView(v.buffer).setUint32(8, index);
  return v;
}
function playAad(index, last) { return new TextEncoder().encode("ve1:" + index + ":" + (last ? 1 : 0)); }
function playKey(text) {
  var s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  var raw = new Uint8Array(s.length);
  for (var i = 0; i < s.length; i++) raw[i] = s.charCodeAt(i);
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
}

self.addEventListener("message", function (event) {
  var d = event.data || {};
  if (d.type !== "e2e-play" || !/^[A-Za-z0-9_-]{8,40}$/.test(d.token || "")) return;
  var port = event.ports && event.ports[0];
  players.forEach(function (p, t) { if (Date.now() - p.seen > 6 * 3600 * 1000) players.delete(t); });
  var mime = playType(d.mime), from = null;
  try { from = new URL(String(d.url), self.location.href); } catch (e) { from = null; }
  /* a type that is not on the list is never played, and the encrypted file only comes from this site */
  if (!mime || !from || from.origin !== self.location.origin || typeof d.keyText !== "string") {
    players.delete(d.token);
    if (port) port.postMessage({ refused: true, v: VER });
    return;
  }
  var old = players.get(d.token);
  if (old && old.keyText === d.keyText) {
    old.seen = Date.now();
    if (port) { old.port = port; port.postMessage({ ready: true, v: VER }); }
    return;
  }
  players.set(d.token, {
    keyText: d.keyText, key: playKey(d.keyText), url: from.href, total: d.total, chunk: d.chunk,
    size: d.size, mime: mime, cache: new Map(), seen: Date.now(), port: port || null, okJob: null
  });
  if (port) port.postMessage({ ready: true, v: VER });
});

/* The browser stops a worker that has nothing to do and starts it again without what it was told. The page still
   knows it: ask, and wait a moment for its "e2e-play" message. */
function findPlayer(token) {
  if (players.has(token)) return Promise.resolve(players.get(token));
  return self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (pages) {
    pages.forEach(function (c) { c.postMessage({ type: "e2e-again", token: token }); });
    var tries = 0;
    return new Promise(function (res) {
      (function look() {
        if (players.has(token) || ++tries > 60) res(players.get(token)); else setTimeout(look, 100);
      })();
    });
  });
}

/* One encrypted piece. A short outage (another network, a server restart) must not end the video. */
function loadPiece(p, from, to, whole, tries) {
  return fetch(p.url, { headers: { Range: "bytes=" + from + "-" + to }, credentials: "same-origin" }).then(function (r) {
    if (r.status !== 206 && !(r.status === 200 && whole)) { var e = new Error("piece " + r.status); e.final = r.status < 500; throw e; }
    return r.arrayBuffer();
  }).then(function (buf) {
    if (buf.byteLength !== to - from + 1) throw new Error("piece cut off");
    return buf;
  }).catch(function (err) {
    if (err.final || tries >= 5) throw err;
    return new Promise(function (res) { setTimeout(res, 500 * Math.pow(2, tries)); }).then(function () { return loadPiece(p, from, to, whole, tries + 1); });
  });
}

function plainPiece(p, index) {
  var hit = p.cache.get(index);
  if (hit) return hit;
  var count = Math.max(1, Math.ceil(p.total / p.chunk));
  var from = index * p.chunk, to = Math.min(p.total, from + p.chunk) - 1;
  var job = loadPiece(p, from, to, count === 1, 0)
    .then(function (buf) {
      return p.key.then(function (key) {
        return crypto.subtle.decrypt({ name: "AES-GCM", iv: playIv(index), additionalData: playAad(index, index === count - 1) }, key, buf);
      });
    });
  job.catch(function () { p.cache.delete(index); });
  p.cache.set(index, job);
  if (p.cache.size > 6) p.cache.delete(p.cache.keys().next().value);
  return job;
}

/* true once the first decrypted bytes turned out to be a media container. Checked once per player. */
function mediaOk(p) {
  if (!p.okJob) {
    p.okJob = plainPiece(p, 0).then(function (buf) { return looksLikeMedia(buf); });
    p.okJob.catch(function () { p.okJob = null; });
  }
  return p.okJob;
}

self.addEventListener("fetch", function (event) {
  var url = new URL(event.request.url);
  var m = /^\/e2e-play\/([A-Za-z0-9_-]{8,40})\/media$/.exec(url.pathname);
  if (!m) return;
  event.respondWith(findPlayer(m[1]).then(function (p) {
    if (!p) return new Response("Reload the page to play this file again.", { status: 404 });
    p.seen = Date.now();
    return mediaOk(p).then(function (ok) {
      if (ok) return mediaResponse(p, event.request);
      players.delete(m[1]);
      if (p.port) { try { p.port.postMessage({ refused: true, v: VER }); } catch (e) { /* page is gone */ } }
      return new Response("This file cannot be played here.", { status: 415, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
    }, function () {
      return new Response("This part could not be loaded.", { status: 502, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
    });
  }));
});

function mediaResponse(p, request) {
  var size = p.size, plain = p.chunk - TAG;
  var range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") || "");
  var start = range && range[1] ? parseInt(range[1], 10) : 0;
  var end = range && range[2] ? Math.min(parseInt(range[2], 10), size - 1) : size - 1;
  if (range && !range[1] && range[2]) { start = Math.max(0, size - parseInt(range[2], 10)); end = size - 1; }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + size } });
  }
  var piece = Math.floor(start / plain), lastPiece = Math.floor(end / plain);
  var body = new ReadableStream({
    pull: function (ctrl) {
      if (piece > lastPiece) { ctrl.close(); return; }
      var index = piece++;
      return plainPiece(p, index).then(function (buf) {
        var base = index * plain;
        var a = Math.max(start, base) - base, b = Math.min(end + 1, base + buf.byteLength) - base;
        ctrl.enqueue(new Uint8Array(buf, a, b - a));
        if (piece > lastPiece) ctrl.close();
      }, function (err) { ctrl.error(err); });
    }
  }, { highWaterMark: 1 });
  var headers = {
    "Content-Type": p.mime, "Accept-Ranges": "bytes", "Content-Length": String(end - start + 1),
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": SEALED
  };
  if (range) headers["Content-Range"] = "bytes " + start + "-" + end + "/" + size;
  return new Response(body, { status: range ? 206 : 200, headers: headers });
}
