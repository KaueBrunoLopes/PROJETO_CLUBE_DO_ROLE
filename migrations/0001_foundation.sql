-- Technical infrastructure only, not commercial tables.
CREATE TABLE IF NOT EXISTS foundation_sessions (
 token_hash TEXT PRIMARY KEY CHECK(length(token_hash)=64),
 principal_ref TEXT NOT NULL CHECK(length(principal_ref) BETWEEN 1 AND 128),
 expires_at INTEGER NOT NULL,
 revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS foundation_sessions_expiry ON foundation_sessions(expires_at);
CREATE TABLE IF NOT EXISTS asaas_event_inbox (
 event_id TEXT PRIMARY KEY CHECK(length(event_id) BETWEEN 1 AND 200),
 event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 100),
 payment_id TEXT NOT NULL CHECK(length(payment_id) BETWEEN 1 AND 128),
 received_at INTEGER NOT NULL,
 processing_state TEXT NOT NULL DEFAULT 'PENDING' CHECK(processing_state IN ('PENDING','PROCESSED','REVIEW'))
);
CREATE INDEX IF NOT EXISTS asaas_inbox_pending ON asaas_event_inbox(processing_state,received_at);
