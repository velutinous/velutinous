import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import * as Q from '../src/queue.js';

const opts = { leaseMs: 60000, maxConcurrent: 1 };

test('idempotency key prevents duplicate tasks', () => {
  const db = openDb(':memory:');
  const a = Q.enqueue(db, 'x', { idempotencyKey: 'k' });
  const b = Q.enqueue(db, 'x', { idempotencyKey: 'k' });
  assert.equal(a.id, b.id); assert.equal(b.created, false);
});

test('claim respects the concurrency limit', () => {
  const db = openDb(':memory:');
  Q.enqueue(db, 'x'); Q.enqueue(db, 'x');
  assert.ok(Q.claim(db, 'w', opts));
  assert.equal(Q.claim(db, 'w', opts), null);
});

test('failures retry with backoff, then the task is marked dead', () => {
  const db = openDb(':memory:');
  Q.enqueue(db, 'x', { maxAttempts: 2 });
  let t = Q.claim(db, 'w', opts);
  assert.equal(Q.fail(db, t, new Error('boom'), { retryBaseMs: 1 }).dead, false);
  const row = db.prepare('SELECT * FROM tasks').get();
  assert.equal(row.status, 'queued');
  t = Q.claim(db, 'w', { ...opts, at: new Date(Date.now() + 1000).toISOString() });
  assert.equal(t.attempts, 2);
  assert.equal(Q.fail(db, t, new Error('boom'), { retryBaseMs: 1 }).dead, true);
  assert.equal(db.prepare('SELECT status FROM tasks').get().status, 'dead');
});

test('non-retryable errors go straight to dead', () => {
  const db = openDb(':memory:');
  Q.enqueue(db, 'x', { maxAttempts: 5 });
  const t = Q.claim(db, 'w', opts);
  assert.equal(Q.fail(db, t, new Error('over budget'), { retryBaseMs: 1, retryable: false }).dead, true);
});

test('an expired lease (crashed worker) is recovered', () => {
  const db = openDb(':memory:');
  Q.enqueue(db, 'x');
  Q.claim(db, 'crashed', { ...opts, leaseMs: 1 });
  const later = new Date(Date.now() + 1000).toISOString();
  assert.equal(Q.recoverExpired(db, later), 1);
  const t = Q.claim(db, 'fresh', { ...opts, at: later });
  assert.equal(t.lease_owner, null); // fields from before claim
  assert.equal(db.prepare('SELECT lease_owner FROM tasks').get().lease_owner, 'fresh');
});

test('release returns a task without spending an attempt', () => {
  const db = openDb(':memory:');
  Q.enqueue(db, 'x');
  const t = Q.claim(db, 'w', opts);
  Q.release(db, t, new Date(Date.now() + 60000).toISOString());
  const row = db.prepare('SELECT * FROM tasks').get();
  assert.equal(row.attempts, 0); assert.equal(row.status, 'queued');
});
