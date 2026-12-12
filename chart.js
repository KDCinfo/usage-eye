/**
 * The month chart's geometry: scales, ticks, paths and readouts, with no DOM, so the page draws
 * it as an SVG template and the tests check it. A classic script for the same reason as
 * forecast.js (the page works from disk); the page reads the global `UsageChart`.
 *
 * Each series is one line: its month-to-date points (solid), then a dashed projection from its
 * last reading to the month's last day.
 */
const UsageChart = (() => {
  // Space for the axes' labels around the plot, in CSS pixels.
  const MARGIN = Object.freeze({ top: 14, right: 18, bottom: 26, left: 48 });
  // Headroom above the tallest value, so a line never runs along the top edge.
  const HEADROOM = 1.05;
  const Y_TICK_TARGET = 5;
  const X_TICK_EVERY = 5;
  // The limit stretches the axis only once a line reaches this share of it; further below, it
  // would squash every line into the bottom of the chart, so it's said in words instead.
  const LIMIT_IN_VIEW_SHARE = 0.5;

  /**
   * Round axis ticks from zero up past a maximum (1, 2 or 5 times a power of ten apart).
   * @param max - The largest value to show.
   * @param target - About how many intervals to aim for.
   * @returns The ticks, the step between them, and the axis's top.
   */
  function niceTicks(max, target = Y_TICK_TARGET) {
    if (!(max > 0)) return { ticks: [0, 1], step: 1, top: 1 };
    // The smallest round step that needs no more than one interval over the target.
    const power = Math.pow(10, Math.floor(Math.log10(max / target)));
    const step = [1, 2, 5, 10, 20].map((m) => m * power).find((s) => Math.ceil(max / s) <= target + 1);
    const top = Math.ceil(max / step) * step;
    const ticks = [];
    for (let value = 0; value <= top + step / 2; value += step) ticks.push(Number(value.toPrecision(12)));
    return { ticks, step, top };
  }

  /**
   * A series' value on a day: its latest reading on or before it, or on the projection after
   * its last reading.
   * @param series - { points: [{ day, value }], projectedTotal }.
   * @param day - The day of the month.
   * @param daysInMonth - The month's length.
   * @returns { value, projected }, or null before its first reading.
   */
  function valueAt(series, day, daysInMonth) {
    const points = series.points;
    if (points.length === 0 || day < points[0].day) return null;
    const last = points[points.length - 1];
    if (day <= last.day) {
      let found = points[0];
      for (const point of points) {
        if (point.day > day) break;
        found = point;
      }
      return { value: found.value, projected: false };
    }
    const span = daysInMonth - last.day;
    const share = span > 0 ? (day - last.day) / span : 1;
    return { value: last.value + (series.projectedTotal - last.value) * share, projected: true };
  }

  /**
   * Lays the chart out in pixels.
   * @param options.series - [{ id, label, color, points: [{ day, value }], projectedTotal, scaleTotal }].
   *   scaleTotal (optional) is the highest projectedTotal any of the page's forecast options would
   *   give: the axis (and whether the limit is in view) fits it, so switching options moves only
   *   the dashed ends rather than rescaling the whole chart.
   * @param options.daysInMonth - The month's length.
   * @param options.limit - A limit to draw as a reference line, or 0 for none.
   * @param options.width - The chart's width in CSS pixels.
   * @param options.height - Its height.
   * @returns Everything the template draws.
   */
  function layout({ series, daysInMonth, limit, width, height }) {
    const plot = {
      left: MARGIN.left,
      top: MARGIN.top,
      right: Math.max(MARGIN.left + 1, width - MARGIN.right),
      bottom: Math.max(MARGIN.top + 1, height - MARGIN.bottom),
    };
    let dataMax = 0;
    for (const s of series) {
      for (const p of s.points) dataMax = Math.max(dataMax, p.value);
      dataMax = Math.max(dataMax, s.projectedTotal, s.scaleTotal || 0);
    }
    const limitInView = limit > 0 && dataMax >= limit * LIMIT_IN_VIEW_SHARE;
    const { ticks, top } = niceTicks(Math.max(dataMax, limitInView ? limit : 0) * HEADROOM);

    const xOf = (day) => plot.left + ((day - 1) / Math.max(1, daysInMonth - 1)) * (plot.right - plot.left);
    const yOf = (value) => plot.bottom - (value / top) * (plot.bottom - plot.top);
    const point = (day, value) => `${xOf(day).toFixed(1)},${yOf(value).toFixed(1)}`;

    const lines = series.map((s) => {
      const last = s.points[s.points.length - 1];
      const actualPath = s.points.length > 0 ? `M${s.points.map((p) => point(p.day, p.value)).join('L')}` : '';
      const projects = last && last.day < daysInMonth;
      return {
        id: s.id,
        label: s.label,
        color: s.color,
        actualPath,
        projectionPath: projects ? `M${point(last.day, last.value)}L${point(daysInMonth, s.projectedTotal)}` : '',
        lastPoint: last ? { x: xOf(last.day), y: yOf(last.value) } : null,
        endPoint: projects ? { x: xOf(daysInMonth), y: yOf(s.projectedTotal) } : null,
      };
    });

    const xTicks = [1];
    for (let day = X_TICK_EVERY; day <= daysInMonth; day += X_TICK_EVERY) xTicks.push(day);
    if (daysInMonth - xTicks[xTicks.length - 1] >= 2) xTicks.push(daysInMonth);

    return {
      width,
      height,
      plot,
      xTicks: xTicks.map((day) => ({ day, x: xOf(day) })),
      yTicks: ticks.map((value) => ({ value, y: yOf(value) })),
      lines,
      limitLine: limitInView ? { y: yOf(limit), value: limit } : null,
      // A limit too far above the lines to draw, for the page to mention.
      limitAbove: limit > 0 && !limitInView ? limit : null,
      xOf,
      yOf,
      dayAt(x) {
        const fraction = (x - plot.left) / Math.max(1, plot.right - plot.left);
        return Math.min(daysInMonth, Math.max(1, Math.round(1 + fraction * (daysInMonth - 1))));
      },
    };
  }

  return { MARGIN, LIMIT_IN_VIEW_SHARE, niceTicks, valueAt, layout };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = UsageChart;
}
