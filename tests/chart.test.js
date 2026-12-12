// The month chart's geometry.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../chart.js');

const series = [{
  id: 'a',
  label: 'A',
  color: '#338ced',
  points: [{ day: 6, value: 10 }, { day: 8, value: 14 }, { day: 11, value: 20 }],
  projectedTotal: 60,
}];

test('ticks are round numbers from zero past the maximum', () => {
  assert.deepEqual(C.niceTicks(44.54), { ticks: [0, 10, 20, 30, 40, 50], step: 10, top: 50 });
  assert.deepEqual(C.niceTicks(1.93).ticks, [0, 0.5, 1, 1.5, 2]);
  assert.deepEqual(C.niceTicks(0), { ticks: [0, 1], step: 1, top: 1 });
});

test('a day\'s value is the latest reading, then the projection', () => {
  assert.equal(C.valueAt(series[0], 5, 31), null);
  assert.deepEqual(C.valueAt(series[0], 7, 31), { value: 10, projected: false });
  assert.deepEqual(C.valueAt(series[0], 11, 31), { value: 20, projected: false });
  // Halfway from day 11 (20) to day 31 (60).
  assert.deepEqual(C.valueAt(series[0], 21, 31), { value: 40, projected: true });
  assert.deepEqual(C.valueAt(series[0], 31, 31), { value: 60, projected: true });
});

test('the layout spans the month and fits the projection and the limit', () => {
  const chart = C.layout({ series, daysInMonth: 31, limit: 100, width: 600, height: 300 });
  assert.equal(chart.xOf(1), C.MARGIN.left);
  assert.equal(chart.xOf(31), 600 - C.MARGIN.right);
  assert.deepEqual(chart.xTicks.map((t) => t.day), [1, 5, 10, 15, 20, 25, 30]);
  // The limit (100, with headroom) sets the top: 0 to 120 in steps of 20.
  assert.equal(chart.yTicks[chart.yTicks.length - 1].value, 120);
  assert.equal(chart.limitLine.value, 100);
  const line = chart.lines[0];
  assert.match(line.actualPath, /^M[\d.]+,[\d.]+L[\d.]+,[\d.]+L[\d.]+,[\d.]+$/);
  assert.equal(line.endPoint.x, chart.xOf(31));
  assert.equal(chart.dayAt(chart.xOf(17)), 17);
  assert.equal(chart.dayAt(-50), 1);
});

test('a limit far above the lines is left off the axis and reported', () => {
  const chart = C.layout({ series, daysInMonth: 31, limit: 200, width: 600, height: 300 });
  // The highest value is 60, under half of 200: the axis fits the lines (0 to 80, in steps of 20).
  assert.equal(chart.limitLine, null);
  assert.equal(chart.limitAbove, 200);
  assert.equal(chart.yTicks[chart.yTicks.length - 1].value, 80);
});

test('no projection once the last reading is on the month\'s last day', () => {
  const done = [{ ...series[0], points: [{ day: 30, value: 50 }], projectedTotal: 50 }];
  const chart = C.layout({ series: done, daysInMonth: 30, limit: 0, width: 400, height: 200 });
  assert.equal(chart.lines[0].projectionPath, '');
  assert.equal(chart.limitLine, null);
  assert.deepEqual(chart.xTicks.map((t) => t.day), [1, 5, 10, 15, 20, 25, 30]);
});

test('the axis fits the highest projection any forecast option gives, so switching options keeps it', () => {
  // Projected at 44.54 now (an axis to 50), but another weighting would reach 48.83 (to 60).
  const steady = [{ ...series[0], projectedTotal: 44.54, scaleTotal: 48.83 }];
  const chart = C.layout({ series: steady, daysInMonth: 31, limit: 0, width: 600, height: 300 });
  assert.equal(chart.yTicks[chart.yTicks.length - 1].value, 60);
  const other = C.layout({ series: [{ ...steady[0], projectedTotal: 48.83 }], daysInMonth: 31, limit: 0, width: 600, height: 300 });
  assert.equal(other.yTicks[other.yTicks.length - 1].value, 60);
  // The dashed end still lands on this option's own projection.
  assert.equal(chart.lines[0].endPoint.y, chart.yOf(44.54));
});

test('the limit line shows or hides by the steady maximum too', () => {
  // 45 alone is under half of 100, but another option reaching 55 brings the limit into view.
  const steady = [{ ...series[0], projectedTotal: 45, scaleTotal: 55 }];
  const chart = C.layout({ series: steady, daysInMonth: 31, limit: 100, width: 600, height: 300 });
  assert.equal(chart.limitLine.value, 100);
});
