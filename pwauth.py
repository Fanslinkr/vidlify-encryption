# login key auth. browser derives:
#   vault = pbkdf2-sha256(pw, "vidlify-vault-v1:" + username.lower(), 600k)
#   auth  = "va1." + hmac-sha256(vault, "vidlify-auth-v1")
# only auth is sent. pw_scheme 0 = old plain hash, gets upgraded on next login
import re

from flask import jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

from db import get_db

AUTH_RE = re.compile(r"^va1\.[A-Za-z0-9_-]{43}$")
_DUMMY = generate_password_hash("not-a-real-password")


def is_login_key(value: str) -> bool:
    return bool(AUTH_RE.match(value or ""))


def verify(user, data, field: str = "password") -> bool:
    value = str(data.get(field, "") or "")
    if user is None:
        check_password_hash(_DUMMY, value)  # timing
        return False
    if (user["pw_scheme"] or 0) == 1:
        return is_login_key(value) and check_password_hash(user["password_hash"], value)

    # old account: js sends the plain pw once in <field>_legacy, no js sends it in the field
    plain = str(data.get(field + "_legacy", "") or "") or ("" if is_login_key(value) else value)
    if not plain or not check_password_hash(user["password_hash"], plain):
        return False
    if is_login_key(value):
        get_db().execute("UPDATE users SET password_hash = ?, pw_scheme = 1 WHERE id = ?",
                         (generate_password_hash(value), user["id"]))
    return True


def new_password(data, field: str = "password"):
    # -> (hash, scheme, error)
    value = str(data.get(field, "") or "")
    if value != str(data.get(field + "2", "") or ""):
        return None, None, "The two passwords do not match."
    if is_login_key(value):
        return generate_password_hash(value), 1, None  # length already checked in the browser
    if len(value) < 8:
        return None, None, "The password must be at least 8 characters long."
    return generate_password_hash(value), 0, None


def scheme_api():
    from security import client_ip, limiter, rate_ip
    if not limiter.allow(f"pw-scheme:{rate_ip(client_ip())}", 30, 600):
        return jsonify(ok=False, legacy=False), 429
    name = str((request.get_json(silent=True) or {}).get("username", ""))[:40].strip()
    row = get_db().execute("SELECT pw_scheme FROM users WHERE username = ?", (name,)).fetchone() if name else None
    return jsonify(ok=True, legacy=bool(row is not None and (row["pw_scheme"] or 0) == 0))
