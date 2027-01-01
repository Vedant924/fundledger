"""Comprehensive backend tests covering Section 12 acceptance checklist."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.services.ai_provider import AIProviderError, generate_plan_suggestion
from app.services.budgeting import (
    ExpenseSnapshot,
    RevisionInfeasibleError,
    compute_deterministic_revision,
)


def test_health_ready(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["database"] == "ready"


def test_create_event_valid_and_invalid(client: TestClient) -> None:
    valid = {
        "title": "Campus Innovation Day",
        "event_date": "2027-02-12",
        "attendance": 100,
        "budget_paise": 2_000_000,
        "requirements": "Venue and presentation equipment are essential.",
    }
    resp = client.post("/api/events", json=valid)
    assert resp.status_code == 201
    created = resp.json()
    assert created["id"] > 0
    assert created["budget_paise"] == 2_000_000
    assert created["created_at"]
    assert created["updated_at"]

    # Zero attendance rejected
    bad_attendance = {**valid, "attendance": 0}
    assert client.post("/api/events", json=bad_attendance).status_code == 422

    # Negative money rejected
    bad_budget = {**valid, "budget_paise": -100}
    assert client.post("/api/events", json=bad_budget).status_code == 422

    # Empty title rejected
    bad_title = {**valid, "title": "   "}
    assert client.post("/api/events", json=bad_title).status_code == 422

    # Malformed date rejected
    bad_date = {**valid, "event_date": "12-02-2027"}
    assert client.post("/api/events", json=bad_date).status_code == 422

    # Missing event returns 404
    assert client.get("/api/events/99999").status_code == 404


def test_manual_plan_exact_paise_persists_across_restart(temp_db_path: Path) -> None:
    app1 = create_app(database_path=temp_db_path)
    with TestClient(app1) as c1:
        ev = c1.post(
            "/api/events",
            json={
                "title": "Precision Budget Check",
                "event_date": "2027-03-10",
                "attendance": 40,
                "budget_paise": 500_000,  # ₹5,000.00 minimum workspace budget
                "requirements": "Sound system essential.",
            },
        ).json()

        plan_resp = c1.post(
            f"/api/events/{ev['id']}/plans",
            json={
                "mode": "manual",
                "summary": "Testing exact integer paise math.",
                "expenses": [
                    {
                        "name": "Sound",
                        "amount_paise": 166_666,
                        "essential": True,
                        "priority": 1,
                        "reason": "Exact paise check",
                        "min_amount_paise": 166_666,
                    },
                    {
                        "name": "Snacks",
                        "amount_paise": 166_666,
                        "essential": False,
                        "priority": 3,
                        "reason": "Exact paise check",
                        "min_amount_paise": 0,
                    },
                    {
                        "name": "Prints",
                        "amount_paise": 166_668,
                        "essential": False,
                        "priority": 4,
                        "reason": "Exact paise check",
                        "min_amount_paise": 0,
                    },
                ],
                "tasks": [
                    {
                        "title": "Book mic",
                        "owner_role": "Tech lead",
                        "due_date": "2027-03-08",
                    }
                ],
            },
        )
        assert plan_resp.status_code == 201
        plan = plan_resp.json()
        assert plan["total_paise"] == 500_000
        assert plan["remaining_paise"] == 0
        assert plan["feasible"] is True
        plan_id = plan["id"]

    # Simulate fresh process restart on same SQLite file
    app2 = create_app(database_path=temp_db_path)
    with TestClient(app2) as c2:
        loaded = c2.get(f"/api/plans/{plan_id}")
        assert loaded.status_code == 200
        body = loaded.json()
        assert body["total_paise"] == 500_000
        assert body["remaining_paise"] == 0
        assert len(body["expenses"]) == 3
        assert len(body["tasks"]) == 1


def test_task_date_after_event_rejected(client: TestClient) -> None:
    ev = client.post(
        "/api/events",
        json={
            "title": "Date Guard Event",
            "event_date": "2027-02-12",
            "attendance": 50,
            "budget_paise": 500_000,
            "requirements": "",
        },
    ).json()

    resp = client.post(
        f"/api/events/{ev['id']}/plans",
        json={
            "mode": "manual",
            "summary": "Bad task date",
            "expenses": [
                {
                    "name": "Venue",
                    "amount_paise": 200_000,
                    "essential": True,
                    "priority": 1,
                }
            ],
            "tasks": [
                {
                    "title": "Too late task",
                    "owner_role": "Logistics",
                    "due_date": "2027-02-13",
                }
            ],
        },
    )
    assert resp.status_code == 422
    assert "after the event date" in resp.json()["message"].lower()


def test_demo_load_idempotent_and_20k_to_12k_revision(client: TestClient) -> None:
    r1 = client.post("/api/events/load-demo")
    assert r1.status_code == 201
    ev1 = r1.json()

    # Repeated click must not duplicate
    r2 = client.post("/api/events/load-demo")
    assert r2.status_code == 200
    ev2 = r2.json()
    assert ev1["id"] == ev2["id"]
    assert len(client.get("/api/events").json()) == 1

    v1 = ev1["latest_plan"]
    assert v1["budget_paise"] == 2_000_000
    assert v1["total_paise"] == 2_000_000
    assert v1["generation_mode"] == "demo"

    # Revise ₹20,000 -> ₹12,000
    rev_resp = client.post(
        f"/api/plans/{v1['id']}/revisions",
        json={"budget_paise": 1_200_000, "reason": "Funding reduced"},
    )
    assert rev_resp.status_code == 201
    rev = rev_resp.json()
    v2 = rev["plan"]

    assert v2["version_number"] == 2
    assert v2["parent_id"] == v1["id"]
    assert v2["budget_paise"] == 1_200_000
    assert v2["total_paise"] == 1_200_000
    assert v2["remaining_paise"] == 0
    assert v2["feasible"] is True
    assert rev["savings_paise"] == 800_000

    by_name = {e["name"]: e["amount_paise"] for e in v2["expenses"]}
    assert by_name == {
        "Venue": 500_000,
        "Equipment": 300_000,
        "Refreshments": 250_000,
        "Decorations": 50_000,
        "Promotion": 100_000,
    }

    # Original v1 data must remain completely untouched
    v1_after = client.get(f"/api/plans/{v1['id']}").json()
    assert v1_after["total_paise"] == 2_000_000
    assert v1_after["is_latest"] is False
    v1_by_name = {e["name"]: e["amount_paise"] for e in v1_after["expenses"]}
    assert v1_by_name["Refreshments"] == 600_000


def test_revision_rejects_below_essentials_and_minimums(client: TestClient) -> None:
    ev = client.post("/api/events/load-demo").json()
    v1_id = ev["latest_plan"]["id"]

    # Essentials total is ₹8,000 (800,000 paise); propose ₹7,000
    resp_ess = client.post(
        f"/api/plans/{v1_id}/revisions",
        json={"budget_paise": 700_000, "reason": "Severe cut"},
    )
    assert resp_ess.status_code == 422
    err = resp_ess.json()
    assert err["reason_code"] == "essentials_exceed_budget"
    assert err["shortfall_paise"] == 100_000

    # Optional minimums sum to ₹12,000 total; propose ₹10,000
    resp_min = client.post(
        f"/api/plans/{v1_id}/revisions",
        json={"budget_paise": 1_000_000, "reason": "Tight cut"},
    )
    assert resp_min.status_code == 422
    err_min = resp_min.json()
    assert err_min["reason_code"] == "minimums_prevent_fit"
    assert err_min["shortfall_paise"] == 200_000

    # Confirm no infeasible version was saved
    detail = client.get(f"/api/events/{ev['id']}").json()
    assert len(detail["versions"]) == 1


def test_deterministic_revision_unit_service_tie_breaking() -> None:
    expenses = [
        ExpenseSnapshot("Core", 400_000, True, 1, "Essential", 400_000, 0),
        ExpenseSnapshot("Opt A", 200_000, False, 5, "Cut first", 0, 1),
        ExpenseSnapshot("Opt B", 300_000, False, 5, "Bigger headroom", 0, 2),
    ]
    res = compute_deterministic_revision(
        source_expenses=expenses, new_budget_paise=700_000
    )
    assert res.savings_paise == 200_000
    # Same priority 5 -> Opt B has larger reducible headroom (300k vs 200k)
    by_name = {e.name: e.amount_paise for e in res.revised_expenses}
    assert by_name["Core"] == 400_000
    assert by_name["Opt B"] == 100_000
    assert by_name["Opt A"] == 200_000

    with pytest.raises(RevisionInfeasibleError) as exc_info:
        compute_deterministic_revision(
            source_expenses=expenses, new_budget_paise=300_000
        )
    assert exc_info.value.shortfall_paise == 100_000


def test_review_lifecycle_frozen_versions_and_stale_guards(client: TestClient) -> None:
    ev = client.post("/api/events/load-demo").json()
    v1_id = ev["latest_plan"]["id"]

    # Cannot approve a draft
    assert (
        client.post(f"/api/plans/{v1_id}/reviews", json={"decision": "approved"}).status_code
        == 409
    )

    # Submit feasible v1 -> pending
    sub = client.post(
        f"/api/plans/{v1_id}/reviews", json={"decision": "submitted", "comment": "Ready"}
    )
    assert sub.status_code == 200
    assert sub.json()["plan"]["status"] == "pending"

    # Frozen pending version cannot be overwritten via PUT
    put_frozen = client.put(
        f"/api/plans/{v1_id}",
        json={"summary": "hack", "budget_paise": 2_000_000, "expenses": [], "tasks": []},
    )
    assert put_frozen.status_code == 409

    # changes_requested requires a comment
    no_comment = client.post(
        f"/api/plans/{v1_id}/reviews",
        json={"decision": "changes_requested", "comment": "   "},
    )
    assert no_comment.status_code == 422

    # Request changes with comment succeeds
    cr = client.post(
        f"/api/plans/{v1_id}/reviews",
        json={
            "decision": "changes_requested",
            "comment": "Please cut budget to ₹12,000.",
        },
    )
    assert cr.status_code == 200
    assert cr.json()["plan"]["status"] == "changes_requested"

    # Create v2 draft revised to ₹12,000
    v2 = client.post(
        f"/api/plans/{v1_id}/revisions",
        json={"budget_paise": 1_200_000, "reason": "Faculty requested cut"},
    ).json()["plan"]
    v2_id = v2["id"]

    # Reviewing superseded v1 must fail with 409
    assert (
        client.post(
            f"/api/plans/{v1_id}/reviews", json={"decision": "submitted"}
        ).status_code
        == 409
    )

    # Submit & approve v2
    assert (
        client.post(
            f"/api/plans/{v2_id}/reviews", json={"decision": "submitted"}
        ).status_code
        == 200
    )
    app_resp = client.post(
        f"/api/plans/{v2_id}/reviews",
        json={"decision": "approved", "comment": "Looks feasible."},
    )
    assert app_resp.status_code == 200
    assert app_resp.json()["plan"]["status"] == "approved"

    # History preserved per exact version
    v1_hist = client.get(f"/api/plans/{v1_id}/reviews").json()
    assert [r["decision"] for r in v1_hist] == ["submitted", "changes_requested"]
    v2_hist = client.get(f"/api/plans/{v2_id}/reviews").json()
    assert [r["decision"] for r in v2_hist] == ["submitted", "approved"]

    # Editing approved v2 directly via PUT blocked with 409
    assert (
        client.put(
            f"/api/plans/{v2_id}",
            json={"summary": "edit", "budget_paise": 1_200_000, "expenses": [], "tasks": []},
        ).status_code
        == 409
    )


def test_cannot_submit_infeasible_draft(client: TestClient) -> None:
    ev = client.post(
        "/api/events",
        json={
            "title": "Overbudget Event",
            "event_date": "2027-04-01",
            "attendance": 30,
            "budget_paise": 500_000,
            "requirements": "Room",
        },
    ).json()
    plan = client.post(
        f"/api/events/{ev['id']}/plans",
        json={
            "mode": "manual",
            "summary": "Over budget",
            "expenses": [
                {"name": "Room", "amount_paise": 600_000, "essential": True, "priority": 1}
            ],
            "tasks": [],
        },
    ).json()
    assert plan["feasible"] is False
    resp = client.post(f"/api/plans/{plan['id']}/reviews", json={"decision": "submitted"})
    assert resp.status_code == 409


def test_event_update_spawns_new_draft_when_plan_exists(client: TestClient) -> None:
    ev = client.post("/api/events/load-demo").json()
    v1_id = ev["latest_plan"]["id"]

    updated = client.put(
        f"/api/events/{ev['id']}",
        json={
            "title": ev["title"],
            "event_date": ev["event_date"],
            "attendance": 120,
            "budget_paise": 1_800_000,
            "requirements": ev["requirements"],
        },
    )
    assert updated.status_code == 200
    detail = updated.json()
    assert len(detail["versions"]) == 2
    assert detail["latest_plan"]["version_number"] == 2
    assert detail["latest_plan"]["parent_id"] == v1_id
    assert detail["latest_plan"]["budget_paise"] == 1_800_000
    assert detail["latest_plan"]["status"] == "draft"


def test_ai_provider_missing_credentials_timeout_and_malformed(tmp_path: Path) -> None:
    missing_cfg = Settings(
        database_path=tmp_path / "x.db",
        frontend_dist_dir=tmp_path,
        ai_provider="",
        ai_model="",
        ai_api_key="",
        ai_timeout_seconds=5.0,
        cors_origins=(),
    )
    with pytest.raises(AIProviderError) as e_cred:
        generate_plan_suggestion(
            title="Test",
            event_date=date(2027, 2, 12),
            attendance=50,
            budget_paise=500_000,
            requirements="Venue",
            settings=missing_cfg,
        )
    assert e_cred.value.code == "credentials_unavailable"

    cfg = Settings(
        database_path=tmp_path / "x.db",
        frontend_dist_dir=tmp_path,
        ai_provider="gemini",
        ai_model="gemini-2.5-flash",
        ai_api_key="fake-key-for-mock-test",
        ai_timeout_seconds=2.0,
        cors_origins=(),
    )

    with patch("app.services.ai_provider.httpx.post", side_effect=httpx.TimeoutException("timed out")):
        with pytest.raises(AIProviderError) as e_timeout:
            generate_plan_suggestion(
                title="Test",
                event_date=date(2027, 2, 12),
                attendance=50,
                budget_paise=500_000,
                requirements="Venue",
                settings=cfg,
            )
        assert e_timeout.value.code == "timeout"

    with patch("app.services.ai_provider._call_gemini", return_value="not json at all"):
        with pytest.raises(AIProviderError) as e_bad:
            generate_plan_suggestion(
                title="Test",
                event_date=date(2027, 2, 12),
                attendance=50,
                budget_paise=500_000,
                requirements="Venue",
                settings=cfg,
            )
        assert e_bad.value.code == "malformed_response"

    valid_json = json.dumps(
        {
            "summary": "Mocked AI plan",
            "expenses": [
                {
                    "name": "Venue",
                    "amount_paise": 300_000,
                    "essential": True,
                    "priority": 1,
                    "reason": "Main hall",
                    "min_amount_paise": 300_000,
                }
            ],
            "tasks": [
                {
                    "title": "Confirm hall",
                    "owner_role": "Logistics",
                    "due_date": "2027-02-10",
                }
            ],
        }
    )
    with patch("app.services.ai_provider._call_gemini", return_value=valid_json):
        plan = generate_plan_suggestion(
            title="Test",
            event_date=date(2027, 2, 12),
            attendance=50,
            budget_paise=500_000,
            requirements="Venue",
            settings=cfg,
        )
        assert plan.summary == "Mocked AI plan"
        assert plan.expenses[0].amount_paise == 300_000


def test_delete_event_and_404(client: TestClient) -> None:
    ev = client.post("/api/events/load-demo").json()
    ev_id = ev["id"]

    del_resp = client.delete(f"/api/events/{ev_id}")
    assert del_resp.status_code == 200
    assert del_resp.json()["deleted"] is True

    assert client.get(f"/api/events/{ev_id}").status_code == 404
    assert client.delete(f"/api/events/{ev_id}").status_code == 404


def test_toggle_task_completion_on_approved_plan(client: TestClient) -> None:
    ev = client.post("/api/events/load-demo").json()
    v1_id = ev["latest_plan"]["id"]
    task_id = ev["latest_plan"]["tasks"][0]["id"]

    # Submit and approve v1
    assert (
        client.post(f"/api/plans/{v1_id}/reviews", json={"decision": "submitted"}).status_code
        == 200
    )
    assert (
        client.post(f"/api/plans/{v1_id}/reviews", json={"decision": "approved"}).status_code
        == 200
    )

    # Toggle task completion without mutating frozen budget
    patch_resp = client.patch(
        f"/api/plans/{v1_id}/tasks/{task_id}", json={"completed": True}
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["completed"] is True

    reloaded = client.get(f"/api/plans/{v1_id}").json()
    assert reloaded["status"] == "approved"
    assert reloaded["total_paise"] == 2_000_000
    matched = [t for t in reloaded["tasks"] if t["id"] == task_id][0]
    assert matched["completed"] is True

    # Missing task returns 404
    assert (
        client.patch(f"/api/plans/{v1_id}/tasks/99999", json={"completed": True}).status_code
        == 404
    )


def test_compare_versions_and_cross_event_guard(client: TestClient) -> None:
    ev = client.post("/api/events/load-demo").json()
    v1_id = ev["latest_plan"]["id"]
    v2 = client.post(
        f"/api/plans/{v1_id}/revisions",
        json={"budget_paise": 1_200_000, "reason": "Funding cut"},
    ).json()["plan"]
    v2_id = v2["id"]

    # Edit v2 to add a new expense & remove Promotion
    updated_expenses = [
        {
            "name": e["name"],
            "amount_paise": e["amount_paise"],
            "essential": e["essential"],
            "priority": e["priority"],
            "reason": e["reason"],
            "min_amount_paise": e["min_amount_paise"],
        }
        for e in v2["expenses"]
        if e["name"] != "Promotion"
    ]
    updated_expenses.append(
        {
            "name": "Certificates",
            "amount_paise": 100_000,
            "essential": False,
            "priority": 4,
            "reason": "Digital certificate design",
            "min_amount_paise": 0,
        }
    )
    updated_tasks = [
        {
            "title": t["title"],
            "owner_role": t["owner_role"],
            "due_date": t["due_date"],
            "completed": t["completed"],
        }
        for t in v2["tasks"]
    ]
    updated_tasks.append(
        {
            "title": "Design e-certificates",
            "owner_role": "Media lead",
            "due_date": "2027-02-10",
            "completed": False,
        }
    )
    assert (
        client.put(
            f"/api/plans/{v2_id}",
            json={
                "summary": v2["summary"],
                "budget_paise": v2["budget_paise"],
                "expenses": updated_expenses,
                "tasks": updated_tasks,
            },
        ).status_code
        == 200
    )

    cmp_resp = client.get(f"/api/plans/{v1_id}/compare/{v2_id}")
    assert cmp_resp.status_code == 200
    cmp_data = cmp_resp.json()
    assert cmp_data["budget_delta_paise"] == -800_000
    assert cmp_data["total_delta_paise"] == -800_000

    by_exp = {d["name"]: d for d in cmp_data["expense_diffs"]}
    assert by_exp["Venue"]["status"] == "unchanged"
    assert by_exp["Refreshments"]["status"] == "changed"
    assert by_exp["Refreshments"]["delta_paise"] == -350_000
    assert by_exp["Promotion"]["status"] == "removed"
    assert by_exp["Certificates"]["status"] == "added"

    by_task = {d["title"]: d for d in cmp_data["task_diffs"]}
    assert by_task["Design e-certificates"]["status"] == "added"

    # Cross-event comparison rejected with 422
    other_ev = client.post(
        "/api/events",
        json={
            "title": "Other Event",
            "event_date": "2027-05-01",
            "attendance": 50,
            "budget_paise": 500_000,
            "requirements": "",
        },
    ).json()
    other_plan = client.post(
        f"/api/events/{other_ev['id']}/plans",
        json={"mode": "manual", "summary": "Other", "expenses": [], "tasks": []},
    ).json()
    assert client.get(f"/api/plans/{v1_id}/compare/{other_plan['id']}").status_code == 422


def test_showcase_seed_idempotent_and_insights_analytics(client: TestClient) -> None:
    s1 = client.post("/api/events/load-showcase")
    assert s1.status_code == 200
    assert s1.json()["created_count"] == 3

    # Second click creates 0 duplicates
    s2 = client.post("/api/events/load-showcase")
    assert s2.status_code == 200
    assert s2.json()["created_count"] == 0

    events = client.get("/api/events").json()
    assert len(events) == 3

    # Revise Campus Innovation Day v1 -> ₹12,000 so insights reports ₹8,000 saved
    demo_ev = [e for e in events if e["title"] == "Campus Innovation Day"][0]
    rev_resp = client.post(
        f"/api/plans/{demo_ev['latest_plan_id']}/revisions",
        json={"budget_paise": 1_200_000, "reason": "Showcase funding cut"},
    )
    assert rev_resp.status_code == 201

    insights_resp = client.get("/api/events/insights")
    assert insights_resp.status_code == 200
    ins = insights_resp.json()

    assert ins["total_events"] == 3
    assert ins["total_versions"] == 4
    assert ins["status_counts"]["draft"] == 1
    assert ins["status_counts"]["pending"] == 1
    assert ins["status_counts"]["approved"] == 1
    assert ins["total_saved_via_revisions_paise"] == 800_000
    assert ins["tasks_total"] == 12
    assert ins["tasks_completed"] == 4
    assert ins["task_completion_pct"] == 33


def test_optional_people_allocations_and_actual_spending(client: TestClient) -> None:
    event = client.post('/api/events', json={
        'title': 'Community team', 'event_date': '2027-06-01',
        'budget_paise': 1_000_000, 'requirements': 'Shared operating budget',
    })
    assert event.status_code == 201
    event_id = event.json()['id']
    assert client.get(f'/api/events/{event_id}/ledger').json()['members'] == []

    person = client.post(f'/api/events/{event_id}/members', json={'name': 'Asha', 'allocation_paise': 300_000})
    assert person.status_code == 201
    person_id = person.json()['id']
    spend = client.post(f'/api/events/{event_id}/spending', json={
        'description': 'Train tickets', 'category': 'Travel',
        'amount_paise': 125_000, 'spent_on': '2027-05-01', 'member_id': person_id,
    })
    assert spend.status_code == 201
    ledger = client.get(f'/api/events/{event_id}/ledger').json()
    assert ledger['spent_paise'] == 125_000
    assert ledger['remaining_paise'] == 875_000
    assert ledger['members'][0]['remaining_paise'] == 175_000
    assert ledger['by_category'] == [{'name': 'Travel', 'amount_paise': 125_000}]

    assert client.post(f'/api/events/{event_id}/spending', json={
        'description': 'Too much', 'category': 'Travel', 'amount_paise': 200_000,
        'spent_on': '2027-05-02', 'member_id': person_id,
    }).status_code == 422
    assert client.put(f'/api/events/{event_id}/members/{person_id}', json={
        'name': 'Asha', 'allocation_paise': 100_000,
    }).status_code == 422
    changed = client.put(f'/api/events/{event_id}/spending/{spend.json()["id"]}', json={
        'description': 'Train tickets updated', 'category': 'Travel',
        'amount_paise': 100_000, 'spent_on': '2027-05-01', 'member_id': person_id,
    })
    assert changed.status_code == 200
    assert client.get(f'/api/events/{event_id}/ledger').json()['spent_paise'] == 100_000


