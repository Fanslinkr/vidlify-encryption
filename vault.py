# key vault: file keys saved in the account, encrypted in the browser.
# wrap = master key encrypted with the vault key (from the password), data = keys encrypted with the master key.
# server only stores the two blobs.
import re

from flask import Blueprint, g, jsonify, request

import pwauth
from db import get_db, now
from helpers import ITEM_ID_RE, my_team_ids
from security import limiter, login_required

bp = Blueprint("vault", __name__)

BLOB_RE = re.compile(r"^[A-Za-z0-9_-]{20,2800000}$")
WRAP_RE = re.compile(r"^[A-Za-z0-9_-]{40,200}$")
FOLDER_KEY_RE = re.compile(r"^fk:([A-Za-z0-9_-]{1,20}):[A-Za-z0-9_-]{1,20}$")  # name of a folder code in the key list
OWNED_MAX = 2000


def _json_body() -> dict:
    """The JSON object of the request. Anything else (a list, a number, no JSON) counts as empty."""
    body = request.get_json(silent=True)
    return body if isinstance(body, dict) else {}


def _row(user_id: int):
    return get_db().execute("SELECT * FROM key_vaults WHERE user_id = ?", (user_id,)).fetchone()


def rewrap(user_id: int, wrap: str, ver) -> bool:
    # password change. ver has to match, otherwise a key saved in between would be lost
    if not wrap or not WRAP_RE.match(wrap):
        return False
    try:
        ver = int(ver)
    except (TypeError, ValueError, OverflowError):
        return False
    cur = get_db().execute("UPDATE key_vaults SET wrap = ?, ver = ver + 1, updated_at = ? WHERE user_id = ? AND ver = ?",
                           (wrap, now(), user_id, ver))
    return cur.rowcount == 1


def drop(user_id: int) -> None:
    get_db().execute("DELETE FROM key_vaults WHERE user_id = ?", (user_id,))


@bp.route("/api/vault")
@login_required
def get_vault():
    row = _row(g.user["id"])
    resp = jsonify(ok=True, vault=None if row is None else {"wrap": row["wrap"], "data": row["data"], "ver": row["ver"]})
    resp.headers["Cache-Control"] = "private, no-store"
    return resp


@bp.route("/api/vault", methods=["PUT"])
@login_required
def put_vault():
    if not limiter.allow(f"vault:{g.user['id']}", 120, 600):
        return jsonify(ok=False, error="Too many requests."), 429
    body = _json_body()
    wrap, data = str(body.get("wrap", "")), str(body.get("data", ""))
    if not WRAP_RE.match(wrap) or not BLOB_RE.match(data):
        return jsonify(ok=False, error="Bad vault data."), 400
    db = get_db()
    row = _row(g.user["id"])
    try:
        ver = int(body.get("ver", 0))
    except (TypeError, ValueError, OverflowError):  # OverflowError: 1e999 arrives as infinity
        return jsonify(ok=False, error="Bad vault data."), 400

    if row is None:
        if ver != 0:
            return jsonify(ok=False, conflict=True), 409
        db.execute("INSERT OR IGNORE INTO key_vaults (user_id, wrap, data, ver, updated_at) VALUES (?, ?, ?, 1, ?)",
                   (g.user["id"], wrap, data, now()))
        row = _row(g.user["id"])
        if row["data"] != data:
            return jsonify(ok=False, conflict=True), 409
        return jsonify(ok=True, ver=row["ver"])

    # wrap differs -> password was changed somewhere else, browser has to unlock again
    if ver != row["ver"] or wrap != row["wrap"]:
        return jsonify(ok=False, conflict=True), 409
    cur = db.execute("UPDATE key_vaults SET data = ?, ver = ver + 1, updated_at = ? WHERE user_id = ? AND ver = ?",
                     (data, now(), g.user["id"], ver))
    if cur.rowcount != 1:
        return jsonify(ok=False, conflict=True), 409
    return jsonify(ok=True, ver=ver + 1)


@bp.route("/api/vault/check", methods=["POST"])
@login_required
def check_password():
    # browsers that were logged in before the vault existed: check the pw before deriving the key
    if not limiter.allow(f"vault-check:{g.user['id']}", 10, 600):
        return jsonify(ok=False, error="Too many attempts. Please try again in a few minutes."), 429
    body = _json_body()
    user = get_db().execute("SELECT * FROM users WHERE id = ?", (g.user["id"],)).fetchone()
    if not pwauth.verify(user, body):
        return jsonify(ok=False, error="The password is not right."), 400
    return jsonify(ok=True)


def _keeps_key(item) -> bool:
    """May the logged in account keep the key of this encrypted file (or the code of this folder) in its key
    list: its own upload, or an item of a team it belongs to. Being an admin is not enough: a file an admin
    opens to review a report must not stay readable from the admin account."""
    if not (g.get("user") and item):
        return False
    try:
        team = item["team_id"]
    except (KeyError, IndexError):
        team = None
    if team:
        return team in my_team_ids()
    return item["user_id"] == g.user["id"]


@bp.app_template_global("keeps_key")
def keeps_key(item) -> bool:
    return _keeps_key(item)


@bp.route("/api/vault/owned", methods=["POST"])
@login_required
def owned():
    """Sorts key names for the browser: "mine" belong to the logged in account (see _keeps_key), "guest" to
    uploads without an account. Older versions of e2e.js kept the keys of everybody who used a browser in one
    list. The browser asks once and then keeps each key with its account, so no key moves into the wrong one."""
    if not limiter.allow(f"vault-owned:{g.user['id']}", 30, 600):
        return jsonify(ok=False, error="Too many requests."), 429
    raw = _json_body().get("ids")
    if not isinstance(raw, list) or len(raw) > OWNED_MAX:
        return jsonify(ok=False, error="Bad vault data."), 400
    db = get_db()
    mine, guest = [], []
    for name in dict.fromkeys(str(x) for x in raw if isinstance(x, str)):
        folder = FOLDER_KEY_RE.match(name)
        if folder:
            row = db.execute("SELECT user_id, team_id FROM folders WHERE id = ?", (folder.group(1),)).fetchone()
            if _keeps_key(row):
                mine.append(name)
        elif ITEM_ID_RE.match(name):
            row = db.execute("SELECT user_id, team_id, guest_ip FROM files WHERE id = ? AND encrypted = 1",
                             (name,)).fetchone()
            if row is not None and row["guest_ip"] is not None:
                guest.append(name)
            elif _keeps_key(row):
                mine.append(name)
    resp = jsonify(ok=True, mine=mine, guest=guest)
    resp.headers["Cache-Control"] = "private, no-store"
    return resp


@bp.route("/api/pw-scheme", methods=["POST"])
def pw_scheme():
    return pwauth.scheme_api()
