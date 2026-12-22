# login key auth. browser derives:
#   vault = pbkdf2-sha256(pw, "vidlify-vault-v1:" + username.lower(), 600k)
#   auth  = "va1." + hmac-sha256(vault, "vidlify-auth-v1")
# only auth is sent. a form sent without js has the plain pw in it, then login_key() below makes the same key
# here, so every password that is set or checked from now on ends as pw_scheme 1 (hash of the login key).
# pw_scheme 0 = old plain hash of an account not used since, gets upgraded on its next login
import base64
import hashlib
import hmac
import re
import time

from flask import jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

from db import get_db

AUTH_RE = re.compile(r"^va1\.[A-Za-z0-9_-]{43}$")
KDF_ITERATIONS = 600000  # ITER in static/e2e.js
_DUMMY = generate_password_hash("not-a-real-password")


def is_login_key(value: str) -> bool:
    return bool(AUTH_RE.match(value or ""))


def login_key(username: str, password: str) -> str:
    """The key the browser derives from name and password (static/e2e.js: deriveKek and loginKey, keep both
    in step). About 0.2 s of CPU: call it only after the limits of the form were checked."""
    salt = ("vidlify-vault-v1:" + (username or "").strip().lower()).encode()
    kek = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, KDF_ITERATIONS, 32)
    sig = hmac.new(kek, b"vidlify-auth-v1", hashlib.sha256).digest()
    return "va1." + base64.urlsafe_b64encode(sig).decode().rstrip("=")


def _fields(data):
    # form or JSON object. a JSON list, string or number has no fields
    return data if hasattr(data, "get") else {}


def _text(value) -> str:
    # half a surrogate pair (only JSON can bring one) becomes U+FFFD, as in the browser. it cannot be hashed
    return str(value or "").encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace")


def verify(user, data, field: str = "password") -> bool:
    # The same work for the same kind of input, whether the name exists or not and whatever the account is,
    # so the time shows neither:
    #   login key sent        one hash check
    #   plain password sent   one key derivation and one hash check
    #   nothing sent          one hash check
    data = _fields(data)
    value = _text(data.get(field))
    key_sent = is_login_key(value)
    # plain pw: a form without js has it in the field, js sends it once in <field>_legacy for an old account
    plain = _text(data.get(field + "_legacy")) or ("" if key_sent else value)
    derived = None
    if plain and not key_sent:
        derived = login_key(user["username"] if user is not None else "", plain)
    if user is None:
        check_password_hash(_DUMMY, derived or value)  # timing
        return False
    if (user["pw_scheme"] or 0) == 1:
        if key_sent:
            return check_password_hash(user["password_hash"], value)  # <field>_legacy is not looked at
        if derived:
            return check_password_hash(user["password_hash"], derived)  # form without js
        check_password_hash(_DUMMY, value)  # timing
        return False

    # old account
    if not plain:
        check_password_hash(_DUMMY, value)  # timing
        return False
    if not check_password_hash(user["password_hash"], plain):
        return False
    # right password: switch the account to the login key, made here so it always fits name and password.
    # only if the hash is still the one just checked (a password change at the same moment wins)
    get_db().execute("UPDATE users SET password_hash = ?, pw_scheme = 1 WHERE id = ? AND password_hash = ?",
                     (generate_password_hash(derived or login_key(user["username"], plain)), user["id"],
                      user["password_hash"]))
    return True


def password_problem(data, field: str = "password"):
    # what is wrong with a new password, or None. hashes nothing, so it may run before the other checks of a form
    data = _fields(data)
    value = _text(data.get(field))
    if value != _text(data.get(field + "2")):
        return "The two passwords do not match."
    if not is_login_key(value) and len(value) < 8:  # the length of a login key was checked in the browser
        return "The password must be at least 8 characters long."
    return None


def new_password(data, username: str, field: str = "password"):
    # -> (hash, scheme, error). always scheme 1: a plain pw (form sent without js) is turned into the login key
    # of that name first. call it once, after the limits and the other checks of the form
    error = password_problem(data, field)
    if error:
        return None, None, error
    value = _text(_fields(data).get(field))
    if not is_login_key(value):
        value = login_key(username, value)
    return generate_password_hash(value), 1, None


_share = [0.0, 0]  # time, share of old accounts in 64ths


def _made_up(name: str) -> bool:
    # answer for a name without account. a fixed "no" would show which names exist (every old account says yes),
    # so unknown names say yes about as often as real accounts do, always the same for one name.
    # never 0 or 64 of 64: then one of the two answers would prove that an account exists
    import guard
    if time.time() - _share[0] > 300:
        total, old = get_db().execute("SELECT COUNT(*), COALESCE(SUM(COALESCE(pw_scheme, 0) = 0), 0) FROM users").fetchone()
        _share[:] = [time.time(), min(max(round(64 * old / total), 1), 63) if total else 32]
    return int(guard.keyed_hash("pw-scheme", name.lower())[:8], 16) % 64 < _share[1]


def scheme_api():
    # legacy=true: the browser also sends the plain pw once, an old account is upgraded with it (see verify).
    # nothing here derives a key, the made-up answers for unknown names stay as they are
    from security import client_ip, limiter, rate_ip
    if not limiter.allow(f"pw-scheme:{rate_ip(client_ip())}", 30, 600):
        return jsonify(ok=False, legacy=False), 429
    body = request.get_json(silent=True)
    name = str(_fields(body).get("username", "") or "")[:40].strip()
    row = get_db().execute("SELECT pw_scheme FROM users WHERE username = ?", (name,)).fetchone()
    made_up = _made_up(name)  # always worked out, so both cases take the same time
    return jsonify(ok=True, legacy=made_up if row is None else (row["pw_scheme"] or 0) == 0)
