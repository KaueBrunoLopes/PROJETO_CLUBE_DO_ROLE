import sqlite3
import pathlib
import tempfile
import concurrent.futures
import unittest
ROOT=pathlib.Path(__file__).resolve().parents[2]
class FoundationTests(unittest.TestCase):
    def test_inbox_unique_and_sessions(self):
        db=sqlite3.connect(':memory:')
        db.executescript((ROOT/'migrations/0001_foundation.sql').read_text())
        stmt='INSERT INTO asaas_event_inbox(event_id,event_type,payment_id,received_at) VALUES(?,?,?,?) ON CONFLICT(event_id) DO NOTHING'
        db.execute(stmt,('evt_demo','PAYMENT_RECEIVED','pay_demo',1))
        db.execute(stmt,('evt_demo','PAYMENT_RECEIVED','pay_demo',2))
        self.assertEqual(db.execute('SELECT COUNT(*) FROM asaas_event_inbox').fetchone()[0],1)
        db.execute('INSERT INTO foundation_sessions VALUES(?,?,?,NULL)',('a'*64,'demo',100))
        db.execute('UPDATE foundation_sessions SET revoked_at=50')
        self.assertEqual(db.execute('SELECT COUNT(*) FROM foundation_sessions WHERE revoked_at IS NULL AND expires_at>40').fetchone()[0],0)
        db.close()
    def test_concurrent_single_use_lab(self):
        with tempfile.TemporaryDirectory() as folder:
            path=str(pathlib.Path(folder)/'lab.db')
            with sqlite3.connect(path) as db:
                db.executescript((ROOT/'fixtures/demo-redemption.sql').read_text())
            def consume(n):
                with sqlite3.connect(path,timeout=10) as db:
                    cursor=db.execute('INSERT INTO demo_redemptions VALUES(?,?,?,?,?) ON CONFLICT(customer_id,offer_id,cycle_id) DO NOTHING',('demo_c','demo_o','demo_cycle',f'op_{n}',n))
                    return cursor.rowcount
            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
                self.assertEqual(sum(pool.map(consume,range(20))),1)
if __name__=='__main__':
    unittest.main()
