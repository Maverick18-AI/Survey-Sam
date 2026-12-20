import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startJob, hasWork, workSummary, jobTitle, sortJobs, filterJobs } from '../js/jobs.js';
import { newJob } from '../js/store.js';

test('a new job takes the name, number, client, location, units and directions from the form', () => {
  const j = startJob({ name: ' Smith boundary ', number: '26-104', clientName: 'Smith', location: '12 Oak St', units: 'm', dirMode: 'azimuth' });
  assert.equal(j.name, 'Smith boundary');
  assert.equal(j.client, '26-104');
  assert.equal(j.clientName, 'Smith');
  assert.equal(j.location, '12 Oak St');
  assert.equal(j.units, 'm');
  assert.equal(j.dirMode, 'azimuth');
  assert.ok(j.used);
  assert.equal(jobTitle(j), '26-104 Smith boundary');
});

test('a job with only a number is named by its number', () => {
  const j = startJob({ number: '26-200' });
  assert.equal(j.name, '26-200');
  assert.equal(j.client, '');
  assert.equal(jobTitle(j), '26-200');
});

test('moving the no-job work brings every kind of work and empties the workspace', () => {
  const q = Object.assign(newJob('Quick work'), { quick: true, units: 'm', secDecimals: 1 });
  q.points.push({ name: '1' }); q.photos.push({ id: 'p' }); q.monuments = [{ id: 'm' }]; q.files = [{ id: 'f' }]; q.grades = [{ id: 'g' }];
  const j = startJob({ name: 'A' }, q);
  assert.equal(j.points.length, 1); assert.equal(j.photos.length, 1);
  assert.equal(j.monuments.length, 1); assert.equal(j.files.length, 1); assert.equal(j.grades.length, 1);
  assert.equal(j.units, 'm'); assert.equal(j.secDecimals, 1);
  assert.equal(hasWork(q), false);
});

test('the units picked on the form win over the moved settings', () => {
  const q = Object.assign(newJob('Quick work'), { quick: true, units: 'm' });
  assert.equal(startJob({ name: 'A', units: 'ft' }, q).units, 'ft');
});

test('the summary names what the job holds, or says it is empty', () => {
  const j = newJob('A');
  assert.equal(workSummary(j), 'Empty');
  j.traverses.push({}); j.points.push({}, {});
  assert.equal(workSummary(j), '1 traverse · 2 points');
});

test('jobs list: no-job first, example last, then most recently opened first', () => {
  const a = { id: 'a', created: '2026-01-01', used: '2026-12-01' };
  const b = { id: 'b', created: '2026-06-01' };
  const ex = { id: 'ex', example: true, created: '2026-12-19' };
  const q = { id: 'quick', quick: true, created: '2025-01-01' };
  assert.deepEqual(sortJobs([b, ex, a, q]).map((x) => x.id), ['quick', 'a', 'b', 'ex']);
});

test('search matches name, number, client and location, every word', () => {
  const jobs = [
    { id: 1, name: 'Smith boundary', client: '26-104', clientName: 'Smith', location: 'Oak St' },
    { id: 2, name: 'Main St sewer', client: '26-150', clientName: 'City', location: '' },
  ];
  assert.deepEqual(filterJobs(jobs, '26-1').map((j) => j.id), [1, 2]);
  assert.deepEqual(filterJobs(jobs, 'oak smith').map((j) => j.id), [1]);
  assert.deepEqual(filterJobs(jobs, 'city').map((j) => j.id), [2]);
  assert.equal(filterJobs(jobs, '  ').length, 2);
});
