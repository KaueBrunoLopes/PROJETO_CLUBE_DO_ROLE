import pathlib
import shutil
import sqlite3
import tempfile
import unittest

from scripts.verify_recovery import verify


class RecoveryVerification(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.reference = pathlib.Path(self.tmp.name) / "reference.sqlite"
        self.candidate = pathlib.Path(self.tmp.name) / "candidate.sqlite"
        with sqlite3.connect(self.reference) as db:
            for table in ("purchases", "purchase_payments", "entitlements", "redemptions", "audit_events"):
                db.execute(f"CREATE TABLE {table}(id TEXT PRIMARY KEY, status TEXT)")
                db.execute(f"INSERT INTO {table} VALUES('test-id','VALID')")
        shutil.copyfile(self.reference, self.candidate)

    def tearDown(self):
        self.tmp.cleanup()

    def test_identical_snapshots(self):
        self.assertEqual(verify(self.reference, self.candidate), [])

    def test_missing_purchase_and_redemption(self):
        with sqlite3.connect(self.candidate) as db:
            db.execute("DELETE FROM purchases")
            db.execute("DELETE FROM redemptions")
        findings = verify(self.reference, self.candidate)
        self.assertTrue(any(x.startswith("purchases:") for x in findings))
        self.assertTrue(any(x.startswith("redemptions:") for x in findings))
        self.assertTrue(all("test-id" not in x for x in findings))

    def test_changed_right(self):
        with sqlite3.connect(self.candidate) as db:
            db.execute("UPDATE entitlements SET status='ACTIVE'")
        self.assertTrue(any(x.startswith("entitlements:") for x in verify(self.reference, self.candidate)))

    def test_same_file_is_rejected(self):
        self.assertTrue(verify(self.reference, self.reference))
