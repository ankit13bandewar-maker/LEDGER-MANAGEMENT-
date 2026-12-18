from __future__ import annotations

import csv
import io
import json
import os
import sqlite3
import tempfile
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

from flask import Flask, Response, g, jsonify, request, send_from_directory, session
from werkzeug.security import check_password_hash, generate_password_hash

BASE_DIR = Path(__file__).resolve().parent
ROOT_DIR = BASE_DIR.parent
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"

try:
    from dotenv import load_dotenv

    load_dotenv(ROOT_DIR / ".env")
except ImportError:
    pass

STATUS_MULTIPLIER: dict[str, float] = {
    "present": 1.0,
    "half": 0.5,
    "absent": 0.0,
}

app = Flask(
    __name__,
    static_folder=str(FRONTEND_DIST),
    static_url_path="",
)
app.secret_key = os.environ.get("FLASK_SECRET_KEY", "dev-local-secret-change-in-vercel")
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["SESSION_COOKIE_SECURE"] = os.environ.get("VERCEL") == "1"
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(days=7)


def get_database_url() -> str:
    """Return PostgreSQL connection string if configured (e.g. Supabase on Vercel)."""
    val = os.environ.get("DATABASE_URL", "").strip()
    if val.startswith("DATABASE_URL="):
        val = val[len("DATABASE_URL="):].strip()
    return val.strip('"').strip("'")


def get_sqlite_path() -> Path:
    """Return local SQLite database path."""
    return Path(os.environ.get("LABOUR_DB_PATH", ROOT_DIR / "labour_attendance.db"))


class DBConn:
    """Unified database wrapper supporting both SQLite (local) and PostgreSQL (Vercel/Supabase)."""

    def __init__(self, raw_conn: Any, is_postgres: bool) -> None:
        self.raw = raw_conn
        self.is_postgres = is_postgres

    def _adapt_sql(self, sql: str) -> str:
        return sql.replace("?", "%s") if self.is_postgres else sql

    def execute(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> Any:
        return self.raw.execute(self._adapt_sql(sql), params)

    def insert_id(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> int:
        if self.is_postgres:
            cur = self.raw.execute(self._adapt_sql(sql) + " RETURNING id", params)
            row = cur.fetchone()
            return int(row["id"])
        cur = self.raw.execute(sql, params)
        return int(cur.lastrowid)

    def commit(self) -> None:
        self.raw.commit()

    def close(self) -> None:
        self.raw.close()


def _open_connection() -> DBConn:
    db_url = get_database_url()
    if db_url:
        import psycopg
        from psycopg.rows import dict_row

        conn = psycopg.connect(db_url, row_factory=dict_row, prepare_threshold=None)
        return DBConn(conn, is_postgres=True)

    db_path = get_sqlite_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return DBConn(conn, is_postgres=False)


def get_db() -> DBConn:
    """Return a per-request database connection."""
    if "db" not in g:
        g.db = _open_connection()
    return g.db


@app.teardown_appcontext
def close_db(_exc: BaseException | None) -> None:
    """Close the per-request database connection if opened."""
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


_db_initialized = False
_db_init_error: str | None = None


def ensure_db_initialized() -> None:
    """Lazily initialize the database once per process without crashing module import."""
    global _db_initialized, _db_init_error
    if _db_initialized:
        return
    try:
        init_db()
    except Exception as exc:
        _db_init_error = f"{type(exc).__name__}: {exc}"
        raise


def init_db() -> None:
    """Initialize tables, safe migrations, default settings, and Admin user."""
    global _db_initialized, _db_init_error
    db = _open_connection()
    try:
        if db.is_postgres:
            ddl_statements = [
                """
                CREATE TABLE IF NOT EXISTS admin_users (
                    id SERIAL PRIMARY KEY,
                    username TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS workers (
                    id SERIAL PRIMARY KEY,
                    worker_code TEXT DEFAULT '',
                    name TEXT NOT NULL,
                    father_or_nick TEXT DEFAULT '',
                    phone TEXT DEFAULT '',
                    daily_rate DOUBLE PRECISION NOT NULL CHECK (daily_rate >= 0),
                    active INTEGER NOT NULL DEFAULT 1,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS attendance (
                    id SERIAL PRIMARY KEY,
                    worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
                    work_date TEXT NOT NULL,
                    status TEXT NOT NULL CHECK (status IN ('present', 'half', 'absent')),
                    rate_applied DOUBLE PRECISION NOT NULL CHECK (rate_applied >= 0),
                    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE (worker_id, work_date)
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS week_locks (
                    id SERIAL PRIMARY KEY,
                    worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
                    week_start TEXT NOT NULL,
                    locked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE (worker_id, week_start)
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS farmers (
                    id SERIAL PRIMARY KEY,
                    name TEXT NOT NULL,
                    phone TEXT NOT NULL DEFAULT '',
                    last_tare DOUBLE PRECISION,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS trolleys (
                    id SERIAL PRIMARY KEY,
                    farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
                    entry_datetime TEXT NOT NULL,
                    trolley_no TEXT DEFAULT '',
                    gross_weight DOUBLE PRECISION NOT NULL CHECK (gross_weight > 0),
                    tare_weight DOUBLE PRECISION CHECK (tare_weight >= 0),
                    diff_weight DOUBLE PRECISION,
                    cut_1pct DOUBLE PRECISION,
                    net_weight DOUBLE PRECISION,
                    rate DOUBLE PRECISION NOT NULL CHECK (rate >= 0),
                    total_amount DOUBLE PRECISION,
                    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed')),
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS farmer_payments (
                    id SERIAL PRIMARY KEY,
                    farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
                    paid_date TEXT NOT NULL,
                    amount DOUBLE PRECISION NOT NULL CHECK (amount > 0),
                    note TEXT DEFAULT '',
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS gud_production (
                    id SERIAL PRIMARY KEY,
                    prod_date TEXT NOT NULL,
                    quality TEXT NOT NULL DEFAULT 'Desi',
                    bheli_5kg INTEGER NOT NULL DEFAULT 0 CHECK (bheli_5kg >= 0),
                    bheli_10kg INTEGER NOT NULL DEFAULT 0 CHECK (bheli_10kg >= 0),
                    bheli_12kg INTEGER NOT NULL DEFAULT 0 CHECK (bheli_12kg >= 0),
                    bheli_20kg INTEGER NOT NULL DEFAULT 0 CHECK (bheli_20kg >= 0),
                    total_kg DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (total_kg >= 0),
                    gud_produced_qtl DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (gud_produced_qtl >= 0),
                    sold_5kg INTEGER NOT NULL DEFAULT 0 CHECK (sold_5kg >= 0),
                    sold_10kg INTEGER NOT NULL DEFAULT 0 CHECK (sold_10kg >= 0),
                    sold_12kg INTEGER NOT NULL DEFAULT 0 CHECK (sold_12kg >= 0),
                    sold_20kg INTEGER NOT NULL DEFAULT 0 CHECK (sold_20kg >= 0),
                    gud_sold_qtl DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (gud_sold_qtl >= 0),
                    sale_rate DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (sale_rate >= 0),
                    total_sale_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
                    note TEXT DEFAULT '',
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS labour_payments (
                    id SERIAL PRIMARY KEY,
                    worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
                    paid_date TEXT NOT NULL,
                    amount DOUBLE PRECISION NOT NULL CHECK (amount > 0),
                    note TEXT DEFAULT '',
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS bhatti_expenses (
                    id SERIAL PRIMARY KEY,
                    exp_date TEXT NOT NULL,
                    category TEXT NOT NULL DEFAULT 'Other',
                    amount DOUBLE PRECISION NOT NULL CHECK (amount > 0),
                    note TEXT DEFAULT '',
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS buyers (
                    id SERIAL PRIMARY KEY,
                    name TEXT NOT NULL,
                    phone TEXT NOT NULL DEFAULT '',
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS buyer_sales (
                    id SERIAL PRIMARY KEY,
                    buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
                    sale_date TEXT NOT NULL,
                    qty_qtl DOUBLE PRECISION NOT NULL CHECK (qty_qtl > 0),
                    rate DOUBLE PRECISION NOT NULL CHECK (rate >= 0),
                    total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
                    note TEXT DEFAULT '',
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS buyer_payments (
                    id SERIAL PRIMARY KEY,
                    buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
                    paid_date TEXT NOT NULL,
                    amount DOUBLE PRECISION NOT NULL CHECK (amount > 0),
                    note TEXT DEFAULT '',
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS auth_rate_limits (
                    client_key TEXT PRIMARY KEY,
                    failures INTEGER NOT NULL DEFAULT 0,
                    locked_until TEXT DEFAULT ''
                )
                """,
            ]
            for stmt in ddl_statements:
                db.execute(stmt)
            for col_name in ("bheli_12kg", "sold_12kg"):
                db.execute(
                    f"ALTER TABLE gud_production ADD COLUMN IF NOT EXISTS {col_name} INTEGER NOT NULL DEFAULT 0"
                )
        else:
            db.raw.executescript(
                """
                CREATE TABLE IF NOT EXISTS admin_users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS workers (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    worker_code TEXT DEFAULT '',
                    name TEXT NOT NULL,
                    father_or_nick TEXT DEFAULT '',
                    phone TEXT DEFAULT '',
                    daily_rate REAL NOT NULL CHECK (daily_rate >= 0),
                    active INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS attendance (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
                    work_date TEXT NOT NULL,
                    status TEXT NOT NULL CHECK (status IN ('present', 'half', 'absent')),
                    rate_applied REAL NOT NULL CHECK (rate_applied >= 0),
                    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE (worker_id, work_date)
                );

                CREATE TABLE IF NOT EXISTS week_locks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
                    week_start TEXT NOT NULL,
                    locked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE (worker_id, week_start)
                );

                CREATE TABLE IF NOT EXISTS farmers (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    phone TEXT NOT NULL DEFAULT '',
                    last_tare REAL,
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS trolleys (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
                    entry_datetime TEXT NOT NULL,
                    trolley_no TEXT DEFAULT '',
                    gross_weight REAL NOT NULL CHECK (gross_weight > 0),
                    tare_weight REAL CHECK (tare_weight >= 0),
                    diff_weight REAL,
                    cut_1pct REAL,
                    net_weight REAL,
                    rate REAL NOT NULL CHECK (rate >= 0),
                    total_amount REAL,
                    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed')),
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS farmer_payments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
                    paid_date TEXT NOT NULL,
                    amount REAL NOT NULL CHECK (amount > 0),
                    note TEXT DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS gud_production (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    prod_date TEXT NOT NULL,
                    quality TEXT NOT NULL DEFAULT 'Desi',
                    bheli_5kg INTEGER NOT NULL DEFAULT 0 CHECK (bheli_5kg >= 0),
                    bheli_10kg INTEGER NOT NULL DEFAULT 0 CHECK (bheli_10kg >= 0),
                    bheli_12kg INTEGER NOT NULL DEFAULT 0 CHECK (bheli_12kg >= 0),
                    bheli_20kg INTEGER NOT NULL DEFAULT 0 CHECK (bheli_20kg >= 0),
                    total_kg REAL NOT NULL DEFAULT 0 CHECK (total_kg >= 0),
                    gud_produced_qtl REAL NOT NULL DEFAULT 0 CHECK (gud_produced_qtl >= 0),
                    sold_5kg INTEGER NOT NULL DEFAULT 0 CHECK (sold_5kg >= 0),
                    sold_10kg INTEGER NOT NULL DEFAULT 0 CHECK (sold_10kg >= 0),
                    sold_12kg INTEGER NOT NULL DEFAULT 0 CHECK (sold_12kg >= 0),
                    sold_20kg INTEGER NOT NULL DEFAULT 0 CHECK (sold_20kg >= 0),
                    gud_sold_qtl REAL NOT NULL DEFAULT 0 CHECK (gud_sold_qtl >= 0),
                    sale_rate REAL NOT NULL DEFAULT 0 CHECK (sale_rate >= 0),
                    total_sale_amount REAL NOT NULL DEFAULT 0,
                    note TEXT DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS labour_payments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
                    paid_date TEXT NOT NULL,
                    amount REAL NOT NULL CHECK (amount > 0),
                    note TEXT DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS bhatti_expenses (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    exp_date TEXT NOT NULL,
                    category TEXT NOT NULL DEFAULT 'Other',
                    amount REAL NOT NULL CHECK (amount > 0),
                    note TEXT DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS buyers (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    phone TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS buyer_sales (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
                    sale_date TEXT NOT NULL,
                    qty_qtl REAL NOT NULL CHECK (qty_qtl > 0),
                    rate REAL NOT NULL CHECK (rate >= 0),
                    total_amount REAL NOT NULL DEFAULT 0,
                    note TEXT DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS buyer_payments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
                    paid_date TEXT NOT NULL,
                    amount REAL NOT NULL CHECK (amount > 0),
                    note TEXT DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS auth_rate_limits (
                    client_key TEXT PRIMARY KEY,
                    failures INTEGER NOT NULL DEFAULT 0,
                    locked_until TEXT DEFAULT ''
                );
                """
            )
            cols = {row[1] for row in db.execute("PRAGMA table_info(workers)").fetchall()}
            if "worker_code" not in cols:
                db.execute("ALTER TABLE workers ADD COLUMN worker_code TEXT DEFAULT ''")
            if "father_or_nick" not in cols:
                db.execute("ALTER TABLE workers ADD COLUMN father_or_nick TEXT DEFAULT ''")

            gud_cols = {row[1] for row in db.execute("PRAGMA table_info(gud_production)").fetchall()}
            for col_name, col_def in [
                ("bheli_5kg", "INTEGER NOT NULL DEFAULT 0"),
                ("bheli_10kg", "INTEGER NOT NULL DEFAULT 0"),
                ("bheli_12kg", "INTEGER NOT NULL DEFAULT 0"),
                ("bheli_20kg", "INTEGER NOT NULL DEFAULT 0"),
                ("total_kg", "REAL NOT NULL DEFAULT 0"),
                ("sold_5kg", "INTEGER NOT NULL DEFAULT 0"),
                ("sold_10kg", "INTEGER NOT NULL DEFAULT 0"),
                ("sold_12kg", "INTEGER NOT NULL DEFAULT 0"),
                ("sold_20kg", "INTEGER NOT NULL DEFAULT 0"),
                ("quality", "TEXT NOT NULL DEFAULT 'Desi'"),
            ]:
                if col_name not in gud_cols:
                    db.execute(f"ALTER TABLE gud_production ADD COLUMN {col_name} {col_def}")

        # Seed default settings
        db.execute(
            """
            INSERT INTO settings (key, value) VALUES ('monthly_min_days', '26')
            ON CONFLICT (key) DO NOTHING
            """
        )
        db.execute(
            """
            INSERT INTO settings (key, value) VALUES ('ongoing_rate', '350')
            ON CONFLICT (key) DO NOTHING
            """
        )

        # Seed single Admin account if none exists
        existing_admin = db.execute("SELECT id FROM admin_users LIMIT 1").fetchone()
        if not existing_admin:
            default_user = os.environ.get("ADMIN_USERNAME", "admin").strip() or "admin"
            default_pass = os.environ.get("ADMIN_PASSWORD", "admin123")
            db.execute(
                "INSERT INTO admin_users (username, password_hash) VALUES (?, ?)",
                (default_user, generate_password_hash(default_pass)),
            )

        db.commit()
        _db_initialized = True
        _db_init_error = None
    finally:
        db.close()


# ---------------------------------------------------------------------------
# Admin-Only Authentication Guard & Endpoints
# ---------------------------------------------------------------------------

@app.before_request
def require_admin_auth():
    """Require Admin login for all data/action API endpoints."""
    if request.path.startswith("/api/") and request.path != "/api/health":
        try:
            ensure_db_initialized()
        except Exception as exc:
            return jsonify({"error": f"Database initialization failed: {type(exc).__name__}: {exc}"}), 500
    public_api = {"/api/auth/login", "/api/auth/me", "/api/auth/recover-password", "/api/health"}
    if request.path.startswith("/api/") and request.path not in public_api:
        if not session.get("admin_user"):
            return jsonify({"error": "Admin login required"}), 401
    return None


@app.route("/api/health", methods=["GET"])
def api_health():
    """Health check endpoint for Vercel."""
    db_mode = "postgres" if get_database_url() else "sqlite"
    try:
        ensure_db_initialized()
        return jsonify({"ok": True, "db": db_mode})
    except Exception as exc:
        return jsonify({
            "ok": False,
            "db": db_mode,
            "error": f"{type(exc).__name__}: {exc}",
        }), 500


@app.route("/api/auth/me", methods=["GET"])
def api_auth_me():
    """Return current Admin authentication state."""
    username = session.get("admin_user")
    return jsonify({"authenticated": bool(username), "username": username})


MAX_AUTH_FAILURES = 5
AUTH_LOCKOUT_MINUTES = 15


def _auth_rate_key(scope: str) -> str:
    ip = (request.headers.get("X-Forwarded-For", "").split(",")[0].strip() or request.remote_addr or "unknown")
    return f"{scope}:{ip}"


def _is_rate_limited(db: DBConn, key: str) -> bool:
    row = db.execute(
        "SELECT failures, locked_until FROM auth_rate_limits WHERE client_key = ?",
        (key,),
    ).fetchone()
    if not row or not row["locked_until"]:
        return False
    try:
        until = datetime.fromisoformat(row["locked_until"])
    except ValueError:
        return False
    if datetime.now() < until:
        return True
    db.execute("DELETE FROM auth_rate_limits WHERE client_key = ?", (key,))
    db.commit()
    return False


def _record_auth_failure(db: DBConn, key: str) -> None:
    row = db.execute(
        "SELECT failures FROM auth_rate_limits WHERE client_key = ?",
        (key,),
    ).fetchone()
    failures = (int(row["failures"]) if row else 0) + 1
    locked_until = ""
    if failures >= MAX_AUTH_FAILURES:
        locked_until = (datetime.now() + timedelta(minutes=AUTH_LOCKOUT_MINUTES)).isoformat()
    db.execute(
        """
        INSERT INTO auth_rate_limits (client_key, failures, locked_until)
        VALUES (?, ?, ?)
        ON CONFLICT(client_key) DO UPDATE SET
            failures = excluded.failures,
            locked_until = excluded.locked_until
        """,
        (key, failures, locked_until),
    )
    db.commit()


def _clear_auth_failures(db: DBConn, key: str) -> None:
    db.execute("DELETE FROM auth_rate_limits WHERE client_key = ?", (key,))
    db.commit()


@app.route("/api/auth/login", methods=["POST"])
def api_auth_login():
    """Authenticate the Admin user and create a session cookie."""
    db = get_db()
    rate_key = _auth_rate_key("login")
    if _is_rate_limited(db, rate_key):
        return jsonify({"error": f"Too many failed attempts. Try again in {AUTH_LOCKOUT_MINUTES} minutes."}), 429

    data = request.get_json(silent=True) or {}
    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))
    if not username or not password:
        return jsonify({"error": "Username and password are required"}), 400

    user = db.execute(
        "SELECT id, username, password_hash FROM admin_users WHERE username = ?",
        (username,),
    ).fetchone()
    if not user or not check_password_hash(user["password_hash"], password):
        _record_auth_failure(db, rate_key)
        return jsonify({"error": "Invalid username or password"}), 401

    _clear_auth_failures(db, rate_key)
    session.permanent = True
    session["admin_user"] = user["username"]
    return jsonify({"ok": True, "username": user["username"]})


@app.route("/api/auth/logout", methods=["POST"])
def api_auth_logout():
    """Log out the current Admin user."""
    session.clear()
    return jsonify({"ok": True})


@app.route("/api/auth/change-password", methods=["POST"])
def api_auth_change_password():
    """Change the logged-in Admin password."""
    data = request.get_json(silent=True) or {}
    current_pw = str(data.get("current_password", ""))
    new_pw = str(data.get("new_password", ""))
    if len(new_pw) < 4:
        return jsonify({"error": "New password must be at least 4 characters"}), 400

    username = session.get("admin_user")
    db = get_db()
    user = db.execute(
        "SELECT id, password_hash FROM admin_users WHERE username = ?",
        (username,),
    ).fetchone()
    if not user or not check_password_hash(user["password_hash"], current_pw):
        return jsonify({"error": "Current password is incorrect"}), 400

    db.execute(
        "UPDATE admin_users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (generate_password_hash(new_pw), user["id"]),
    )
    db.commit()
    return jsonify({"ok": True})


@app.route("/api/auth/recover-password", methods=["POST"])
def api_auth_recover_password():
    """Reset the Admin password using ADMIN_RECOVERY_KEY."""
    db = get_db()
    rate_key = _auth_rate_key("recover")
    if _is_rate_limited(db, rate_key):
        return jsonify({"error": f"Too many recovery attempts. Try again in {AUTH_LOCKOUT_MINUTES} minutes."}), 429

    data = request.get_json(silent=True) or {}
    recovery_key = str(data.get("recovery_key", ""))
    new_pw = str(data.get("new_password", ""))
    expected_key = os.environ.get("ADMIN_RECOVERY_KEY", "bhatti-reset-2026")

    if not recovery_key or recovery_key != expected_key:
        _record_auth_failure(db, rate_key)
        return jsonify({"error": "Invalid recovery key"}), 403
    if len(new_pw) < 4:
        return jsonify({"error": "New password must be at least 4 characters"}), 400

    user = db.execute("SELECT id, username FROM admin_users LIMIT 1").fetchone()
    if not user:
        return jsonify({"error": "Admin account not found"}), 404

    db.execute(
        "UPDATE admin_users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (generate_password_hash(new_pw), user["id"]),
    )
    _clear_auth_failures(db, rate_key)
    db.commit()
    return jsonify({"ok": True, "username": user["username"]})


# ---------------------------------------------------------------------------
# Labour Attendance & Payroll Helpers & Routes
# ---------------------------------------------------------------------------

def get_monthly_min_days(db: DBConn) -> float:
    """Fetch the minimum days required for monthly salary eligibility."""
    row = db.execute(
        "SELECT value FROM settings WHERE key = 'monthly_min_days'"
    ).fetchone()
    try:
        return max(1.0, float(row["value"])) if row else 26.0
    except (TypeError, ValueError):
        return 26.0


def parse_week_start(week_str: str | None) -> date:
    """Return the Monday of the requested week (defaults to current week)."""
    if week_str:
        try:
            parsed = datetime.strptime(week_str, "%Y-%m-%d").date()
            return parsed - timedelta(days=parsed.weekday())
        except ValueError:
            pass
    today = date.today()
    return today - timedelta(days=today.weekday())


def is_week_locked(db: DBConn, worker_id: int, work_date_str: str) -> bool:
    """Check if the week containing work_date_str is locked for worker_id."""
    week_start = parse_week_start(work_date_str).isoformat()
    row = db.execute(
        "SELECT 1 AS ok FROM week_locks WHERE worker_id = ? AND week_start = ?",
        (worker_id, week_start),
    ).fetchone()
    return row is not None


def month_bounds(ref_date: date) -> tuple[str, str, str]:
    """Return (month_label_yyyy_mm, first_day_iso, next_month_first_day_iso)."""
    first_day = ref_date.replace(day=1)
    if first_day.month == 12:
        next_month = first_day.replace(year=first_day.year + 1, month=1)
    else:
        next_month = first_day.replace(month=first_day.month + 1)
    return first_day.strftime("%Y-%m"), first_day.isoformat(), next_month.isoformat()


def summarize_records(rows: list[Any], fallback_rate: float) -> dict[str, Any]:
    """Compute day counts, effective days, and total pay from attendance rows."""
    present_count = 0
    half_count = 0
    absent_count = 0
    effective_days = 0.0
    total_pay = 0.0

    for row in rows:
        status = row["status"]
        mult = STATUS_MULTIPLIER.get(status, 0.0)
        rate = float(row["rate_applied"] if row["rate_applied"] is not None else fallback_rate)
        if status == "present":
            present_count += 1
        elif status == "half":
            half_count += 1
        elif status == "absent":
            absent_count += 1
        effective_days += mult
        total_pay += mult * rate

    return {
        "present_days": present_count,
        "half_days": half_count,
        "absent_days": absent_count,
        "effective_days": round(effective_days, 2),
        "total_pay": round(total_pay, 2),
    }


def build_dashboard_payload(week_str: str | None = None, month_str: str | None = None) -> dict[str, Any]:
    """Build complete weekly and monthly attendance & payroll summary."""
    db = get_db()
    week_start = parse_week_start(week_str)
    week_start_iso = week_start.isoformat()
    week_dates = [(week_start + timedelta(days=i)) for i in range(7)]
    week_end = week_dates[-1]

    if month_str:
        try:
            ref_month_date = datetime.strptime(f"{month_str}-01", "%Y-%m-%d").date()
        except ValueError:
            ref_month_date = week_start
    else:
        ref_month_date = week_start

    month_key, month_start_iso, month_next_iso = month_bounds(ref_month_date)
    min_days = get_monthly_min_days(db)

    workers = db.execute(
        """
        SELECT id, worker_code, name, father_or_nick, phone, daily_rate
        FROM workers
        WHERE active = 1
        ORDER BY id ASC
        """
    ).fetchall()

    locked_rows = db.execute(
        "SELECT worker_id FROM week_locks WHERE week_start = ?",
        (week_start_iso,),
    ).fetchall()
    locked_workers = {r["worker_id"] for r in locked_rows}

    week_att_rows = db.execute(
        """
        SELECT worker_id, work_date, status, rate_applied
        FROM attendance
        WHERE work_date >= ? AND work_date <= ?
        """,
        (week_start_iso, week_end.isoformat()),
    ).fetchall()

    month_att_rows = db.execute(
        """
        SELECT worker_id, work_date, status, rate_applied
        FROM attendance
        WHERE work_date >= ? AND work_date < ?
        """,
        (month_start_iso, month_next_iso),
    ).fetchall()

    week_by_worker: dict[int, dict[str, Any]] = {}
    for r in week_att_rows:
        week_by_worker.setdefault(r["worker_id"], {})[r["work_date"]] = r

    month_by_worker: dict[int, list[Any]] = {}
    for r in month_att_rows:
        month_by_worker.setdefault(r["worker_id"], []).append(r)

    adv_rows = db.execute(
        """
        SELECT id, worker_id, paid_date, amount, note
        FROM labour_payments
        ORDER BY paid_date DESC, id DESC
        """
    ).fetchall()
    adv_by_worker: dict[int, list[dict[str, Any]]] = {}
    for a in adv_rows:
        adv_by_worker.setdefault(a["worker_id"], []).append(
            {
                "id": a["id"],
                "paid_date": a["paid_date"],
                "amount": float(a["amount"]),
                "note": a["note"] or "",
            }
        )

    worker_list: list[dict[str, Any]] = []
    total_weekly_payout = 0.0
    total_monthly_eligible_payout = 0.0
    total_advance_paid = 0.0
    eligible_count = 0

    for w in workers:
        wid = w["id"]
        daily_rate = float(w["daily_rate"])
        w_map = week_by_worker.get(wid, {})
        week_rows = list(w_map.values())
        week_summary = summarize_records(week_rows, daily_rate)

        days_payload = []
        for d in week_dates:
            d_iso = d.isoformat()
            row = w_map.get(d_iso)
            days_payload.append(
                {
                    "date": d_iso,
                    "label": d.strftime("%a"),
                    "day_num": d.strftime("%d %b"),
                    "status": row["status"] if row else None,
                }
            )

        month_rows = month_by_worker.get(wid, [])
        month_summary = summarize_records(month_rows, daily_rate)
        is_eligible = month_summary["effective_days"] >= min_days
        days_remaining = max(0.0, round(min_days - month_summary["effective_days"], 2))

        if is_eligible:
            eligible_count += 1
            total_monthly_eligible_payout += month_summary["total_pay"]

        total_weekly_payout += week_summary["total_pay"]
        w_advances = adv_by_worker.get(wid, [])
        w_total_advance = round(sum(x["amount"] for x in w_advances), 2)
        total_advance_paid += w_total_advance
        net_balance_payable = round(month_summary["total_pay"] - w_total_advance, 2)

        display_code = (w["worker_code"] or "").strip() or f"#{wid:02d}"

        worker_list.append(
            {
                "id": wid,
                "worker_code": display_code,
                "name": w["name"],
                "father_or_nick": w["father_or_nick"] or "",
                "phone": w["phone"] or "",
                "daily_rate": round(daily_rate, 2),
                "week_locked": wid in locked_workers,
                "days": days_payload,
                "advances": w_advances,
                "total_advance": w_total_advance,
                "net_balance_payable": net_balance_payable,
                "weekly": week_summary,
                "monthly": {
                    **month_summary,
                    "month": month_key,
                    "eligible": is_eligible,
                    "min_days_required": min_days,
                    "days_remaining": days_remaining,
                    "eligible_salary": month_summary["total_pay"] if is_eligible else None,
                },
            }
        )

    return {
        "today": date.today().isoformat(),
        "week_start": week_start_iso,
        "week_end": week_end.isoformat(),
        "prev_week": (week_start - timedelta(days=7)).isoformat(),
        "next_week": (week_start + timedelta(days=7)).isoformat(),
        "month": month_key,
        "monthly_min_days": min_days,
        "days_header": [
            {"date": d.isoformat(), "label": d.strftime("%a"), "day_num": d.strftime("%d %b")}
            for d in week_dates
        ],
        "summary": {
            "total_workers": len(worker_list),
            "total_weekly_payout": round(total_weekly_payout, 2),
            "eligible_workers": eligible_count,
            "total_monthly_eligible_payout": round(total_monthly_eligible_payout, 2),
            "total_advance_paid": round(total_advance_paid, 2),
        },
        "workers": worker_list,
    }


@app.route("/")
def index():
    """Serve the built React SPA."""
    return send_from_directory(FRONTEND_DIST, "index.html")


@app.route("/api/dashboard", methods=["GET"])
def api_dashboard():
    """Return weekly and monthly attendance and payroll data."""
    week = request.args.get("week")
    month = request.args.get("month")
    return jsonify(build_dashboard_payload(week, month))


@app.route("/api/workers", methods=["POST"])
def api_add_worker():
    """Create a new labour worker with duplicate name & code protection."""
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    father_or_nick = str(data.get("father_or_nick", "")).strip()
    worker_code = str(data.get("worker_code", "")).strip()
    phone = str(data.get("phone", "")).strip()

    try:
        daily_rate = float(data.get("daily_rate", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid daily rate"}), 400

    if not name:
        return jsonify({"error": "Worker name is required"}), 400
    if daily_rate < 0:
        return jsonify({"error": "Daily rate cannot be negative"}), 400

    db = get_db()

    if worker_code:
        dup_code = db.execute(
            "SELECT id FROM workers WHERE active = 1 AND lower(worker_code) = lower(?)",
            (worker_code,),
        ).fetchone()
        if dup_code:
            return jsonify({"error": f"Worker ID '{worker_code}' already exists"}), 409

    dup_name = db.execute(
        """
        SELECT id FROM workers
        WHERE active = 1 AND lower(name) = lower(?) AND lower(father_or_nick) = lower(?)
        """,
        (name, father_or_nick),
    ).fetchone()
    if dup_name:
        return jsonify({
            "error": "A worker with this exact name and father/nickname already exists. Add a Father's Name or Nickname to distinguish them."
        }), 409

    wid = db.insert_id(
        """
        INSERT INTO workers (worker_code, name, father_or_nick, phone, daily_rate)
        VALUES (?, ?, ?, ?, ?)
        """,
        (worker_code, name, father_or_nick, phone, daily_rate),
    )
    if not worker_code:
        worker_code = f"#{wid:02d}"
        db.execute("UPDATE workers SET worker_code = ? WHERE id = ?", (worker_code, wid))
    db.commit()
    return jsonify({
        "id": wid,
        "worker_code": worker_code,
        "name": name,
        "father_or_nick": father_or_nick,
        "daily_rate": daily_rate,
    }), 201


@app.route("/api/workers/<int:worker_id>/rate", methods=["PATCH"])
def api_update_rate(worker_id: int):
    """Update a worker's per-day rate (respecting locked weeks)."""
    data = request.get_json(silent=True) or {}
    try:
        daily_rate = float(data.get("daily_rate"))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid daily rate"}), 400
    if daily_rate < 0:
        return jsonify({"error": "Daily rate cannot be negative"}), 400

    db = get_db()
    if data.get("update_week"):
        week_start = parse_week_start(data.get("week")).isoformat()
        if is_week_locked(db, worker_id, week_start):
            return jsonify({"error": "This week is locked as paid. Unlock it first to change rates for this week."}), 403

    cur = db.execute(
        "UPDATE workers SET daily_rate = ? WHERE id = ? AND active = 1",
        (daily_rate, worker_id),
    )
    if cur.rowcount == 0:
        return jsonify({"error": "Worker not found"}), 404

    if data.get("update_week"):
        week_start_date = parse_week_start(data.get("week"))
        week_end_date = week_start_date + timedelta(days=6)
        db.execute(
            """
            UPDATE attendance
            SET rate_applied = ?, updated_at = CURRENT_TIMESTAMP
            WHERE worker_id = ? AND work_date >= ? AND work_date <= ?
            """,
            (daily_rate, worker_id, week_start_date.isoformat(), week_end_date.isoformat()),
        )
    db.commit()
    return jsonify({"ok": True, "daily_rate": daily_rate})


@app.route("/api/workers/<int:worker_id>", methods=["DELETE"])
def api_delete_worker(worker_id: int):
    """Delete a worker and their attendance history."""
    db = get_db()
    cur = db.execute("DELETE FROM workers WHERE id = ?", (worker_id,))
    db.commit()
    if cur.rowcount == 0:
        return jsonify({"error": "Worker not found"}), 404
    return jsonify({"ok": True})


@app.route("/api/attendance", methods=["POST"])
def api_mark_attendance():
    """Mark or clear attendance for a worker on a specific date."""
    data = request.get_json(silent=True) or {}
    try:
        worker_id = int(data.get("worker_id"))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid worker_id"}), 400

    work_date = str(data.get("work_date", "")).strip()
    status = data.get("status")

    try:
        datetime.strptime(work_date, "%Y-%m-%d")
    except ValueError:
        return jsonify({"error": "Invalid work_date (YYYY-MM-DD required)"}), 400

    db = get_db()
    worker = db.execute(
        "SELECT id, daily_rate FROM workers WHERE id = ? AND active = 1",
        (worker_id,),
    ).fetchone()
    if not worker:
        return jsonify({"error": "Worker not found"}), 404

    if is_week_locked(db, worker_id, work_date):
        return jsonify({"error": "This week is locked as paid. Unlock it first to edit attendance."}), 403

    if status is None or status == "":
        db.execute(
            "DELETE FROM attendance WHERE worker_id = ? AND work_date = ?",
            (worker_id, work_date),
        )
        db.commit()
        return jsonify({"ok": True, "status": None})

    if status not in STATUS_MULTIPLIER:
        return jsonify({"error": "Status must be present, half, or absent"}), 400

    db.execute(
        """
        INSERT INTO attendance (worker_id, work_date, status, rate_applied)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(worker_id, work_date) DO UPDATE SET
            status = excluded.status,
            rate_applied = excluded.rate_applied,
            updated_at = CURRENT_TIMESTAMP
        """,
        (worker_id, work_date, status, float(worker["daily_rate"])),
    )
    db.commit()
    return jsonify({"ok": True, "status": status})


@app.route("/api/attendance/mark-all-present", methods=["POST"])
def api_mark_all_present():
    """Mark all active (unlocked) workers Present for a given date (defaults to today)."""
    data = request.get_json(silent=True) or {}
    work_date = str(data.get("work_date") or date.today().isoformat()).strip()
    try:
        datetime.strptime(work_date, "%Y-%m-%d")
    except ValueError:
        return jsonify({"error": "Invalid work_date"}), 400

    db = get_db()
    week_start_iso = parse_week_start(work_date).isoformat()
    locked_ids = {
        r["worker_id"]
        for r in db.execute(
            "SELECT worker_id FROM week_locks WHERE week_start = ?",
            (week_start_iso,),
        ).fetchall()
    }

    workers = db.execute("SELECT id, daily_rate FROM workers WHERE active = 1").fetchall()

    marked = 0
    skipped_locked = 0
    for w in workers:
        if w["id"] in locked_ids:
            skipped_locked += 1
            continue
        db.execute(
            """
            INSERT INTO attendance (worker_id, work_date, status, rate_applied)
            VALUES (?, ?, 'present', ?)
            ON CONFLICT(worker_id, work_date) DO UPDATE SET
                status = excluded.status,
                rate_applied = excluded.rate_applied,
                updated_at = CURRENT_TIMESTAMP
            """,
            (w["id"], work_date, float(w["daily_rate"])),
        )
        marked += 1

    db.commit()
    return jsonify({"ok": True, "date": work_date, "marked": marked, "skipped_locked": skipped_locked})


@app.route("/api/weeks/lock", methods=["POST"])
def api_toggle_week_lock():
    """Lock or unlock a paid week for a worker."""
    data = request.get_json(silent=True) or {}
    try:
        worker_id = int(data.get("worker_id"))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid worker_id"}), 400

    week_start = parse_week_start(data.get("week_start")).isoformat()
    locked = bool(data.get("locked", True))

    db = get_db()
    if locked:
        db.execute(
            """
            INSERT INTO week_locks (worker_id, week_start) VALUES (?, ?)
            ON CONFLICT(worker_id, week_start) DO NOTHING
            """,
            (worker_id, week_start),
        )
    else:
        db.execute(
            "DELETE FROM week_locks WHERE worker_id = ? AND week_start = ?",
            (worker_id, week_start),
        )
    db.commit()
    return jsonify({"ok": True, "worker_id": worker_id, "week_start": week_start, "locked": locked})


@app.route("/api/settings", methods=["PATCH"])
def api_update_settings():
    """Update monthly minimum days eligibility threshold."""
    data = request.get_json(silent=True) or {}
    try:
        min_days = float(data.get("monthly_min_days"))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid monthly_min_days"}), 400

    if not (1 <= min_days <= 31):
        return jsonify({"error": "monthly_min_days must be between 1 and 31"}), 400

    db = get_db()
    db.execute(
        """
        INSERT INTO settings (key, value) VALUES ('monthly_min_days', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
        """,
        (str(min_days),),
    )
    db.commit()
    return jsonify({"ok": True, "monthly_min_days": min_days})


# ---------------------------------------------------------------------------
# Gud Bhatti (Sugarcane Trolley Weighing, Farmer Payments & Jaggery)
# ---------------------------------------------------------------------------

def get_ongoing_rate(db: DBConn) -> float:
    """Return the saved ongoing sugarcane rate per quintal."""
    row = db.execute(
        "SELECT value FROM settings WHERE key = 'ongoing_rate'"
    ).fetchone()
    try:
        return max(0.0, float(row["value"])) if row else 350.0
    except (TypeError, ValueError):
        return 350.0


def _parse_manual_cut(data: dict[str, Any]) -> tuple[float | None, str | None]:
    """Parse optional manual weight deduction (in Qtl) from trolley payload."""
    raw_cut = data.get("cut_weight")
    if raw_cut in (None, ""):
        raw_cut = data.get("cut_1pct")
    if raw_cut in (None, ""):
        return None, None
    try:
        val = float(raw_cut)
    except (TypeError, ValueError):
        return None, "Invalid deduction weight"
    if val < 0:
        return None, "Deduction weight cannot be negative"
    return val, None


def calculate_trolley_metrics(
    gross: float, tare: float, rate: float, manual_cut: float | None = None
) -> dict[str, float]:
    """Compute difference, deduction (manual or 1% default), net weight, and total payable amount."""
    diff = round(gross - tare, 3)
    if manual_cut is not None:
        cut = round(max(0.0, min(diff, manual_cut)), 3)
    else:
        cut = round(diff * 0.01, 3)
    net = round(diff - cut, 3)
    total_amount = round(net * rate, 2)
    return {
        "diff_weight": diff,
        "cut_1pct": cut,
        "net_weight": net,
        "total_amount": total_amount,
    }


@app.route("/api/bhatti", methods=["GET"])
def api_bhatti_dashboard():
    """Return farmers, trolleys, payments, Gud production, and summary totals."""
    db = get_db()
    ongoing_rate = get_ongoing_rate(db)
    query = str(request.args.get("q", "")).strip().lower()
    date_from = str(request.args.get("date_from", "")).strip()
    date_to = str(request.args.get("date_to", "")).strip()

    farmers = db.execute(
        "SELECT id, name, phone, last_tare FROM farmers ORDER BY id DESC"
    ).fetchall()

    trolley_sql = """
        SELECT id, farmer_id, entry_datetime, trolley_no, gross_weight, tare_weight,
               diff_weight, cut_1pct, net_weight, rate, total_amount, status
        FROM trolleys
        WHERE 1=1
    """
    trolley_params: list[Any] = []
    if date_from:
        trolley_sql += " AND substr(entry_datetime, 1, 10) >= ?"
        trolley_params.append(date_from)
    if date_to:
        trolley_sql += " AND substr(entry_datetime, 1, 10) <= ?"
        trolley_params.append(date_to)
    trolley_sql += " ORDER BY entry_datetime DESC, id DESC"
    trolleys = db.execute(trolley_sql, trolley_params).fetchall()

    payments = db.execute(
        """
        SELECT id, farmer_id, paid_date, amount, note
        FROM farmer_payments
        ORDER BY paid_date DESC, id DESC
        """
    ).fetchall()

    prod_sql = """
        SELECT id, prod_date, quality, bheli_5kg, bheli_10kg, bheli_12kg, bheli_20kg, total_kg,
               gud_produced_qtl, sold_5kg, sold_10kg, sold_12kg, sold_20kg, gud_sold_qtl,
               sale_rate, total_sale_amount, note
        FROM gud_production
        WHERE 1=1
    """
    prod_params: list[Any] = []
    if date_from:
        prod_sql += " AND prod_date >= ?"
        prod_params.append(date_from)
    if date_to:
        prod_sql += " AND prod_date <= ?"
        prod_params.append(date_to)
    prod_sql += " ORDER BY prod_date DESC, id DESC"
    prod_rows = db.execute(prod_sql, prod_params).fetchall()

    trolleys_by_farmer: dict[int, list[dict[str, Any]]] = {}
    pending_count = 0
    total_net_weight = 0.0
    total_payable = 0.0

    for tr in trolleys:
        if tr["status"] == "pending":
            pending_count += 1
        else:
            total_net_weight += float(tr["net_weight"] or 0)
            total_payable += float(tr["total_amount"] or 0)

        trolleys_by_farmer.setdefault(tr["farmer_id"], []).append(
            {
                "id": tr["id"],
                "entry_datetime": tr["entry_datetime"],
                "trolley_no": tr["trolley_no"] or "",
                "gross_weight": tr["gross_weight"],
                "tare_weight": tr["tare_weight"],
                "diff_weight": tr["diff_weight"],
                "cut_1pct": tr["cut_1pct"],
                "net_weight": tr["net_weight"],
                "rate": tr["rate"],
                "total_amount": tr["total_amount"],
                "status": tr["status"],
            }
        )

    payments_by_farmer: dict[int, list[dict[str, Any]]] = {}
    total_paid = 0.0
    for p in payments:
        total_paid += float(p["amount"])
        payments_by_farmer.setdefault(p["farmer_id"], []).append(
            {
                "id": p["id"],
                "paid_date": p["paid_date"],
                "amount": p["amount"],
                "note": p["note"] or "",
            }
        )

    farmer_list = []
    all_farmers_dropdown = []
    for f in farmers:
        fid = f["id"]
        all_farmers_dropdown.append({"id": fid, "name": f["name"], "phone": f["phone"]})
        if query and query not in f["name"].lower() and query not in f["phone"].lower():
            continue
        f_trolleys = trolleys_by_farmer.get(fid, [])
        if (date_from or date_to) and not f_trolleys:
            continue
        f_payments = payments_by_farmer.get(fid, [])
        f_net = round(sum(float(x["net_weight"] or 0) for x in f_trolleys), 3)
        f_due = round(sum(float(x["total_amount"] or 0) for x in f_trolleys), 2)
        f_paid = round(sum(float(x["amount"]) for x in f_payments), 2)
        farmer_list.append(
            {
                "id": fid,
                "name": f["name"],
                "phone": f["phone"],
                "last_tare": f["last_tare"],
                "trolley_count": len(f_trolleys),
                "total_net_weight": f_net,
                "total_payable": f_due,
                "total_paid": f_paid,
                "balance": round(f_due - f_paid, 2),
                "trolleys": f_trolleys,
                "payments": f_payments,
            }
        )

    prod_list = []
    total_gud_produced = 0.0
    total_gud_sold = 0.0
    total_gud_sales = 0.0
    total_bheli_5 = 0
    total_bheli_10 = 0
    total_bheli_12 = 0
    total_bheli_20 = 0
    total_sold_5 = 0
    total_sold_10 = 0
    total_sold_12 = 0
    total_sold_20 = 0
    today_iso = date.today().isoformat()
    today_b5 = 0
    today_b10 = 0
    today_b12 = 0
    today_b20 = 0
    today_kg = 0.0

    today_cane_qtl = sum(
        float(tr["net_weight"] or 0)
        for tr in trolleys
        if tr["status"] == "completed" and str(tr["entry_datetime"]).startswith(today_iso)
    )

    for pr in prod_rows:
        b5 = int(pr["bheli_5kg"] or 0)
        b10 = int(pr["bheli_10kg"] or 0)
        b12 = int(pr["bheli_12kg"] or 0)
        b20 = int(pr["bheli_20kg"] or 0)
        s5 = int(pr["sold_5kg"] or 0)
        s10 = int(pr["sold_10kg"] or 0)
        s12 = int(pr["sold_12kg"] or 0)
        s20 = int(pr["sold_20kg"] or 0)
        row_kg = float(pr["total_kg"] or (float(pr["gud_produced_qtl"]) * 100.0))

        total_gud_produced += float(pr["gud_produced_qtl"])
        total_gud_sold += float(pr["gud_sold_qtl"])
        total_gud_sales += float(pr["total_sale_amount"])
        total_bheli_5 += b5
        total_bheli_10 += b10
        total_bheli_12 += b12
        total_bheli_20 += b20
        total_sold_5 += s5
        total_sold_10 += s10
        total_sold_12 += s12
        total_sold_20 += s20

        if pr["prod_date"] == today_iso:
            today_b5 += b5
            today_b10 += b10
            today_b12 += b12
            today_b20 += b20
            today_kg += row_kg

        prod_list.append(
            {
                "id": pr["id"],
                "prod_date": pr["prod_date"],
                "quality": pr["quality"] or "Desi",
                "bheli_5kg": b5,
                "bheli_10kg": b10,
                "bheli_12kg": b12,
                "bheli_20kg": b20,
                "total_kg": round(row_kg, 2),
                "gud_produced_qtl": pr["gud_produced_qtl"],
                "sold_5kg": s5,
                "sold_10kg": s10,
                "sold_12kg": s12,
                "sold_20kg": s20,
                "gud_sold_qtl": pr["gud_sold_qtl"],
                "sale_rate": pr["sale_rate"],
                "total_sale_amount": pr["total_sale_amount"],
                "note": pr["note"] or "",
            }
        )

    today_qtl = round(today_kg / 100.0, 2)
    today_recovery_pct = round((today_qtl / today_cane_qtl) * 100.0, 2) if today_cane_qtl > 0 else 0.0
    overall_recovery_pct = round((total_gud_produced / total_net_weight) * 100.0, 2) if total_net_weight > 0 else 0.0

    return jsonify(
        {
            "ongoing_rate": ongoing_rate,
            "now_local": datetime.now().strftime("%Y-%m-%dT%H:%M"),
            "all_farmers": all_farmers_dropdown,
            "summary": {
                "total_farmers": len(farmer_list),
                "total_trolleys": len(trolleys),
                "pending_trolleys": pending_count,
                "total_net_weight": round(total_net_weight, 3),
                "total_payable": round(total_payable, 2),
                "total_paid": round(total_paid, 2),
                "total_balance": round(total_payable - total_paid, 2),
            },
            "production_summary": {
                "total_gud_produced_qtl": round(total_gud_produced, 2),
                "total_gud_sold_qtl": round(total_gud_sold, 2),
                "gud_stock_qtl": round(total_gud_produced - total_gud_sold, 2),
                "total_gud_sales": round(total_gud_sales, 2),
                "estimated_profit": round(total_gud_sales - total_payable, 2),
                "total_bheli_5kg": total_bheli_5,
                "total_bheli_10kg": total_bheli_10,
                "total_bheli_12kg": total_bheli_12,
                "total_bheli_20kg": total_bheli_20,
                "stock_bheli_5kg": total_bheli_5 - total_sold_5,
                "stock_bheli_10kg": total_bheli_10 - total_sold_10,
                "stock_bheli_12kg": total_bheli_12 - total_sold_12,
                "stock_bheli_20kg": total_bheli_20 - total_sold_20,
                "today_date": today_iso,
                "today_bheli_5kg": today_b5,
                "today_bheli_10kg": today_b10,
                "today_bheli_12kg": today_b12,
                "today_bheli_20kg": today_b20,
                "today_total_kg": round(today_kg, 2),
                "today_total_qtl": today_qtl,
                "today_cane_qtl": round(today_cane_qtl, 2),
                "today_recovery_pct": today_recovery_pct,
                "overall_recovery_pct": overall_recovery_pct,
            },
            "production": prod_list,
            "farmers": farmer_list,
        }
    )


@app.route("/api/farmers", methods=["POST"])
def api_add_farmer():
    """Add a new farmer with name and phone number."""
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    phone = str(data.get("phone", "")).strip()
    if not name:
        return jsonify({"error": "Farmer name is required"}), 400
    if not phone:
        return jsonify({"error": "Farmer phone number is required"}), 400

    db = get_db()
    dup = db.execute(
        "SELECT id FROM farmers WHERE lower(name) = lower(?) AND phone = ?",
        (name, phone),
    ).fetchone()
    if dup:
        return jsonify({"error": "Farmer with this name and phone number already exists"}), 409

    fid = db.insert_id(
        "INSERT INTO farmers (name, phone) VALUES (?, ?)",
        (name, phone),
    )
    db.commit()
    return jsonify({"id": fid, "name": name, "phone": phone}), 201


@app.route("/api/farmers/<int:farmer_id>", methods=["DELETE"])
def api_delete_farmer(farmer_id: int):
    """Delete a farmer and their trolleys/payments."""
    db = get_db()
    cur = db.execute("DELETE FROM farmers WHERE id = ?", (farmer_id,))
    db.commit()
    if cur.rowcount == 0:
        return jsonify({"error": "Farmer not found"}), 404
    return jsonify({"ok": True})


@app.route("/api/trolleys", methods=["POST"])
def api_add_trolley():
    """Save a full trolley entry (with optional immediate or deferred empty weight)."""
    data = request.get_json(silent=True) or {}
    try:
        farmer_id = int(data.get("farmer_id"))
        gross = float(data.get("gross_weight"))
    except (TypeError, ValueError):
        return jsonify({"error": "Valid farmer and full trolley weight are required"}), 400

    if gross <= 0:
        return jsonify({"error": "Full trolley weight must be greater than 0"}), 400

    entry_datetime = str(data.get("entry_datetime") or datetime.now().strftime("%Y-%m-%dT%H:%M")).strip()
    trolley_no = str(data.get("trolley_no", "")).strip()

    db = get_db()
    farmer = db.execute("SELECT id FROM farmers WHERE id = ?", (farmer_id,)).fetchone()
    if not farmer:
        return jsonify({"error": "Farmer not found"}), 404

    try:
        rate = float(data.get("rate")) if data.get("rate") not in (None, "") else get_ongoing_rate(db)
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid rate"}), 400
    if rate < 0:
        return jsonify({"error": "Rate cannot be negative"}), 400

    tare_raw = data.get("tare_weight")
    if tare_raw in (None, ""):
        tid = db.insert_id(
            """
            INSERT INTO trolleys (
                farmer_id, entry_datetime, trolley_no, gross_weight, rate, status
            ) VALUES (?, ?, ?, ?, ?, 'pending')
            """,
            (farmer_id, entry_datetime, trolley_no, gross, rate),
        )
        db.commit()
        return jsonify({"id": tid, "status": "pending"}), 201

    try:
        tare = float(tare_raw)
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid empty trolley weight"}), 400
    if tare < 0 or gross < tare:
        return jsonify({"error": "Empty weight cannot be negative or greater than full weight"}), 400

    manual_cut, cut_err = _parse_manual_cut(data)
    if cut_err:
        return jsonify({"error": cut_err}), 400
    m = calculate_trolley_metrics(gross, tare, rate, manual_cut=manual_cut)
    tid = db.insert_id(
        """
        INSERT INTO trolleys (
            farmer_id, entry_datetime, trolley_no, gross_weight, tare_weight,
            diff_weight, cut_1pct, net_weight, rate, total_amount, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed')
        """,
        (
            farmer_id,
            entry_datetime,
            trolley_no,
            gross,
            tare,
            m["diff_weight"],
            m["cut_1pct"],
            m["net_weight"],
            rate,
            m["total_amount"],
        ),
    )
    db.execute("UPDATE farmers SET last_tare = ? WHERE id = ?", (tare, farmer_id))
    db.execute(
        """
        INSERT INTO settings (key, value) VALUES ('ongoing_rate', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
        """,
        (str(rate),),
    )
    db.commit()
    return jsonify({"id": tid, "status": "completed", **m}), 201


@app.route("/api/trolleys/<int:trolley_id>/tare", methods=["PATCH"])
def api_complete_trolley_tare(trolley_id: int):
    """Set or update empty trolley weight and compute 1% cut + total payment."""
    data = request.get_json(silent=True) or {}
    try:
        tare = float(data.get("tare_weight"))
    except (TypeError, ValueError):
        return jsonify({"error": "Valid empty trolley weight is required"}), 400

    db = get_db()
    tr = db.execute(
        "SELECT id, farmer_id, gross_weight, rate FROM trolleys WHERE id = ?",
        (trolley_id,),
    ).fetchone()
    if not tr:
        return jsonify({"error": "Trolley record not found"}), 404

    gross = float(tr["gross_weight"])
    if tare < 0 or gross < tare:
        return jsonify({"error": "Empty weight cannot be negative or greater than full weight"}), 400

    try:
        rate = float(data.get("rate")) if data.get("rate") not in (None, "") else float(tr["rate"])
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid rate"}), 400
    if rate < 0:
        return jsonify({"error": "Rate cannot be negative"}), 400

    manual_cut, cut_err = _parse_manual_cut(data)
    if cut_err:
        return jsonify({"error": cut_err}), 400
    m = calculate_trolley_metrics(gross, tare, rate, manual_cut=manual_cut)
    db.execute(
        """
        UPDATE trolleys
        SET tare_weight = ?, diff_weight = ?, cut_1pct = ?, net_weight = ?,
            rate = ?, total_amount = ?, status = 'completed'
        WHERE id = ?
        """,
        (
            tare,
            m["diff_weight"],
            m["cut_1pct"],
            m["net_weight"],
            rate,
            m["total_amount"],
            trolley_id,
        ),
    )
    db.execute("UPDATE farmers SET last_tare = ? WHERE id = ?", (tare, tr["farmer_id"]))
    db.commit()
    return jsonify({"ok": True, "status": "completed", **m})


@app.route("/api/trolleys/<int:trolley_id>", methods=["DELETE"])
def api_delete_trolley(trolley_id: int):
    """Delete a trolley record."""
    db = get_db()
    cur = db.execute("DELETE FROM trolleys WHERE id = ?", (trolley_id,))
    db.commit()
    if cur.rowcount == 0:
        return jsonify({"error": "Trolley record not found"}), 404
    return jsonify({"ok": True})


@app.route("/api/farmer-payments", methods=["POST"])
def api_add_farmer_payment():
    """Record a payment made to a farmer."""
    data = request.get_json(silent=True) or {}
    try:
        farmer_id = int(data.get("farmer_id"))
        amount = float(data.get("amount"))
    except (TypeError, ValueError):
        return jsonify({"error": "Valid farmer and amount are required"}), 400

    if amount <= 0:
        return jsonify({"error": "Payment amount must be greater than 0"}), 400

    paid_date = str(data.get("paid_date") or date.today().isoformat()).strip()
    note = str(data.get("note", "")).strip()

    db = get_db()
    farmer = db.execute("SELECT id FROM farmers WHERE id = ?", (farmer_id,)).fetchone()
    if not farmer:
        return jsonify({"error": "Farmer not found"}), 404

    pid = db.insert_id(
        "INSERT INTO farmer_payments (farmer_id, paid_date, amount, note) VALUES (?, ?, ?, ?)",
        (farmer_id, paid_date, amount, note),
    )
    db.commit()
    return jsonify({"id": pid, "ok": True}), 201


@app.route("/api/bhatti/rate", methods=["PATCH"])
def api_update_ongoing_rate():
    """Update the default ongoing sugarcane rate."""
    data = request.get_json(silent=True) or {}
    try:
        rate = float(data.get("ongoing_rate"))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid rate"}), 400
    if rate < 0:
        return jsonify({"error": "Rate cannot be negative"}), 400

    db = get_db()
    db.execute(
        """
        INSERT INTO settings (key, value) VALUES ('ongoing_rate', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
        """,
        (str(rate),),
    )
    db.commit()
    return jsonify({"ok": True, "ongoing_rate": rate})


@app.route("/api/gud-production", methods=["POST"])
def api_add_gud_production():
    """Record daily Gud production & sales by 5/10/20 kg bheli counts and quality."""
    data = request.get_json(silent=True) or {}
    prod_date = str(data.get("prod_date") or date.today().isoformat()).strip()
    quality = str(data.get("quality") or "Desi").strip() or "Desi"
    note = str(data.get("note", "")).strip()
    try:
        b5 = int(data.get("bheli_5kg") or 0)
        b10 = int(data.get("bheli_10kg") or 0)
        b12 = int(data.get("bheli_12kg") or 0)
        b20 = int(data.get("bheli_20kg") or 0)
        s5 = int(data.get("sold_5kg") or 0)
        s10 = int(data.get("sold_10kg") or 0)
        s12 = int(data.get("sold_12kg") or 0)
        s20 = int(data.get("sold_20kg") or 0)
        manual_sold_qtl = float(data.get("gud_sold_qtl") or 0)
        sale_rate = float(data.get("sale_rate") or 0)
        manual_qtl = float(data.get("gud_produced_qtl") or 0)
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid bheli count, quantity, or sale rate"}), 400

    if min(b5, b10, b12, b20, s5, s10, s12, s20, manual_sold_qtl, sale_rate, manual_qtl) < 0:
        return jsonify({"error": "Values cannot be negative"}), 400

    bheli_kg = (b5 * 5) + (b10 * 10) + (b12 * 12) + (b20 * 20)
    if bheli_kg > 0:
        total_kg = float(bheli_kg)
        produced = round(total_kg / 100.0, 3)
    else:
        produced = round(manual_qtl, 3)
        total_kg = round(produced * 100.0, 2)

    sold_bheli_kg = (s5 * 5) + (s10 * 10) + (s12 * 12) + (s20 * 20)
    sold = round(sold_bheli_kg / 100.0, 3) if sold_bheli_kg > 0 else round(manual_sold_qtl, 3)

    if produced == 0 and sold == 0:
        return jsonify({"error": "Enter 5/10/12/20 kg bheli counts made or sold"}), 400

    total_sale = round(sold * sale_rate, 2)
    db = get_db()
    gid = db.insert_id(
        """
        INSERT INTO gud_production (
            prod_date, quality, bheli_5kg, bheli_10kg, bheli_12kg, bheli_20kg, total_kg,
            gud_produced_qtl, sold_5kg, sold_10kg, sold_12kg, sold_20kg, gud_sold_qtl,
            sale_rate, total_sale_amount, note
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            prod_date, quality, b5, b10, b12, b20, total_kg,
            produced, s5, s10, s12, s20, sold,
            sale_rate, total_sale, note,
        ),
    )
    db.commit()
    return jsonify({
        "id": gid,
        "quality": quality,
        "total_kg": total_kg,
        "gud_produced_qtl": produced,
        "gud_sold_qtl": sold,
        "total_sale_amount": total_sale,
    }), 201


@app.route("/api/gud-production/<int:prod_id>", methods=["DELETE"])
def api_delete_gud_production(prod_id: int):
    """Delete a Gud production/sale record."""
    db = get_db()
    cur = db.execute("DELETE FROM gud_production WHERE id = ?", (prod_id,))
    db.commit()
    if cur.rowcount == 0:
        return jsonify({"error": "Record not found"}), 404
    return jsonify({"ok": True})


@app.route("/api/bhatti/export.csv", methods=["GET"])
def api_export_bhatti_csv():
    """Export all sugarcane trolley records as an Excel-compatible UTF-8 CSV."""
    db = get_db()
    rows = db.execute(
        """
        SELECT f.name AS farmer_name, f.phone AS farmer_phone,
               t.entry_datetime, t.trolley_no, t.gross_weight, t.tare_weight,
               t.diff_weight, t.cut_1pct, t.net_weight, t.rate, t.total_amount, t.status
        FROM trolleys t
        JOIN farmers f ON f.id = t.farmer_id
        ORDER BY t.entry_datetime DESC, t.id DESC
        """
    ).fetchall()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Farmer Name",
        "Phone",
        "Date & Time",
        "Trolley No",
        "Full Weight (Qtl)",
        "Empty Weight (Qtl)",
        "Difference (Qtl)",
        "1% Cut (Qtl)",
        "Net Weight (Qtl)",
        "Rate (INR/Qtl)",
        "Total Amount (INR)",
        "Status",
    ])
    for r in rows:
        writer.writerow([
            r["farmer_name"],
            r["farmer_phone"],
            r["entry_datetime"],
            r["trolley_no"] or "",
            r["gross_weight"],
            r["tare_weight"] if r["tare_weight"] is not None else "",
            r["diff_weight"] if r["diff_weight"] is not None else "",
            r["cut_1pct"] if r["cut_1pct"] is not None else "",
            r["net_weight"] if r["net_weight"] is not None else "",
            r["rate"],
            r["total_amount"] if r["total_amount"] is not None else "",
            r["status"],
        ])

    csv_bytes = ("\ufeff" + output.getvalue()).encode("utf-8")
    return Response(
        csv_bytes,
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=gud_bhatti_trolleys.csv"},
    )


@app.route("/api/backup", methods=["GET"])
def api_download_backup():
    """Download a consistent database backup (.db locally, JSON on Postgres/Vercel)."""
    db = get_db()
    if not db.is_postgres:
        with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tmp:
            tmp_path = Path(tmp.name)

        try:
            dst = sqlite3.connect(tmp_path)
            try:
                db.raw.backup(dst)
            finally:
                dst.close()
            data = tmp_path.read_bytes()
        finally:
            tmp_path.unlink(missing_ok=True)

        filename = f"labour_bhatti_backup_{datetime.now().strftime('%Y-%m-%d_%H%M')}.db"
        return Response(
            data,
            mimetype="application/octet-stream",
            headers={"Content-Disposition": f"attachment; filename={filename}"},
        )

    payload = {
        "exported_at": datetime.now().isoformat(),
        "settings": [dict(r) for r in db.execute("SELECT * FROM settings").fetchall()],
        "workers": [dict(r) for r in db.execute("SELECT * FROM workers").fetchall()],
        "attendance": [dict(r) for r in db.execute("SELECT * FROM attendance").fetchall()],
        "week_locks": [dict(r) for r in db.execute("SELECT * FROM week_locks").fetchall()],
        "farmers": [dict(r) for r in db.execute("SELECT * FROM farmers").fetchall()],
        "trolleys": [dict(r) for r in db.execute("SELECT * FROM trolleys").fetchall()],
        "farmer_payments": [dict(r) for r in db.execute("SELECT * FROM farmer_payments").fetchall()],
        "gud_production": [dict(r) for r in db.execute("SELECT * FROM gud_production").fetchall()],
        "labour_payments": [dict(r) for r in db.execute("SELECT * FROM labour_payments").fetchall()],
        "bhatti_expenses": [dict(r) for r in db.execute("SELECT * FROM bhatti_expenses").fetchall()],
        "buyers": [dict(r) for r in db.execute("SELECT * FROM buyers").fetchall()],
        "buyer_sales": [dict(r) for r in db.execute("SELECT * FROM buyer_sales").fetchall()],
        "buyer_payments": [dict(r) for r in db.execute("SELECT * FROM buyer_payments").fetchall()],
    }
    filename = f"labour_bhatti_backup_{datetime.now().strftime('%Y-%m-%d_%H%M')}.json"
    return Response(
        json.dumps(payload, default=str, indent=2),
        mimetype="application/json",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


# ---------------------------------------------------------------------------
# Labour Advances, Operating Expenses, Buyer Udhaar & Overview
# ---------------------------------------------------------------------------

@app.route("/api/labour-payments", methods=["POST"])
def api_add_labour_payment():
    """Record a cash advance or wage payment for a worker."""
    data = request.get_json(silent=True) or {}
    try:
        worker_id = int(data.get("worker_id"))
        amount = float(data.get("amount"))
    except (TypeError, ValueError):
        return jsonify({"error": "Valid worker and amount are required"}), 400
    if amount <= 0:
        return jsonify({"error": "Amount must be greater than 0"}), 400

    paid_date = str(data.get("paid_date") or date.today().isoformat()).strip()
    note = str(data.get("note", "")).strip()

    db = get_db()
    if not db.execute("SELECT id FROM workers WHERE id = ? AND active = 1", (worker_id,)).fetchone():
        return jsonify({"error": "Worker not found"}), 404

    pid = db.insert_id(
        "INSERT INTO labour_payments (worker_id, paid_date, amount, note) VALUES (?, ?, ?, ?)",
        (worker_id, paid_date, amount, note),
    )
    db.commit()
    return jsonify({"id": pid, "ok": True}), 201


@app.route("/api/labour-payments/<int:pay_id>", methods=["DELETE"])
def api_delete_labour_payment(pay_id: int):
    """Delete a labour advance/payment record."""
    db = get_db()
    cur = db.execute("DELETE FROM labour_payments WHERE id = ?", (pay_id,))
    db.commit()
    if cur.rowcount == 0:
        return jsonify({"error": "Payment not found"}), 404
    return jsonify({"ok": True})


@app.route("/api/expenses", methods=["GET"])
def api_list_expenses():
    """List daily bhatti operating expenses."""
    db = get_db()
    rows = db.execute(
        "SELECT id, exp_date, category, amount, note FROM bhatti_expenses ORDER BY exp_date DESC, id DESC"
    ).fetchall()
    items = [
        {
            "id": r["id"],
            "exp_date": r["exp_date"],
            "category": r["category"],
            "amount": float(r["amount"]),
            "note": r["note"] or "",
        }
        for r in rows
    ]
    return jsonify({"total_expenses": round(sum(x["amount"] for x in items), 2), "expenses": items})


@app.route("/api/expenses", methods=["POST"])
def api_add_expense():
    """Add a daily bhatti operating expense."""
    data = request.get_json(silent=True) or {}
    exp_date = str(data.get("exp_date") or date.today().isoformat()).strip()
    category = str(data.get("category") or "Other").strip() or "Other"
    note = str(data.get("note", "")).strip()
    try:
        amount = float(data.get("amount"))
    except (TypeError, ValueError):
        return jsonify({"error": "Valid amount is required"}), 400
    if amount <= 0:
        return jsonify({"error": "Amount must be greater than 0"}), 400

    db = get_db()
    eid = db.insert_id(
        "INSERT INTO bhatti_expenses (exp_date, category, amount, note) VALUES (?, ?, ?, ?)",
        (exp_date, category, amount, note),
    )
    db.commit()
    return jsonify({"id": eid, "ok": True}), 201


@app.route("/api/expenses/<int:exp_id>", methods=["DELETE"])
def api_delete_expense(exp_id: int):
    """Delete an operating expense."""
    db = get_db()
    cur = db.execute("DELETE FROM bhatti_expenses WHERE id = ?", (exp_id,))
    db.commit()
    if cur.rowcount == 0:
        return jsonify({"error": "Expense not found"}), 404
    return jsonify({"ok": True})


@app.route("/api/buyers", methods=["GET"])
def api_list_buyers():
    """List Gud buyers/traders with sales, payments, and pending udhaar balance."""
    db = get_db()
    buyers = db.execute("SELECT id, name, phone FROM buyers ORDER BY id DESC").fetchall()
    sales = db.execute(
        "SELECT id, buyer_id, sale_date, qty_qtl, rate, total_amount, note FROM buyer_sales ORDER BY sale_date DESC, id DESC"
    ).fetchall()
    pays = db.execute(
        "SELECT id, buyer_id, paid_date, amount, note FROM buyer_payments ORDER BY paid_date DESC, id DESC"
    ).fetchall()

    sales_by_b: dict[int, list[dict[str, Any]]] = {}
    for s in sales:
        sales_by_b.setdefault(s["buyer_id"], []).append({
            "id": s["id"],
            "sale_date": s["sale_date"],
            "qty_qtl": float(s["qty_qtl"]),
            "rate": float(s["rate"]),
            "total_amount": float(s["total_amount"]),
            "note": s["note"] or "",
        })

    pays_by_b: dict[int, list[dict[str, Any]]] = {}
    for p in pays:
        pays_by_b.setdefault(p["buyer_id"], []).append({
            "id": p["id"],
            "paid_date": p["paid_date"],
            "amount": float(p["amount"]),
            "note": p["note"] or "",
        })

    buyer_list = []
    total_udhaar = 0.0
    total_buyer_sales = 0.0
    for b in buyers:
        bid = b["id"]
        bs = sales_by_b.get(bid, [])
        bp = pays_by_b.get(bid, [])
        s_sum = round(sum(x["total_amount"] for x in bs), 2)
        p_sum = round(sum(x["amount"] for x in bp), 2)
        bal = round(s_sum - p_sum, 2)
        total_buyer_sales += s_sum
        total_udhaar += bal
        buyer_list.append({
            "id": bid,
            "name": b["name"],
            "phone": b["phone"],
            "total_sales": s_sum,
            "total_paid": p_sum,
            "balance": bal,
            "sales": bs,
            "payments": bp,
        })

    return jsonify({
        "total_buyer_sales": round(total_buyer_sales, 2),
        "total_udhaar": round(total_udhaar, 2),
        "buyers": buyer_list,
    })


@app.route("/api/buyers", methods=["POST"])
def api_add_buyer():
    """Add a Gud buyer/trader."""
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    phone = str(data.get("phone", "")).strip()
    if not name:
        return jsonify({"error": "Buyer name is required"}), 400
    db = get_db()
    bid = db.insert_id("INSERT INTO buyers (name, phone) VALUES (?, ?)", (name, phone))
    db.commit()
    return jsonify({"id": bid, "name": name, "phone": phone}), 201


@app.route("/api/buyers/<int:buyer_id>", methods=["DELETE"])
def api_delete_buyer(buyer_id: int):
    """Delete a buyer and their sales/payment records."""
    db = get_db()
    cur = db.execute("DELETE FROM buyers WHERE id = ?", (buyer_id,))
    db.commit()
    if cur.rowcount == 0:
        return jsonify({"error": "Buyer not found"}), 404
    return jsonify({"ok": True})


@app.route("/api/buyer-sales", methods=["POST"])
def api_add_buyer_sale():
    """Record a Gud sale on credit/cash to a buyer."""
    data = request.get_json(silent=True) or {}
    try:
        buyer_id = int(data.get("buyer_id"))
        qty_qtl = float(data.get("qty_qtl"))
        rate = float(data.get("rate"))
    except (TypeError, ValueError):
        return jsonify({"error": "Valid buyer, quantity, and rate are required"}), 400
    if qty_qtl <= 0 or rate < 0:
        return jsonify({"error": "Quantity must be > 0 and rate >= 0"}), 400

    sale_date = str(data.get("sale_date") or date.today().isoformat()).strip()
    note = str(data.get("note", "")).strip()
    total_amount = round(qty_qtl * rate, 2)

    db = get_db()
    if not db.execute("SELECT id FROM buyers WHERE id = ?", (buyer_id,)).fetchone():
        return jsonify({"error": "Buyer not found"}), 404

    sid = db.insert_id(
        "INSERT INTO buyer_sales (buyer_id, sale_date, qty_qtl, rate, total_amount, note) VALUES (?, ?, ?, ?, ?, ?)",
        (buyer_id, sale_date, qty_qtl, rate, total_amount, note),
    )
    db.commit()
    return jsonify({"id": sid, "total_amount": total_amount}), 201


@app.route("/api/buyer-payments", methods=["POST"])
def api_add_buyer_payment():
    """Record money received from a buyer."""
    data = request.get_json(silent=True) or {}
    try:
        buyer_id = int(data.get("buyer_id"))
        amount = float(data.get("amount"))
    except (TypeError, ValueError):
        return jsonify({"error": "Valid buyer and amount are required"}), 400
    if amount <= 0:
        return jsonify({"error": "Amount must be greater than 0"}), 400

    paid_date = str(data.get("paid_date") or date.today().isoformat()).strip()
    note = str(data.get("note", "")).strip()

    db = get_db()
    if not db.execute("SELECT id FROM buyers WHERE id = ?", (buyer_id,)).fetchone():
        return jsonify({"error": "Buyer not found"}), 404

    pid = db.insert_id(
        "INSERT INTO buyer_payments (buyer_id, paid_date, amount, note) VALUES (?, ?, ?, ?)",
        (buyer_id, paid_date, amount, note),
    )
    db.commit()
    return jsonify({"id": pid, "ok": True}), 201


@app.route("/api/overview", methods=["GET"])
def api_overview():
    """Return Today at a Glance, True Net Profit, and 7-day Recovery trend."""
    db = get_db()
    today_date = date.today()
    today_iso = today_date.isoformat()

    total_workers = db.execute("SELECT COUNT(*) AS c FROM workers WHERE active = 1").fetchone()["c"]
    present_today = db.execute(
        "SELECT COUNT(*) AS c FROM attendance WHERE work_date = ? AND status IN ('present', 'half')",
        (today_iso,),
    ).fetchone()["c"]
    marked_today = db.execute(
        "SELECT COUNT(*) AS c FROM attendance WHERE work_date = ?",
        (today_iso,),
    ).fetchone()["c"]
    unmarked_today = max(0, int(total_workers) - int(marked_today))

    trolleys = db.execute(
        "SELECT entry_datetime, net_weight, total_amount, status FROM trolleys"
    ).fetchall()
    pending_trolleys = sum(1 for t in trolleys if t["status"] == "pending")
    cane_cost = sum(float(t["total_amount"] or 0) for t in trolleys if t["status"] == "completed")
    today_cane_qtl = sum(
        float(t["net_weight"] or 0)
        for t in trolleys
        if t["status"] == "completed" and str(t["entry_datetime"]).startswith(today_iso)
    )

    gud_rows = db.execute(
        "SELECT prod_date, total_kg, gud_produced_qtl, total_sale_amount FROM gud_production"
    ).fetchall()
    today_gud_kg = sum(float(g["total_kg"] or 0) for g in gud_rows if g["prod_date"] == today_iso)
    today_gud_qtl = round(today_gud_kg / 100.0, 2)
    today_recovery = round((today_gud_qtl / today_cane_qtl) * 100.0, 2) if today_cane_qtl > 0 else 0.0
    gud_sales_total = sum(float(g["total_sale_amount"] or 0) for g in gud_rows)

    buyer_sales_total = sum(
        float(r["total_amount"] or 0)
        for r in db.execute("SELECT total_amount FROM buyer_sales").fetchall()
    )

    att_rows = db.execute("SELECT status, rate_applied FROM attendance").fetchall()
    labour_cost = sum(
        STATUS_MULTIPLIER.get(r["status"], 0.0) * float(r["rate_applied"] or 0)
        for r in att_rows
    )
    expenses_cost = sum(
        float(r["amount"] or 0)
        for r in db.execute("SELECT amount FROM bhatti_expenses").fetchall()
    )

    total_revenue = round(gud_sales_total + buyer_sales_total, 2)
    true_net_profit = round(total_revenue - (cane_cost + labour_cost + expenses_cost), 2)

    # 7-day trend
    trend = []
    for i in range(6, -1, -1):
        d_iso = (today_date - timedelta(days=i)).isoformat()
        d_cane = sum(
            float(t["net_weight"] or 0)
            for t in trolleys
            if t["status"] == "completed" and str(t["entry_datetime"]).startswith(d_iso)
        )
        d_gud_qtl = sum(
            float(g["gud_produced_qtl"] or 0)
            for g in gud_rows
            if g["prod_date"] == d_iso
        )
        d_rec = round((d_gud_qtl / d_cane) * 100.0, 2) if d_cane > 0 else 0.0
        trend.append({
            "date": d_iso,
            "label": (today_date - timedelta(days=i)).strftime("%d %b"),
            "cane_qtl": round(d_cane, 2),
            "gud_qtl": round(d_gud_qtl, 2),
            "recovery_pct": d_rec,
        })

    return jsonify({
        "today": {
            "date": today_iso,
            "cane_qtl": round(today_cane_qtl, 2),
            "gud_kg": round(today_gud_kg, 2),
            "gud_qtl": today_gud_qtl,
            "recovery_pct": today_recovery,
            "workers_present": int(present_today),
            "unmarked_workers_today": unmarked_today,
            "total_workers": int(total_workers),
            "pending_trolleys": pending_trolleys,
        },
        "profit": {
            "total_revenue": total_revenue,
            "gud_sales_total": round(gud_sales_total, 2),
            "buyer_sales_total": round(buyer_sales_total, 2),
            "cane_cost": round(cane_cost, 2),
            "labour_cost": round(labour_cost, 2),
            "expenses_cost": round(expenses_cost, 2),
            "true_net_profit": true_net_profit,
        },
        "trend_7d": trend,
    })


@app.route("/api/business", methods=["GET", "PATCH"])
def api_business_profile():
    """Get or update Bhatti business name, address, and phone for receipts and header."""
    db = get_db()
    if request.method == "PATCH":
        data = request.get_json(silent=True) or {}
        for key in ("bhatti_name", "bhatti_address", "bhatti_phone"):
            if key in data:
                val = str(data.get(key) or "").strip()
                db.execute(
                    """
                    INSERT INTO settings (key, value) VALUES (?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value
                    """,
                    (key, val),
                )
        db.commit()

    rows = db.execute(
        "SELECT key, value FROM settings WHERE key IN ('bhatti_name', 'bhatti_address', 'bhatti_phone')"
    ).fetchall()
    mapping = {r["key"]: r["value"] for r in rows}
    return jsonify({
        "bhatti_name": mapping.get("bhatti_name", ""),
        "bhatti_address": mapping.get("bhatti_address", ""),
        "bhatti_phone": mapping.get("bhatti_phone", ""),
    })


if not os.environ.get("VERCEL"):
    init_db()

if __name__ == "__main__":
    init_db()
    app.run(host="127.0.0.1", port=5000, debug=True)
