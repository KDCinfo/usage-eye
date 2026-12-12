// The forecast's math, checked against the LibreOffice spreadsheet it replaces.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const F = require('../forecast.js');

const DAYS = ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];

// The spreadsheet's month-to-date readings, by project and environment.
const SHEET = {
  SC34: {
    P: [10.61, 11.13, 12.28, 14.73, 15.44, 17.35],
    S: [0.05, 0.05, 0.05, 0.05, 0.05, 0.05],
    D: [0.18, 0.18, 0.18, 0.18, 0.18, 0.18],
  },
  TLD: {
    P: [2.95, 3.25, 4.46, 6.26, 6.95, 8.27],
    S: [5.06, 5.31, 6, 6.07, 6.07, 6.07],
    D: [0.01, 0.01, 0.14, 0.14, 0.14, 0.14],
  },
};

function sheetReadings({ skip = [] } = {}) {
  const readings = [];
  for (const [project, envs] of Object.entries(SHEET)) {
    for (const [env, values] of Object.entries(envs)) {
      values.forEach((amount, i) => {
        const date = DAYS[i];
        if (skip.some((s) => s.project === project && s.env === env && s.date === date)) return;
        readings.push({ id: `${project}-${env}-${i}`, date, project, env, amount });
      });
    }
  }
  return readings;
}

function scopesOf(project) {
  return Object.keys(SHEET[project]).map((env) => F.scopeKey(project, env));
}

function run(project, model, options = {}) {
  return F.forecast({
    readings: options.readings || sheetReadings(),
    scopes: options.scopes || scopesOf(project),
    month: '2026-12',
    model,
    window: options.window || 'all',
  });
}

const near = (actual, expected, places = 2) => {
  assert.equal(actual.toFixed(places), expected.toFixed(places), `${actual} ≈ ${expected}`);
};

test('the simple average matches the spreadsheet (G25 and L25)', () => {
  const sc34 = run('SC34', 'sma');
  near(sc34.currentTotal, 17.58);
  near(sc34.dailyRate, 1.348, 3);
  assert.equal(sc34.daysRemaining, 20);
  near(sc34.projectedTotal, 44.54);

  near(run('TLD', 'sma').projectedTotal, 40.32);
});

test('the first reading after the 1st is a baseline, and each later day a delta', () => {
  const { rows, sampleCount } = run('SC34', 'sma');
  assert.equal(rows[0].status, 'baseline');
  assert.deepEqual(
    rows.slice(1).map((row) => row.usage.toFixed(2)),
    ['0.52', '1.15', '2.45', '0.71', '1.91'],
  );
  assert.equal(sampleCount, 5);
});

test('LWMA weights the deltas 1 to 5', () => {
  // (0.52 + 2·1.15 + 3·2.45 + 4·0.71 + 5·1.91) / 15 = 1.504.
  const result = run('SC34', 'lwma');
  near(result.dailyRate, 1.504, 3);
  near(result.projectedTotal, 47.66);
});

test('the average of averages gives the background notes\' weights', () => {
  const weights = F.computeWeights(5, 'harmonic');
  const total = weights.reduce((a, b) => a + b, 0);
  const shares = weights.map((w) => w / total);
  [1 / 25, 9 / 100, 47 / 300, 77 / 300, 137 / 300].forEach((expected, i) => near(shares[i], expected, 6));

  const result = run('SC34', 'harmonic');
  near(result.dailyRate, 1.5626, 4);
  near(result.projectedTotal, 48.83);
});

test('EMA weights fade by the same factor each day back, oldest included', () => {
  const weights = F.computeWeights(5, 'ema');
  const factor = 1 - 2 / (F.EMA_SPAN_DAYS + 1);
  for (let i = 1; i < weights.length; i++) near(weights[i - 1] / weights[i], factor, 9);
});

test('a missed reading is spread over the days it covers', () => {
  const readings = sheetReadings({ skip: [{ project: 'SC34', env: 'P', date: '2026-12-08' }] });
  const result = run('SC34', 'sma', { readings });
  const dec8 = result.rows.find((row) => row.date === '2026-12-08');
  const dec9 = result.rows.find((row) => row.date === '2026-12-09');
  // (14.73 − 11.13) / 2 on each day, rather than 0 and then 3.60.
  near(dec8.usage, 1.8);
  near(dec9.usage, 1.8);
  assert.deepEqual(dec8.spread, ['SC34 P']);
  near(result.projectedTotal, 44.54);
});

test('a day waits until every selected scope has been read', () => {
  const readings = sheetReadings({ skip: [{ project: 'SC34', env: 'S', date: '2026-12-11' }] });
  const result = run('SC34', 'sma', { readings });
  const last = result.rows[result.rows.length - 1];
  assert.equal(last.status, 'pending');
  assert.deepEqual(last.pending, ['SC34 S']);
  assert.equal(result.sampleCount, 4);
  // Staging's last reading (Dec 10) is projected from Dec 10, the others from Dec 11.
  assert.equal(result.latestDate, '2026-12-11');
});

test('deselected scopes are left out', () => {
  const result = run('SC34', 'sma', { scopes: [F.scopeKey('SC34', 'P')] });
  near(result.currentTotal, 17.35);
  // Every row still lists every entry, for the table.
  assert.equal(result.rows[0].entries.length, 6);
});

test('a reading on the 1st counts as that day\'s usage', () => {
  const readings = [
    { id: 'a', date: '2026-11-01', project: 'X', env: 'Prod', amount: 2 },
    { id: 'b', date: '2026-11-02', project: 'X', env: 'Prod', amount: 5 },
  ];
  const result = F.forecast({ readings, scopes: [F.scopeKey('X', 'Prod')], month: '2026-11', model: 'sma', window: 'all' });
  assert.deepEqual(result.rows.map((row) => row.usage), [2, 3]);
  // 5 + 2.5 a day for the 28 days left in November.
  near(result.projectedTotal, 75);
});

test('a scope that starts mid-month joins from its first reading', () => {
  const readings = [
    { id: 'a', date: '2026-11-03', project: 'X', env: 'Prod', amount: 3 },
    { id: 'b', date: '2026-11-04', project: 'X', env: 'Prod', amount: 4 },
    { id: 'c', date: '2026-11-04', project: 'X', env: 'Dev', amount: 9 },
    { id: 'd', date: '2026-11-05', project: 'X', env: 'Prod', amount: 5 },
    { id: 'e', date: '2026-11-05', project: 'X', env: 'Dev', amount: 10 },
  ];
  const scopes = [F.scopeKey('X', 'Prod'), F.scopeKey('X', 'Dev')];
  const result = F.forecast({ readings, scopes, month: '2026-11', model: 'sma', window: 'all' });
  // Dev's 9 on the 4th is its starting point, not a day's usage.
  assert.deepEqual(result.rows.map((row) => row.usage), [null, 1, 2]);
});

test('a reading lower than the last is reported and counted as no usage', () => {
  const readings = [
    { id: 'a', date: '2026-11-03', project: 'X', env: 'Prod', amount: 3 },
    { id: 'b', date: '2026-11-04', project: 'X', env: 'Prod', amount: 2 },
  ];
  const result = F.forecast({ readings, scopes: [F.scopeKey('X', 'Prod')], month: '2026-11', model: 'sma', window: 'all' });
  assert.equal(result.rows[1].usage, 0);
  assert.deepEqual(result.rows[1].drops, ['X Prod']);
});

test('the trailing window keeps the last seven counted days', () => {
  const readings = Array.from({ length: 12 }, (_, i) => ({
    id: String(i),
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    project: 'X',
    env: 'Prod',
    amount: (i + 1) * (i + 1),
  }));
  const result = F.forecast({ readings, scopes: [F.scopeKey('X', 'Prod')], month: '2026-11', model: 'sma', window: 'trailing' });
  assert.equal(result.sampleCount, F.TRAILING_WINDOW_DAYS);
  // Days 6 to 12 used 11, 13 … 23: an average of 17.
  near(result.dailyRate, 17);
  assert.equal(result.rows[4].weightPct, null);
});

test('only the chosen month is forecast', () => {
  const readings = [
    ...sheetReadings(),
    { id: 'n', date: '2026-11-30', project: 'SC34', env: 'P', amount: 80 },
  ];
  near(run('SC34', 'sma', { readings }).projectedTotal, 44.54);
});

test('nothing selected gives zeros, not NaN', () => {
  const result = run('SC34', 'lwma', { scopes: [] });
  assert.equal(result.currentTotal, 0);
  assert.equal(result.projectedTotal, 0);
  assert.equal(result.latestDate, null);
  assert.equal(result.daysRemaining, 31);
});

test('readings from storage or a file are checked item by item', () => {
  const { readings, dropped } = F.cleanReadings([
    { id: 'a', date: '2026-12-01', project: ' SC34 ', env: 'Prod', amount: '1.5' },
    { id: 'b', date: '2026-02-30', project: 'SC34', env: 'Prod', cuHours: 1 },
    { id: 'c', date: '2026-12-01', project: '', env: 'Prod', cuHours: 1 },
    { id: 'd', date: '2026-12-01', project: 'SC34', env: 'Prod', cuHours: -1 },
    { id: 'e', date: '2026-12-01', project: 'SC34', env: 'Prod', amount: 2 },
    { id: 'f', date: '2026-12-02', project: 'SC34', env: 'Prod', amount: '' },
    'nonsense',
    null,
  ]);
  assert.equal(dropped, 6);
  // The later reading for the same date and scope wins.
  assert.deepEqual(readings, [{ id: 'e', date: '2026-12-01', project: 'SC34', env: 'Prod', amount: 2 }]);
  assert.deepEqual(F.cleanReadings({ not: 'a list' }), { readings: [], dropped: 0 });
});

test('a reading kept under the first version\'s name, cuHours, still reads', () => {
  const reading = F.cleanReading({ id: 'a', date: '2026-12-01', project: 'SC34', env: 'Prod', cuHours: 1.25 });
  assert.deepEqual(reading, { id: 'a', date: '2026-12-01', project: 'SC34', env: 'Prod', amount: 1.25 });
});

test('dates are checked as real calendar days', () => {
  assert.ok(F.isDateString('2028-02-29'));
  assert.ok(!F.isDateString('2026-02-29'));
  assert.ok(!F.isDateString('2026-12-1'));
  assert.equal(F.localDateString(new Date(2026, 0, 5, 23, 30)), '2026-01-05');
});
