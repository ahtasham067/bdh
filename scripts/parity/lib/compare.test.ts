import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { classify, diffValues } from './compare.ts';
import { blobIdFromSignedId, normalizeString, normalizeValue } from './normalize.ts';
import type { Recording, Scenario } from './types.ts';

const options = {
  seedCutoff: Date.parse('2026-04-01T00:00:00Z'),
  maxSeedBlobId: 4,
  imageUrlToBlob: new Map([['https://res.cloudinary.com/demo/image/upload/v1/bdh/production/abc.jpg', 2]]),
};

describe('diffValues', () => {
  test('a decimal string and a number are different types', () => {
    assert.deepEqual(diffValues({ price: '150.0' }, { price: 150 }), [
      { path: '$.price', kind: 'type', baseline: '150.0', candidate: 150 },
    ]);
  });

  test('equal nested values have no differences', () => {
    assert.deepEqual(diffValues({ a: [1, { b: null }] }, { a: [1, { b: null }] }), []);
  });

  test('reports missing and extra keys, and array length', () => {
    assert.deepEqual(diffValues({ a: 1, b: [1, 2] }, { b: [1], c: true }), [
      { path: '$.a', kind: 'missing', baseline: 1 },
      { path: '$.b', kind: 'length', baseline: 2, candidate: 1 },
      { path: '$.c', kind: 'extra', candidate: true },
    ]);
  });

  test('unordered paths compare arrays as sets', () => {
    const left = { orders: [{ id: 2 }, { id: 1 }] };
    const right = { orders: [{ id: 1 }, { id: 2 }] };
    assert.equal(diffValues(left, right).length > 0, true);
    assert.deepEqual(diffValues(left, right, '$', { unordered: ['$.orders'] }), []);
  });

  test('allowed extra keys are ignored', () => {
    assert.deepEqual(diffValues({ token: 'x' }, { token: 'x', refreshToken: 'y' }, '$', { allowExtraKeys: ['refreshToken'] }), []);
  });
});

describe('normalizeString', () => {
  const signedId = 'eyJfcmFpbHMiOnsiZGF0YSI6MSwicHVyIjoiYmxvYl9pZCJ9fQ==';

  test('decodes the blob id from a Rails signed id', () => {
    assert.equal(blobIdFromSignedId(signedId), 1);
    assert.equal(blobIdFromSignedId('not-base64-json'), undefined);
  });

  test('maps Rails blob URLs and direct URLs to the same blob token', () => {
    const rails = `http://127.0.0.1:3001/rails/active_storage/blobs/redirect/${signedId}--506f67a9/blue-ball-pen.jpg`;
    assert.equal(normalizeString(rails, options), '<image:blob:1>');
    assert.equal(
      normalizeString('https://res.cloudinary.com/demo/image/upload/v1/bdh/production/abc.jpg?_a=X', options),
      '<image:blob:2>',
    );
    assert.equal(normalizeString('https://res-3.cloudinary.com/demo/image/upload/v7/new.jpg', options), '<image:new>');
  });

  test('replaces run-time timestamps but keeps seed timestamps and their format class', () => {
    assert.equal(normalizeString('2026-01-05T10:00:00Z', options), '2026-01-05T10:00:00Z');
    assert.equal(normalizeString('2026-09-25T10:00:00.123Z', options), '<now:ms3:Z>');
    assert.equal(normalizeString('2026-09-25T10:00:00Z', options), '<now:s:Z>');
    assert.equal(normalizeString('2026-09-25T10:00:00.123456+00:00', options), '<now:ms6:offset>');
    assert.equal(normalizeString('1,"Pen","2026-09-25T10:00:00.000Z"', options), '1,"Pen","<now:ms3:Z>"');
  });

  test('replaces run-time dates, months and guest emails', () => {
    assert.equal(normalizeString('attachment; filename="products_all_2026-09-25.csv"', options), 'attachment; filename="products_all_<date>.csv"');
    assert.equal(normalizeString('2026-03-02', options), '2026-03-02');
    assert.equal(normalizeString('2026-09', options), '<month>');
    assert.equal(normalizeString('2026-03', options), '2026-03');
    assert.equal(normalizeString('guest_1767261600@phoneorder.local', options), 'guest_1767261600@phoneorder.local');
    assert.equal(normalizeString('guest_1790000000@phoneorder.local', options), 'guest_<epoch>@phoneorder.local');
  });

  test('replaces run-time cookie expiry dates', () => {
    assert.equal(
      normalizeString('admin_token=<redacted>; Path=/; Expires=Fri, 02 Oct 2026 11:29:28 GMT; Max-Age=604800', options),
      'admin_token=<redacted>; Path=/; Expires=<now:http-date>; Max-Age=604800',
    );
    assert.equal(normalizeString('Expires=Thu, 01 Jan 1970 00:00:00 GMT', options), 'Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  });

  test('normalizes nested values', () => {
    assert.deepEqual(normalizeValue({ a: ['2026-09-25T10:00:00Z', 5] }, options), { a: ['<now:s:Z>', 5] });
  });
});

describe('classify', () => {
  const recording = (body: unknown): Recording => ({
    suite: 's',
    scenario: 'x',
    title: 't',
    covers: [],
    request: { method: 'GET', path: '/', target: 'next', as: 'anon' },
    response: { status: 200, headers: {}, bodyType: 'json', body },
  });
  const scenario = (candidate?: Scenario['candidate']): Scenario => ({
    id: 'x',
    covers: [],
    title: 't',
    request: { method: 'GET', path: '/' },
    candidate,
  });

  test('match, diff and expected diff', () => {
    assert.equal(classify('s', 'x', recording(1), recording(1), scenario()).outcome, 'match');
    assert.equal(classify('s', 'x', recording(1), recording(2), scenario()).outcome, 'diff');
    assert.equal(classify('s', 'x', recording(1), recording(2), scenario({ expectedDiff: 'F-1' })).outcome, 'expected');
  });

  test('skipped and missing recordings', () => {
    assert.equal(classify('s', 'x', recording(1), undefined, scenario({ skip: 'not ported' })).outcome, 'skipped');
    assert.equal(classify('s', 'x', recording(1), undefined, scenario()).outcome, 'missing');
  });
});
