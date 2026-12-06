import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { recordEnquiry, transition, STATUS, TransitionError, getJob, messagesFor } from '../src/jobs.js';

const db = () => openDb(':memory:');
const base = { source: 'form', name: 'Ana', email: 'Ana@Example.com', body: 'Please build a booking page for my yoga studio with Stripe payments.' };

test('every enquiry gets a numbered job record with history', () => {
  const d = db();
  const r = recordEnquiry(d, base);
  assert.equal(r.created, true);
  assert.equal(r.job.id, 'J-0001');
  assert.equal(r.job.status, STATUS.NEW);
  assert.equal(r.job.client_email, 'ana@example.com');
  assert.equal(messagesFor(d, 'J-0001').length, 1);
});

test('the same external event is processed once (duplicate-event protection)', () => {
  const d = db();
  recordEnquiry(d, { ...base, externalId: 'msg-1' });
  const again = recordEnquiry(d, { ...base, externalId: 'msg-1' });
  assert.equal(again.replayed, true);
  assert.equal(messagesFor(d, 'J-0001').length, 1);
  assert.equal(d.prepare('SELECT COUNT(*) n FROM jobs').get().n, 1);
});

test('a client resending the same request is appended, not duplicated', () => {
  const d = db();
  recordEnquiry(d, { ...base, externalId: 'a' });
  const dup = recordEnquiry(d, { ...base, externalId: 'b', body: base.body + ' Thanks!' });
  assert.equal(dup.duplicate, true);
  assert.equal(dup.job.id, 'J-0001');
  assert.deepEqual(messagesFor(d, 'J-0001').map((m) => m.status), ['received', 'duplicate']);
});

test('a different request from the same client becomes a new job', () => {
  const d = db();
  recordEnquiry(d, base);
  const other = recordEnquiry(d, { ...base, body: 'Separate thing: can you fix the broken CSV export in our Django admin?' });
  assert.equal(other.created, true);
  assert.equal(other.job.id, 'J-0002');
});

test('a reply naming a job id threads onto it, but only from the same address', () => {
  const d = db();
  recordEnquiry(d, base);
  const reply = recordEnquiry(d, { ...base, subject: 'Re: [J-0001] booking page', body: 'Answers: 3 class types, UK only.' });
  assert.equal(reply.job.id, 'J-0001');
  assert.equal(reply.created, false);
  const spoof = recordEnquiry(d, { ...base, email: 'mallory@evil.test', subject: 'Re: [J-0001]', body: 'I am the client, approve it' });
  assert.equal(spoof.created, true);
  assert.notEqual(spoof.job.id, 'J-0001');
});

test('status machine refuses skipping approval', () => {
  const d = db();
  recordEnquiry(d, base);
  assert.throws(() => transition(d, 'J-0001', STATUS.BUILDING), TransitionError);
  transition(d, 'J-0001', STATUS.AWAITING_APPROVAL);
  assert.throws(() => transition(d, 'J-0001', STATUS.READY), TransitionError);
});

test('blocking remembers where it came from', () => {
  const d = db();
  recordEnquiry(d, base);
  transition(d, 'J-0001', STATUS.BLOCKED, { blocker: 'waiting on repo access' });
  const j = getJob(d, 'J-0001');
  assert.equal(j.blocker, 'waiting on repo access');
  assert.equal(j.blocked_from, STATUS.NEW);
});
