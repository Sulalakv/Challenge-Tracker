"""Test configuration: isolate every test run on a clean temporary SQLite database.
Never modifies backend/app.db."""
import os
import tempfile

_tmp_dir = tempfile.TemporaryDirectory(prefix="ct-pytest-")
_db_path = os.path.join(_tmp_dir.name, "test.db")

os.environ["ENV"] = "development"
os.environ["DATABASE_URL"] = f"sqlite:///{_db_path}"
os.environ["RATE_LOGIN"] = "5"
os.environ["RATE_REGISTER"] = "1000"
os.environ["RATE_FORGOT"] = "5"
os.environ["RATE_FORGOT_IP"] = "50"
os.environ["RATE_RESET"] = "50"
os.environ["RATE_VERIFY"] = "50"
os.environ["RATE_RESEND"] = "3"
os.environ["RATE_CHANGE_PW"] = "10"
os.environ["RATE_DELETE_ACCOUNT"] = "10"
os.environ["RATE_SYNC"] = "500"
os.environ["ADMIN_TOKEN"] = "test-admin-secret-token"
os.environ["CRON_SECRET"] = "test-cron-secret"
os.environ["VAPID_PUBLIC_KEY"] = "test-vapid-public"
os.environ["VAPID_PRIVATE_KEY"] = "test-vapid-private"

import pytest  # noqa: E402

from app import limiter  # noqa: E402
from app.db import SessionLocal  # noqa: E402
from app.models import AuthToken, Item, PushSent, PushSub, User  # noqa: E402


@pytest.fixture(autouse=True)
def _clean_state():
    """Reset rate-limiter buckets and database rows between tests for determinism."""
    limiter.reset()
    with SessionLocal() as db:
        db.query(PushSent).delete()
        db.query(PushSub).delete()
        db.query(AuthToken).delete()
        db.query(Item).delete()
        db.query(User).delete()
        db.commit()
    yield


def pytest_sessionfinish(session, exitstatus):
    """Dispose SQLAlchemy engine so Windows can cleanly remove the temp SQLite file."""
    from app.db import engine
    engine.dispose()
    _tmp_dir.cleanup()
