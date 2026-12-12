/**
 * Usage forecasting: the pure math, with no DOM, so the page and the tests share it.
 *
 * A classic script rather than an ES module, so index.html still works when opened straight
 * from disk (browsers refuse ES modules over file://). The page reads `UsageForecast` from the
 * global scope; Node's tests read it through `module.exports` at the bottom.
 *
 * The model: each reading is a scope's (project + environment) month-to-date total on a date, in
 * whatever unit the service meters (Neon's CU-hours, to start with).
 * A scope's usage between two of its readings is spread evenly over the days between them, so a
 * missed day doesn't show as zero followed by double. A day counts toward the forecast only once
 * every selected scope has been read on or after it.
 */
const UsageForecast = (() => {
  const MS_PER_DAY = 86400000;

  // How many recent days the "trailing" window keeps.
  const TRAILING_WINDOW_DAYS = 7;

  // EMA's span in days: alpha = 2 / (span + 1). Fixed, so EMA reacts at the same speed on day 5
  // and on day 30 (a span tied to the window's length would slow it down as the month goes on).
  const EMA_SPAN_DAYS = 7;

  const MODELS = ['lwma', 'harmonic', 'ema', 'sma'];
  const WINDOWS = ['all', 'trailing'];

  const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
  const MONTH_PATTERN = /^\d{4}-\d{2}$/;

  // A scope's key. JSON keeps it unambiguous whatever characters the names contain.
  function scopeKey(project, env) {
    return JSON.stringify([project, env]);
  }

  // A date as YYYY-MM-DD in the device's own time zone (toISOString would give UTC's date).
  function localDateString(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // Whether a string is a real calendar date as YYYY-MM-DD (rejects 2026-02-30).
  function isDateString(value) {
    if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
    const time = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
  }

  // Dates are counted in UTC so a daylight-saving change never makes a day 23 hours long.
  function toTime(date) {
    return Date.parse(`${date}T00:00:00Z`);
  }

  function addDays(date, days) {
    return new Date(toTime(date) + days * MS_PER_DAY).toISOString().slice(0, 10);
  }

  function daysBetween(from, to) {
    return Math.round((toTime(to) - toTime(from)) / MS_PER_DAY);
  }

  function dayOfMonth(date) {
    return Number(date.slice(8, 10));
  }

  function daysInMonth(monthPrefix) {
    const [y, m] = monthPrefix.split('-').map(Number);
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }

  /**
   * The relative weight of each of n daily samples, oldest first.
   * @param n - How many samples.
   * @param model - One of MODELS.
   * @returns Unnormalized weights, one per sample.
   */
  function computeWeights(n, model) {
    if (n <= 0) return [];
    if (model === 'lwma') {
      // 1, 2, 3 … n.
      return Array.from({ length: n }, (_, i) => i + 1);
    }
    if (model === 'harmonic') {
      // The "average of averages": average(all, all but the oldest, …, the newest alone).
      // Expanded, sample i (0-based) appears in averages of sizes n, n-1 … n-i, so its weight
      // is 1/n + 1/(n-1) + … + 1/(n-i).
      return Array.from({ length: n }, (_, i) => {
        let weight = 0;
        for (let k = 0; k <= i; k++) weight += 1 / (n - k);
        return weight;
      });
    }
    if (model === 'ema') {
      // Each day weighs (1 − alpha) times the day after it. Not seeded with the oldest day, as a
      // running EMA is: a seed carries all the weight left over, which in a short month would
      // make the oldest day count more than the days just after it.
      const alpha = 2 / (EMA_SPAN_DAYS + 1);
      return Array.from({ length: n }, (_, i) => Math.pow(1 - alpha, n - 1 - i));
    }
    return Array(n).fill(1);
  }

  /**
   * Forecasts one month's usage for a set of scopes.
   * @param options.readings - Every reading: { id, date, project, env, amount }.
   * @param options.scopes - The scope keys (scopeKey) to include.
   * @param options.month - The month as YYYY-MM.
   * @param options.model - One of MODELS.
   * @param options.window - 'all' or 'trailing'.
   * @returns The day-by-day rows and the month's totals.
   */
  function forecast({ readings, scopes, month, model, window }) {
    const selected = new Set(scopes);
    const totalDays = daysInMonth(month);
    const inMonth = readings
      .filter((r) => r.date.startsWith(`${month}-`))
      .sort((a, b) => a.date.localeCompare(b.date));

    // Each selected scope's readings, oldest first.
    const byScope = new Map();
    for (const r of inMonth) {
      const key = scopeKey(r.project, r.env);
      if (!selected.has(key)) continue;
      if (!byScope.has(key)) byScope.set(key, []);
      byScope.get(key).push(r);
    }

    // date -> Map(scope -> usage that day), and the scopes whose usage that day was spread
    // from a reading on a later date.
    const usageByDate = new Map();
    const spreadByDate = new Map();
    const dropsByDate = new Map();
    const addUsage = (date, key, value) => {
      if (!usageByDate.has(date)) usageByDate.set(date, new Map());
      const day = usageByDate.get(date);
      day.set(key, (day.get(key) || 0) + value);
    };
    const addTo = (map, date, label) => {
      if (!map.has(date)) map.set(date, []);
      map.get(date).push(label);
    };

    for (const [key, list] of byScope) {
      const first = list[0];
      // A first reading on the 1st is that day's usage. A first reading later in the month is
      // only a starting point: it holds several days' usage, which can't be told apart.
      if (dayOfMonth(first.date) === 1) addUsage(first.date, key, first.amount);
      for (let i = 1; i < list.length; i++) {
        const prev = list[i - 1];
        const cur = list[i];
        const gap = daysBetween(prev.date, cur.date);
        let diff = cur.amount - prev.amount;
        if (diff < 0) {
          // Month-to-date totals never go down, so this is a typo; count it as no usage.
          addTo(dropsByDate, cur.date, labelOf(cur));
          diff = 0;
        }
        for (let j = 1; j <= gap; j++) {
          const date = addDays(prev.date, j);
          addUsage(date, key, diff / gap);
          if (j < gap) addTo(spreadByDate, date, labelOf(cur));
        }
      }
    }

    const entriesByDate = new Map();
    for (const r of inMonth) addTo(entriesByDate, r.date, r);

    // One row per calendar day from the month's first reading to its last.
    const rows = [];
    if (inMonth.length > 0) {
      const firstDate = inMonth[0].date;
      const lastDate = inMonth[inMonth.length - 1].date;
      for (let date = firstDate; date <= lastDate; date = addDays(date, 1)) {
        let cumulative = 0;
        const pending = [];
        for (const list of byScope.values()) {
          const latest = latestOnOrBefore(list, date);
          if (latest) cumulative += latest.amount;
          const last = list[list.length - 1];
          if (list[0].date < date && last.date < date) pending.push(labelOf(last));
        }
        const usage = usageByDate.get(date);
        const complete = pending.length === 0 && usage !== undefined && usage.size > 0;
        rows.push({
          date,
          cumulative,
          usage: complete ? sumValues(usage) : null,
          usageByScope: complete ? usage : null,
          status: complete ? 'counted' : (pending.length > 0 ? 'pending' : 'baseline'),
          pending,
          spread: spreadByDate.get(date) || [],
          drops: dropsByDate.get(date) || [],
          entries: entriesByDate.get(date) || [],
          weightPct: null,
        });
      }
    }

    const counted = rows.filter((row) => row.status === 'counted');
    const samples = window === 'trailing' ? counted.slice(-TRAILING_WINDOW_DAYS) : counted;
    const weights = computeWeights(samples.length, model);
    const weightTotal = weights.reduce((a, b) => a + b, 0);
    samples.forEach((row, i) => {
      row.weightPct = (weights[i] / weightTotal) * 100;
    });

    // Each scope's own weighted rate, so a scope read less recently than the others is
    // projected from its own last reading rather than the newest date.
    let currentTotal = 0;
    let projectedTotal = 0;
    let dailyRate = 0;
    let latestDate = null;
    for (const [key, list] of byScope) {
      const last = list[list.length - 1];
      let rate = 0;
      if (weightTotal > 0) {
        samples.forEach((row, i) => {
          rate += (row.usageByScope.get(key) || 0) * weights[i];
        });
        rate /= weightTotal;
      }
      currentTotal += last.amount;
      dailyRate += rate;
      projectedTotal += last.amount + rate * (totalDays - dayOfMonth(last.date));
      if (latestDate === null || last.date > latestDate) latestDate = last.date;
    }

    const currentDay = latestDate ? dayOfMonth(latestDate) : 0;
    return {
      rows,
      currentTotal,
      dailyRate,
      projectedTotal,
      latestDate,
      currentDay,
      daysInMonth: totalDays,
      daysRemaining: totalDays - currentDay,
      sampleCount: samples.length,
    };
  }

  function latestOnOrBefore(list, date) {
    let found = null;
    for (const r of list) {
      if (r.date > date) break;
      found = r;
    }
    return found;
  }

  function sumValues(map) {
    let total = 0;
    for (const value of map.values()) total += value;
    return total;
  }

  // A scope as people read it.
  function labelOf(reading) {
    return `${reading.project} ${reading.env}`;
  }

  // Limits on what a reading may hold, for storage and imports.
  const NAME_MAX_LENGTH = 60;

  /**
   * Checks one reading from storage or a file, which anything may have written.
   * @param raw - Whatever was found.
   * @returns A clean reading, or null when it can't be used.
   */
  function cleanReading(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const project = typeof raw.project === 'string' ? raw.project.trim() : '';
    const env = typeof raw.env === 'string' ? raw.env.trim() : '';
    // `cuHours` is the name the first, Neon-only version kept the amount under.
    const rawAmount = raw.amount !== undefined ? raw.amount : raw.cuHours;
    const amount = typeof rawAmount === 'number' ? rawAmount : Number(rawAmount);
    if (!isDateString(raw.date)) return null;
    if (!project || project.length > NAME_MAX_LENGTH) return null;
    if (!env || env.length > NAME_MAX_LENGTH) return null;
    if (rawAmount === '' || rawAmount === null || !Number.isFinite(amount) || amount < 0) return null;
    const id = (typeof raw.id === 'string' && raw.id) || (typeof raw.id === 'number' && String(raw.id)) || newId();
    return { id, date: raw.date, project, env, amount };
  }

  /**
   * Cleans a list of readings, keeping the last of any that share a date and scope.
   * @param list - Whatever was found.
   * @returns The clean readings and how many were dropped.
   */
  function cleanReadings(list) {
    if (!Array.isArray(list)) return { readings: [], dropped: 0 };
    const byKey = new Map();
    let dropped = 0;
    for (const raw of list) {
      const reading = cleanReading(raw);
      if (!reading) {
        dropped++;
        continue;
      }
      byKey.set(`${reading.date}|${scopeKey(reading.project, reading.env)}`, reading);
    }
    return { readings: Array.from(byKey.values()), dropped };
  }

  function newId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  return {
    MODELS,
    WINDOWS,
    MONTH_PATTERN,
    TRAILING_WINDOW_DAYS,
    EMA_SPAN_DAYS,
    NAME_MAX_LENGTH,
    scopeKey,
    localDateString,
    isDateString,
    addDays,
    daysInMonth,
    computeWeights,
    forecast,
    cleanReading,
    cleanReadings,
    newId,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = UsageForecast;
}
