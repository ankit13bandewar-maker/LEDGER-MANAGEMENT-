import os
from pathlib import Path

import pytest


@pytest.fixture()
def anon_client(tmp_path: Path):
    db_file = tmp_path / "test_labour.db"
    os.environ["LABOUR_DB_PATH"] = str(db_file)
    os.environ.pop("DATABASE_URL", None)

    import importlib
    from backend import app as app_module

    importlib.reload(app_module)
    app_module.init_db()
    app_module.app.config["TESTING"] = True
    with app_module.app.test_client() as test_client:
        yield test_client


@pytest.fixture()
def client(anon_client):
    res = anon_client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
    assert res.status_code == 200
    return anon_client


def test_weekly_payment_and_monthly_eligibility(client):
    res = client.patch("/api/settings", json={"monthly_min_days": 3})
    assert res.status_code == 200

    res = client.post(
        "/api/workers",
        json={"name": "Suresh", "phone": "9999999999", "daily_rate": 500},
    )
    assert res.status_code == 201
    wid = res.get_json()["id"]

    client.post("/api/attendance", json={"worker_id": wid, "work_date": "2026-12-07", "status": "present"})
    client.post("/api/attendance", json={"worker_id": wid, "work_date": "2026-12-08", "status": "present"})
    client.post("/api/attendance", json={"worker_id": wid, "work_date": "2026-12-09", "status": "half"})
    client.post("/api/attendance", json={"worker_id": wid, "work_date": "2026-12-10", "status": "absent"})

    dash = client.get("/api/dashboard?week=2026-12-07").get_json()
    w = dash["workers"][0]
    assert w["weekly"]["effective_days"] == 2.5
    assert w["weekly"]["total_pay"] == 1250.0
    assert w["monthly"]["eligible"] is False
    assert w["monthly"]["days_remaining"] == 0.5
    assert w["monthly"]["eligible_salary"] is None

    client.post("/api/attendance", json={"worker_id": wid, "work_date": "2026-12-11", "status": "present"})
    dash = client.get("/api/dashboard?week=2026-12-07").get_json()
    w = dash["workers"][0]
    assert w["weekly"]["effective_days"] == 3.5
    assert w["weekly"]["total_pay"] == 1750.0
    assert w["monthly"]["eligible"] is True
    assert w["monthly"]["eligible_salary"] == 1750.0


def test_duplicate_name_and_worker_code_protection(client):
    r1 = client.post("/api/workers", json={"worker_code": "W-01", "name": "Ramesh", "daily_rate": 500})
    assert r1.status_code == 201

    # Exact duplicate name without father/nick should be rejected
    r2 = client.post("/api/workers", json={"name": "Ramesh", "daily_rate": 500})
    assert r2.status_code == 409

    # Duplicate worker_code should be rejected
    r3 = client.post("/api/workers", json={"worker_code": "w-01", "name": "Mahesh", "daily_rate": 500})
    assert r3.status_code == 409

    # Same name distinguished by father_or_nick should succeed
    r4 = client.post(
        "/api/workers",
        json={"name": "Ramesh", "father_or_nick": "S/o Mohan", "daily_rate": 550},
    )
    assert r4.status_code == 201
    assert r4.get_json()["worker_code"] == "#02"


def test_lock_paid_week_and_mark_all_present(client):
    w1 = client.post("/api/workers", json={"name": "Worker 1", "daily_rate": 400}).get_json()["id"]
    w2 = client.post("/api/workers", json={"name": "Worker 2", "daily_rate": 450}).get_json()["id"]

    # Lock week for w1
    lock_res = client.post("/api/weeks/lock", json={"worker_id": w1, "week_start": "2026-12-07", "locked": True})
    assert lock_res.status_code == 200

    # Editing attendance on locked week is blocked
    att_res = client.post("/api/attendance", json={"worker_id": w1, "work_date": "2026-12-08", "status": "present"})
    assert att_res.status_code == 403

    # Mark all present on 2026-12-08 skips locked w1 and marks w2
    bulk_res = client.post("/api/attendance/mark-all-present", json={"work_date": "2026-12-08"})
    assert bulk_res.status_code == 200
    assert bulk_res.get_json()["marked"] == 1
    assert bulk_res.get_json()["skipped_locked"] == 1

    # Unlock week for w1 and verify attendance can now be marked
    client.post("/api/weeks/lock", json={"worker_id": w1, "week_start": "2026-12-07", "locked": False})
    att_res2 = client.post("/api/attendance", json={"worker_id": w1, "work_date": "2026-12-08", "status": "present"})
    assert att_res2.status_code == 200


def test_gud_bhatti_trolley_weighing_and_farmer_payments(client):
    # Add farmer with name & phone
    f_res = client.post("/api/farmers", json={"name": "Harpal Singh", "phone": "9876543210"})
    assert f_res.status_code == 201
    fid = f_res.get_json()["id"]

    # Immediate full + empty trolley weighing
    t1 = client.post(
        "/api/trolleys",
        json={
            "farmer_id": fid,
            "entry_datetime": "2026-12-13T10:30",
            "trolley_no": "T-01",
            "gross_weight": 50.0,
            "tare_weight": 10.0,
            "rate": 350.0,
        },
    )
    assert t1.status_code == 201
    d1 = t1.get_json()
    assert d1["diff_weight"] == 40.0
    assert d1["cut_1pct"] == 0.4
    assert d1["net_weight"] == 39.6
    assert d1["total_amount"] == 13860.0

    # Pending full trolley first, then empty weight later
    t2 = client.post(
        "/api/trolleys",
        json={
            "farmer_id": fid,
            "entry_datetime": "2026-12-13T14:15",
            "trolley_no": "T-02",
            "gross_weight": 60.0,
            "rate": 350.0,
        },
    )
    assert t2.status_code == 201
    assert t2.get_json()["status"] == "pending"
    tid2 = t2.get_json()["id"]

    comp = client.patch(f"/api/trolleys/{tid2}/tare", json={"tare_weight": 10.0})
    assert comp.status_code == 200
    dc = comp.get_json()
    assert dc["diff_weight"] == 50.0
    assert dc["cut_1pct"] == 0.5
    assert dc["net_weight"] == 49.5
    assert dc["total_amount"] == 17325.0

    # Record payment and verify balance
    pay = client.post(
        "/api/farmer-payments",
        json={"farmer_id": fid, "amount": 10000.0, "paid_date": "2026-12-13", "note": "Cash"},
    )
    assert pay.status_code == 201

    bhatti = client.get("/api/bhatti").get_json()
    farmer = bhatti["farmers"][0]
    assert farmer["trolley_count"] == 2
    assert farmer["total_net_weight"] == 89.1
    assert farmer["total_payable"] == 31185.0
    assert farmer["total_paid"] == 10000.0
    assert farmer["balance"] == 21185.0


def test_gud_production_filters_and_csv_export(client):
    fid = client.post("/api/farmers", json={"name": "Gurpreet", "phone": "9811111111"}).get_json()["id"]
    client.post(
        "/api/trolleys",
        json={
            "farmer_id": fid,
            "entry_datetime": "2026-12-13T11:00",
            "trolley_no": "T-09",
            "gross_weight": 50.0,
            "tare_weight": 10.0,
            "rate": 350.0,
        },
    )

    # Record Gud production and sale
    g_res = client.post(
        "/api/gud-production",
        json={
            "prod_date": "2026-12-13",
            "gud_produced_qtl": 5.0,
            "gud_sold_qtl": 4.0,
            "sale_rate": 4200.0,
            "note": "Mandi",
        },
    )
    assert g_res.status_code == 201
    assert g_res.get_json()["total_sale_amount"] == 16800.0

    # Filter by search query and date
    b_match = client.get("/api/bhatti?q=Gurpreet&date_from=2026-12-13&date_to=2026-12-13").get_json()
    assert len(b_match["farmers"]) == 1
    assert b_match["production_summary"]["gud_stock_qtl"] == 1.0
    assert b_match["production_summary"]["total_gud_sales"] == 16800.0

    b_miss = client.get("/api/bhatti?q=Nobody").get_json()
    assert len(b_miss["farmers"]) == 0

    # Export CSV
    csv_res = client.get("/api/bhatti/export.csv")
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.content_type
    csv_text = csv_res.data.decode("utf-8-sig")
    assert "Gurpreet" in csv_text
    assert "13860.0" in csv_text


def test_bheli_jaggery_5_10_20_kg_tracking(client):
    from datetime import date

    today = date.today().isoformat()
    res = client.post(
        "/api/gud-production",
        json={
            "prod_date": today,
            "bheli_5kg": 10,   # 50 kg
            "bheli_10kg": 5,   # 50 kg
            "bheli_20kg": 10,  # 200 kg -> total 300 kg = 3.0 Qtl
            "gud_sold_qtl": 2.0,
            "sale_rate": 4000.0,
            "note": "Today batch",
        },
    )
    assert res.status_code == 201
    data = res.get_json()
    assert data["total_kg"] == 300.0
    assert data["gud_produced_qtl"] == 3.0
    assert data["total_sale_amount"] == 8000.0

    bhatti = client.get("/api/bhatti").get_json()
    ps = bhatti["production_summary"]
    assert ps["today_bheli_5kg"] == 10
    assert ps["today_bheli_10kg"] == 5
    assert ps["today_bheli_20kg"] == 10
    assert ps["today_total_kg"] == 300.0
    assert ps["today_total_qtl"] == 3.0
    assert ps["gud_stock_qtl"] == 1.0


def test_recovery_pct_sold_bheli_sizes_and_quality(client):
    from datetime import date

    today = date.today().isoformat()
    fid = client.post("/api/farmers", json={"name": "Baldev", "phone": "9822222222"}).get_json()["id"]
    # Gross 60 - Tare 10 = 50; 1% cut = 0.5 -> Net cane = 49.5 Qtl (let's use 50.505 or 50 Qtl)
    client.post(
        "/api/trolleys",
        json={
            "farmer_id": fid,
            "entry_datetime": f"{today}T09:00",
            "gross_weight": 60.0,
            "tare_weight": 10.0,
            "rate": 350.0,
        },
    )

    # Produce 10x5kg (50kg), 10x10kg (100kg), 15x20kg (300kg) = 450kg = 4.5 Qtl
    # Sell 4x5kg (20kg) + 5x20kg (100kg) = 120kg = 1.2 Qtl at ₹4000/Qtl = ₹4800
    res = client.post(
        "/api/gud-production",
        json={
            "prod_date": today,
            "quality": "Chakku",
            "bheli_5kg": 10,
            "bheli_10kg": 10,
            "bheli_20kg": 15,
            "sold_5kg": 4,
            "sold_10kg": 0,
            "sold_20kg": 5,
            "sale_rate": 4000.0,
        },
    )
    assert res.status_code == 201
    d = res.get_json()
    assert d["quality"] == "Chakku"
    assert d["gud_produced_qtl"] == 4.5
    assert d["gud_sold_qtl"] == 1.2
    assert d["total_sale_amount"] == 4800.0

    bhatti = client.get("/api/bhatti").get_json()
    ps = bhatti["production_summary"]
    assert ps["stock_bheli_5kg"] == 6
    assert ps["stock_bheli_10kg"] == 10
    assert ps["stock_bheli_20kg"] == 10
    assert ps["today_cane_qtl"] == 49.5
    assert ps["today_recovery_pct"] == round((4.5 / 49.5) * 100.0, 2)


def test_database_backup_download(client):
    client.post("/api/workers", json={"name": "Backup Test", "daily_rate": 500})
    res = client.get("/api/backup")
    assert res.status_code == 200
    assert res.data.startswith(b"SQLite format 3\x00")
    assert "labour_bhatti_backup_" in res.headers.get("Content-Disposition", "")


def test_admin_only_login_and_password_change(anon_client):
    # Unauthenticated API requests are blocked
    assert anon_client.get("/api/dashboard").status_code == 401
    assert anon_client.get("/api/bhatti").status_code == 401

    # Wrong password rejected
    bad = anon_client.post("/api/auth/login", json={"username": "admin", "password": "wrong"})
    assert bad.status_code == 401

    # Valid login succeeds
    ok = anon_client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
    assert ok.status_code == 200
    assert anon_client.get("/api/dashboard").status_code == 200

    # Change password, logout, and verify new password works
    chg = anon_client.post(
        "/api/auth/change-password",
        json={"current_password": "admin123", "new_password": "secret99"},
    )
    assert chg.status_code == 200
    anon_client.post("/api/auth/logout")
    assert anon_client.get("/api/dashboard").status_code == 401
    assert anon_client.post("/api/auth/login", json={"username": "admin", "password": "admin123"}).status_code == 401
    assert anon_client.post("/api/auth/login", json={"username": "admin", "password": "secret99"}).status_code == 200

    # Password recovery using ADMIN_RECOVERY_KEY
    anon_client.post("/api/auth/logout")
    rec_bad = anon_client.post("/api/auth/recover-password", json={"recovery_key": "wrong", "new_password": "newpass"})
    assert rec_bad.status_code == 403
    rec_ok = anon_client.post("/api/auth/recover-password", json={"recovery_key": "bhatti-reset-2026", "new_password": "newpass"})
    assert rec_ok.status_code == 200
    assert anon_client.post("/api/auth/login", json={"username": "admin", "password": "newpass"}).status_code == 200


def test_labour_advances_expenses_buyers_and_overview(client):
    from datetime import date

    today = date.today().isoformat()
    wid = client.post("/api/workers", json={"name": "Karan", "daily_rate": 500}).get_json()["id"]
    client.post("/api/attendance", json={"worker_id": wid, "work_date": today, "status": "present"})
    client.post("/api/labour-payments", json={"worker_id": wid, "paid_date": today, "amount": 200, "note": "Kharcha"})

    dash = client.get("/api/dashboard").get_json()
    w = dash["workers"][0]
    assert w["total_advance"] == 200.0
    assert w["net_balance_payable"] == 300.0

    # Expense
    client.post("/api/expenses", json={"exp_date": today, "category": "Diesel / Power", "amount": 1000, "note": "Gen"})

    # Buyer Udhaar
    bid = client.post("/api/buyers", json={"name": "Gupta Traders", "phone": "9000000000"}).get_json()["id"]
    client.post("/api/buyer-sales", json={"buyer_id": bid, "sale_date": today, "qty_qtl": 2.0, "rate": 4000, "note": "Desi"})
    client.post("/api/buyer-payments", json={"buyer_id": bid, "paid_date": today, "amount": 3000, "note": "UPI"})

    buyers = client.get("/api/buyers").get_json()
    assert buyers["total_buyer_sales"] == 8000.0
    assert buyers["total_udhaar"] == 5000.0

    # Overview True Net Profit: 8000 revenue - (0 cane + 500 labour + 1000 expense) = 6500
    ov = client.get("/api/overview").get_json()
    assert ov["today"]["workers_present"] == 1
    assert ov["profit"]["true_net_profit"] == 6500.0
    assert len(ov["trend_7d"]) == 7


def test_login_rate_limiting_after_five_failures(anon_client):
    for _ in range(5):
        res = anon_client.post("/api/auth/login", json={"username": "admin", "password": "wrong"})
        assert res.status_code == 401

    # 6th attempt is blocked with 429 even with correct password
    blocked = anon_client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
    assert blocked.status_code == 429






