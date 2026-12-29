"""Pytest fixtures providing isolated temporary SQLite databases."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import create_app  # noqa: E402


@pytest.fixture()
def temp_db_path(tmp_path: Path) -> Path:
    return tmp_path / "test_campusops.db"


@pytest.fixture()
def client(temp_db_path: Path) -> TestClient:
    app = create_app(database_path=temp_db_path)
    with TestClient(app) as test_client:
        yield test_client
