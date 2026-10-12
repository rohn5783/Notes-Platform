import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatInrFromPaise, parseInrToPaise } from '../src/api/money.js';

test('INR prices convert to paise without floating-point fractions', () => {
  assert.equal(parseInrToPaise('100'), 10000);
  assert.equal(parseInrToPaise('99.50'), 9950);
  assert.equal(parseInrToPaise('0.05'), 5);
  assert.equal(parseInrToPaise('1000000.00'), 100000000);
});

test('INR price parsing rejects excess precision and out-of-range values', () => {
  assert.equal(parseInrToPaise('1.001'), null);
  assert.equal(parseInrToPaise('-1'), null);
  assert.equal(parseInrToPaise('1000000.01'), null);
});

test('paise formatting uses the Indian currency locale', () => {
  assert.match(formatInrFromPaise(9950), /99\.50/);
  assert.match(formatInrFromPaise(10000), /100\.00/);
});
