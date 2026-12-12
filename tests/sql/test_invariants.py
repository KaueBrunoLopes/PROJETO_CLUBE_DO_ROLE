"""Invariantes do banco testadas com conexões SQLite reais e concorrentes (D1 é SQLite)."""
import concurrent.futures
import pathlib
import sqlite3
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
MIGRATIONS = sorted((ROOT / 'migrations').glob('*.sql'))

SEED = """
INSERT INTO cities(id,slug,name,uf,timezone,created_at) VALUES('c','tres-lagoas','Três Lagoas','MS','America/Campo_Grande',0);
INSERT INTO editions(id,city_id,name,sale_starts_at,sale_ends_at,valid_from,valid_until,price_cents,status,created_at,updated_at)
  VALUES('e','c','Edição',0,500,0,1000,12000,'PUBLISHED',0,0);
INSERT INTO users(id,email,created_at) VALUES('u','u@x.com',0),('op','op@x.com',0);
INSERT INTO entitlements(id,user_id,edition_id,city_id,source,status,valid_from,valid_until,created_at,updated_at)
  VALUES('ent','u','e','c','COURTESY','ACTIVE',0,1000,0,0);
INSERT INTO partners(id,name,category_id,created_at,updated_at) VALUES('p','Bar','cat_bares',0,0);
INSERT INTO locations(id,partner_id,city_id,name,address,created_at,updated_at) VALUES('l','p','c','Centro','Rua 1',0,0);
INSERT INTO offers(id,partner_id,city_id,status,created_at,updated_at) VALUES('o','p','c','PUBLISHED',0,0);
INSERT INTO offer_versions(id,offer_id,version,title,type,usage_limit,created_at) VALUES('v','o',1,'Chopp em dobro','2POR1',1,0);
UPDATE offers SET current_version_id='v';
INSERT INTO offer_locations VALUES('o','l');
INSERT INTO user_roles(id,user_id,role,location_id,granted_at) VALUES('r','op','OPERATOR','l',0);
"""


def challenge(db, i):
    db.execute("""INSERT INTO redemption_challenges(id,token_hash,short_code,user_id,entitlement_id,offer_id,offer_version_id,status,expires_at,created_at)
      VALUES(?,?,?,?,?,?,?,'ISSUED',900,0)""", (f'ch{i}', f'{i:064x}', f'C{i:05d}', 'u', 'ent', 'o', 'v'))


def consume(path, challenge_id, n):
    """Mesmo par de comandos do batch de confirmação no Worker."""
    db = sqlite3.connect(path, timeout=10, isolation_level=None)
    try:
        db.execute('BEGIN IMMEDIATE')
        cur = db.execute("UPDATE redemption_challenges SET status='USED',nonce=?,used_at=10 WHERE id=? AND status='ISSUED' AND expires_at>10", (f'n{n}', challenge_id))
        db.execute("""INSERT INTO redemptions(id,user_id,entitlement_id,edition_id,offer_id,offer_version_id,location_id,operator_user_id,challenge_id,challenge_nonce,
            usage_limit,use_number,idempotency_key,request_hash,receipt_code,snapshot_json,created_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,1,(SELECT coalesce(max(use_number),0)+1 FROM redemptions WHERE user_id='u' AND offer_id='o' AND edition_id='e'),?,?,?,?,10)""",
                   (f'r{n}', 'u', 'ent', 'e', 'o', 'v', 'l', 'op', challenge_id, f'n{n}', f'idem-{n:012d}', 'h', f'RC{n:06d}', '{}'))
        db.execute('COMMIT')
        return 1 if cur.rowcount else 0
    except sqlite3.DatabaseError:
        db.execute('ROLLBACK')
        return 0
    finally:
        db.close()


class RedemptionInvariants(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = str(pathlib.Path(self.tmp.name) / 'db.sqlite')
        with sqlite3.connect(self.path) as db:
            db.execute('PRAGMA journal_mode=WAL')
            for m in MIGRATIONS:
                db.executescript(m.read_text())
            db.executescript(SEED)
            for i in range(4):
                challenge(db, i)

    def tearDown(self):
        self.tmp.cleanup()

    def count(self, sql):
        with sqlite3.connect(self.path) as db:
            return db.execute(sql).fetchone()[0]

    def test_concurrent_confirmations_single_use(self):
        jobs = [(f'ch{n % 4}', n) for n in range(40)]
        with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
            ok = sum(pool.map(lambda a: consume(self.path, *a), jobs))
        self.assertEqual(ok, 1)
        self.assertEqual(self.count('SELECT COUNT(*) FROM redemptions'), 1)
        # Desafios que falharam voltam a ISSUED (rollback), nenhum fica consumido sem resgate.
        self.assertEqual(self.count("SELECT COUNT(*) FROM redemption_challenges WHERE status='USED'"), 1)

    def test_insert_without_consumed_challenge_is_rejected(self):
        db = sqlite3.connect(self.path)
        with self.assertRaisesRegex(sqlite3.DatabaseError, 'CHALLENGE_NOT_CONSUMED'):
            db.execute("""INSERT INTO redemptions(id,user_id,entitlement_id,edition_id,offer_id,offer_version_id,location_id,operator_user_id,challenge_id,challenge_nonce,
              usage_limit,use_number,idempotency_key,request_hash,receipt_code,snapshot_json,created_at)
              VALUES('x','u','ent','e','o','v','l','op','ch0','forjado',1,1,'idem-000000000000x','h','RCX','{}',10)""")
        db.close()

    def test_audit_is_append_only(self):
        db = sqlite3.connect(self.path)
        db.execute("INSERT INTO audit_events(id,at,action,entity) VALUES('a',1,'X','y')")
        with self.assertRaises(sqlite3.DatabaseError):
            db.execute("UPDATE audit_events SET action='Z'")
        with self.assertRaises(sqlite3.DatabaseError):
            db.execute('DELETE FROM audit_events')
        db.close()


if __name__ == '__main__':
    unittest.main()
