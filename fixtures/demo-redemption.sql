-- LAB ONLY, not migration. This tests a single-use invariant, not approved business policy.
CREATE TABLE demo_redemptions (
 customer_id TEXT NOT NULL, offer_id TEXT NOT NULL, cycle_id TEXT NOT NULL,
 operation_id TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL,
 PRIMARY KEY(customer_id,offer_id,cycle_id)
);
