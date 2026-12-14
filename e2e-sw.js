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
  players.forEach(function (p, t) { if (Date.now() - p.seen > 6 * 3600 * 1000) players.delete(t); });
  var old = players.get(d.token);
  if (old && old.keyText === d.keyText) { old.seen = Date.now(); return; }
  players.set(d.token, {
    keyText: d.keyText, key: playKey(d.keyText), url: d.url, total: d.total, chunk: d.chunk,
    size: d.size, mime: d.mime || "application/octet-stream", cache: new Map(), seen: Date.now()
  });
  if (event.ports && event.ports[0]) event.ports[0].postMessage({ ready: true });
});

function plainPiece(p, index) {
  var hit = p.cache.get(index);
  if (hit) return hit;
  var count = Math.max(1, Math.ceil(p.total / p.chunk));
  var from = index * p.chunk, to = Math.min(p.total, from + p.chunk) - 1;
  var job = fetch(p.url, { headers: { Range: "bytes=" + from + "-" + to }, credentials: "same-origin" })
    .then(function (r) {
      if (r.status !== 206 && !(r.status === 200 && count === 1)) throw new Error("piece " + r.status);
      return r.arrayBuffer();
    })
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

self.addEventListener("fetch", function (event) {
  var url = new URL(event.request.url);
  var m = /^\/e2e-play\/([A-Za-z0-9_-]{8,40})\/media$/.exec(url.pathname);
  if (!m) return;
  var p = players.get(m[1]);
  if (!p) { event.respondWith(new Response("Reload the page to play this file again.", { status: 404 })); return; }
  p.seen = Date.now();
  var size = p.size, plain = p.chunk - TAG;
  var range = /^bytes=(\d*)-(\d*)$/.exec(event.request.headers.get("Range") || "");
  var start = range && range[1] ? parseInt(range[1], 10) : 0;
  var end = range && range[2] ? Math.min(parseInt(range[2], 10), size - 1) : size - 1;
  if (range && !range[1] && range[2]) { start = Math.max(0, size - parseInt(range[2], 10)); end = size - 1; }
  if (start >= size || start > end) {
    event.respondWith(new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + size } }));
    return;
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
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"
  };
  if (range) headers["Content-Range"] = "bytes " + start + "-" + end + "/" + size;
  event.respondWith(new Response(body, { status: range ? 206 : 200, headers: headers }));
});
