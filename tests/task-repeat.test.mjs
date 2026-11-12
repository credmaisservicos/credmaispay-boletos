import test from 'node:test';
import assert from 'node:assert/strict';
import { nextRepeatDue, isRepeatRule } from '../src/lib/operator/task-repeat.ts';

const at = value => new Date(`${value}:00-03:00`);
const iso = date => new Date(date.getTime() - 3 * 3600_000).toISOString().slice(0, 16);

test('repeat steps keep the Brazil local time of day', () => {
  const now = at('2026-01-01T00:00');
  assert.equal(iso(nextRepeatDue(at('2026-11-12T09:00'), 'daily', now)), '2026-11-13T09:00');
  assert.equal(iso(nextRepeatDue(at('2026-11-12T23:30'), 'daily', now)), '2026-11-13T23:30');
  assert.equal(iso(nextRepeatDue(at('2026-11-12T09:00'), 'weekly', now)), '2026-11-19T09:00');
});

test('monthly repeat clamps to the last day of the month and crosses the year', () => {
  const now = at('2026-01-01T00:00');
  assert.equal(iso(nextRepeatDue(at('2026-01-31T10:00'), 'monthly', now)), '2026-02-28T10:00');
  assert.equal(iso(nextRepeatDue(at('2026-12-15T10:00'), 'monthly', now)), '2027-01-15T10:00');
});

test('an overdue repeating reminder skips to the first future date', () => {
  const now = at('2026-11-12T12:00');
  assert.equal(iso(nextRepeatDue(at('2026-11-01T09:00'), 'daily', now)), '2026-11-13T09:00');
  assert.equal(iso(nextRepeatDue(at('2026-10-01T09:00'), 'weekly', now)), '2026-11-19T09:00');
});

test('only known rules are accepted', () => {
  assert.equal(isRepeatRule('daily'), true);
  assert.equal(isRepeatRule('hourly'), false);
  assert.equal(isRepeatRule('toString'), false);
});
