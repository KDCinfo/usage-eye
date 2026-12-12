/**
 * The page: Vue state, browser storage, the panels, the chart's interaction, and the form and
 * file actions. The math lives in forecast.js (UsageForecast) and the chart's geometry in
 * chart.js (UsageChart), both loaded before this file.
 */
(() => {
  'use strict';

  const { createApp, ref, reactive, computed, watch, onMounted, nextTick } = Vue;
  const F = UsageForecast;
  const C = UsageChart;

  /**
   * The metered service this page is set up for. Everything service-specific the page says or
   * suggests comes from here, so another service is a second profile rather than a hunt through
   * the template. (Choosing between profiles on the page is a later step.)
   */
  const SERVICE = Object.freeze({
    id: 'neon',
    name: 'Neon',
    title: 'Neon CU-hours Forecaster',
    unit: 'CU-hrs',
    unitLong: 'CU-hours',
    // The allowance per project per month (the LibreOffice sheet's "remaining" counted down from it).
    defaultLimit: 100,
    envSuggestions: ['Prod', 'Staging', 'Dev'],
    readingHint: 'Neon\'s console shows each project\'s compute for the month so far.',
  });

  // Bump the key's version if the stored shape ever changes in a way old data can't be read as.
  const STORAGE_KEY = `usage-eye.${SERVICE.id}.v1`;
  const EXPORT_APP = 'usage-eye';
  const EXPORT_VERSION = 1;

  // A project's forecast at or above this share of its limit is "near" it.
  const NEAR_LIMIT_PCT = 90;

  // The collapsible panels, by id.
  const PANELS = ['log', 'scopes', 'model', 'projects', 'chart', 'days'];

  /**
   * The page's movable blocks, in their default order, with the names their arrange bars show.
   * A block is what moves as one: "options" is the two settings panels side by side, and "glance"
   * the four cards. A block added later appears in a saved order at its default place's end.
   */
  const BLOCKS = Object.freeze([
    { id: 'log', name: 'Log a month-to-date reading' },
    { id: 'options', name: 'Projects and environments, and the forecasting model' },
    { id: 'glance', name: 'The month at a glance' },
    { id: 'projects', name: 'By project' },
    { id: 'chart', name: 'The month on a chart' },
    { id: 'days', name: 'Day by day' },
  ]);
  const BLOCK_IDS = BLOCKS.map((block) => block.id);
  const BLOCK_NAMES = Object.fromEntries(BLOCKS.map((block) => [block.id, block.name]));
  const CHART_GROUPS = ['project', 'env', 'total'];

  const DEFAULT_SETTINGS = Object.freeze({
    model: 'lwma',
    window: 'all',
    monthlyLimit: SERVICE.defaultLimit,
    // A month (YYYY-MM) to look back at, or '' for the latest month with readings.
    month: '',
    chartBy: 'project',
    collapsed: [],
    // The blocks' order on the page, top to bottom.
    blockOrder: BLOCK_IDS,
  });

  const MODEL_OPTIONS = [
    {
      value: 'lwma',
      label: 'Linearly weighted (1, 2, 3 …)',
      short: 'LWMA',
      description: 'Each day counts one step more than the day before it (1×, 2×, 3× …), so a rising trend shows up without one day taking over.',
    },
    {
      value: 'harmonic',
      label: 'Average of averages (steep)',
      short: 'average of averages',
      description: 'Averages the whole window, then the window without its oldest day, and so on down to the newest day alone. The newest day carries the most: about 46% of a five-day window.',
    },
    {
      value: 'ema',
      label: `Exponential (${F.EMA_SPAN_DAYS}-day span)`,
      short: 'EMA',
      description: `Exponential weights with a ${F.EMA_SPAN_DAYS}-day span (α = 2 / ${F.EMA_SPAN_DAYS + 1}): each day counts ${1 - 2 / (F.EMA_SPAN_DAYS + 1)} of the day after it, so a sudden change shows quickly while older days fade rather than drop out.`,
    },
    {
      value: 'sma',
      label: 'Simple average (equal weights)',
      short: 'simple average',
      description: 'Every day in the window counts the same, as the spreadsheet\'s AVERAGE does. Best for steady, predictable workloads.',
    },
  ];

  const CHART_GROUP_OPTIONS = [
    { value: 'project', label: 'Per project' },
    { value: 'env', label: 'Per environment' },
    { value: 'total', label: 'All together' },
  ];

  const LIMIT_WORDS = {
    over: 'over the limit',
    near: 'near the limit',
    ok: 'within the limit',
  };

  // The chart's series colors, in a fixed order checked for color-blind separation and 3:1
  // contrast on the panels' background (#0f172a). Never cycled: past this many lines, the rest
  // fold into "Other".
  const SERIES_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
  const OTHER_COLOR = '#94a3b8';
  const CHART_MIN_HEIGHT = 220;
  const CHART_MAX_HEIGHT = 320;
  const CHART_ASPECT = 0.42;

  // How many days the sample data covers, ending today.
  const SAMPLE_DAYS = 10;
  // Sample projects: [project, env, amount on a typical weekday]. Made up, not anyone's real usage.
  const SAMPLE_SCOPES = [
    ['storefront', 'Prod', 1.4],
    ['storefront', 'Staging', 0.25],
    ['analytics', 'Prod', 0.9],
    ['blog', 'Prod', 0.12],
    ['blog', 'Dev', 0.05],
  ];

  // --- Storage, read as untrusted: another tab, an older version or a hand edit may have written it.

  function cleanSettings(raw) {
    const settings = { ...DEFAULT_SETTINGS, collapsed: [], blockOrder: [...BLOCK_IDS] };
    if (!raw || typeof raw !== 'object') return settings;
    if (F.MODELS.includes(raw.model)) settings.model = raw.model;
    if (F.WINDOWS.includes(raw.window)) settings.window = raw.window;
    if (typeof raw.monthlyLimit === 'number' && Number.isFinite(raw.monthlyLimit) && raw.monthlyLimit >= 0) {
      settings.monthlyLimit = raw.monthlyLimit;
    }
    if (typeof raw.month === 'string' && F.MONTH_PATTERN.test(raw.month)) settings.month = raw.month;
    if (CHART_GROUPS.includes(raw.chartBy)) settings.chartBy = raw.chartBy;
    if (Array.isArray(raw.collapsed)) settings.collapsed = PANELS.filter((id) => raw.collapsed.includes(id));
    if (Array.isArray(raw.blockOrder)) settings.blockOrder = cleanBlockOrder(raw.blockOrder);
    return settings;
  }

  // A saved order of the blocks: known ids once each, in the saved order, then any it lacks.
  function cleanBlockOrder(raw) {
    const known = [...new Set(raw.filter((id) => BLOCK_IDS.includes(id)))];
    return [...known, ...BLOCK_IDS.filter((id) => !known.includes(id))];
  }

  // The list with one item moved to a new index (clamped to the list), as a new array.
  function moveItem(list, item, toIndex) {
    const rest = list.filter((entry) => entry !== item);
    const index = Math.max(0, Math.min(rest.length, toIndex));
    return [...rest.slice(0, index), item, ...rest.slice(index)];
  }

  // Scope keys the person unticked: kept as exclusions, so a newly logged scope starts ticked.
  function cleanExcluded(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.filter((key) => {
      if (typeof key !== 'string') return false;
      try {
        const parts = JSON.parse(key);
        return Array.isArray(parts) && parts.length === 2 && parts.every((part) => typeof part === 'string');
      } catch {
        return false;
      }
    });
  }

  /**
   * Reads what this browser kept, falling back to nothing item by item.
   * @returns The saved state, and whether storage could be read at all.
   */
  function loadSaved() {
    let text = null;
    try {
      text = localStorage.getItem(STORAGE_KEY);
    } catch {
      return { readings: [], excluded: [], settings: cleanSettings(null), blocked: true };
    }
    let parsed = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }
    return {
      readings: F.cleanReadings(parsed && parsed.readings).readings,
      excluded: cleanExcluded(parsed && parsed.excluded),
      settings: cleanSettings(parsed && parsed.settings),
      blocked: false,
    };
  }

  // A month as "December 2026".
  function monthLabel(prefix) {
    const [y, m] = prefix.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleString(undefined, { month: 'long', year: 'numeric' });
  }

  // A day of a month as "Dec 14".
  function shortDate(prefix, day) {
    const [y, m] = prefix.split('-').map(Number);
    return new Date(y, m - 1, day).toLocaleString(undefined, { month: 'short', day: 'numeric' });
  }

  // "1 reading", "2 readings".
  function plural(count, word) {
    return `${count} ${word}${count === 1 ? '' : 's'}`;
  }

  function fmt(value, places) {
    return Number.isFinite(value) ? value.toFixed(places) : '–';
  }

  // An axis tick: whole numbers plainly, fractions with as few places as they need.
  function fmtTick(value) {
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
  }

  function sampleReadings(today) {
    const readings = [];
    const start = F.addDays(today, -(SAMPLE_DAYS - 1));
    for (let i = 0; i < SAMPLE_DAYS; i++) {
      const date = F.addDays(start, i);
      SAMPLE_SCOPES.forEach(([project, env, weekday], s) => {
        // One missed reading, to show how a gap is shared out.
        if (project === 'blog' && env === 'Dev' && i === SAMPLE_DAYS - 4) return;
        readings.push({ id: `sample-${i}-${s}`, date, project, env, amount: sampleMonthToDate(date, weekday, s) });
      });
    }
    return readings;
  }

  // A made-up month-to-date total: quieter weekends, a little wobble, and a rising trend.
  function sampleMonthToDate(date, weekday, seed) {
    const [y, m, d] = date.split('-').map(Number);
    let total = 0;
    for (let day = 1; day <= d; day++) {
      const weekend = [0, 6].includes(new Date(Date.UTC(y, m - 1, day)).getUTCDay());
      const wobble = 1 + 0.3 * Math.sin(day * 1.7 + seed);
      const trend = 1 + day / 40;
      total += weekday * (weekend ? 0.45 : 1) * wobble * trend;
    }
    return Math.round(total * 100) / 100;
  }

  createApp({
    setup() {
      const saved = loadSaved();
      const readings = ref(saved.readings);
      const excluded = ref(saved.excluded);
      const settings = reactive(saved.settings);
      /**
       * The status line under the header, saying how an action went: its words, its tone ('done'
       * or 'problem'), and a count, so the same words said again still show as a new message.
       */
      const status = ref(null);
      let statusCount = 0;
      function report(text, tone = 'done') {
        statusCount += 1;
        status.value = { text, tone, id: statusCount };
      }
      const storageNote = ref(saved.blocked ? 'This browser won\'t let the page keep anything, so your readings will be gone when you leave. Export them to keep them.' : '');

      document.title = `${SERVICE.title} | Usage Eye`;

      watch([readings, excluded, settings], () => {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({
            readings: readings.value,
            excluded: excluded.value,
            settings,
          }));
        } catch {
          storageNote.value = 'Your latest change couldn\'t be saved in this browser (its storage is blocked or full). Export your readings to keep them.';
        }
      }, { deep: true });

      // Another tab's changes come in rather than being overwritten by this tab's older copy.
      window.addEventListener('storage', (event) => {
        if (event.key !== STORAGE_KEY) return;
        const fresh = loadSaved();
        readings.value = fresh.readings;
        excluded.value = fresh.excluded;
        Object.assign(settings, fresh.settings);
      });

      // --- Panels.

      const isOpen = (id) => !settings.collapsed.includes(id);

      // A <details> panel opened or closed (by the person, or by Vue applying the saved state).
      function setOpen(id, event) {
        const open = event.target.open;
        if (open === isOpen(id)) return;
        settings.collapsed = open
          ? settings.collapsed.filter((panel) => panel !== id)
          : [...settings.collapsed, id];
      }

      // --- Arranging the blocks: an on/off mode in which each block folds to a bar that can be
      // dragged, or moved with its Up and Down buttons. Only the order is kept, not the mode.

      const arranging = ref(false);
      const panelsBox = ref(null);
      // The block being dragged: its id, and the order when the drag began (Escape puts it back).
      const drag = ref(null);

      const blockIndex = (id) => settings.blockOrder.indexOf(id);
      const isDefaultOrder = computed(() => settings.blockOrder.every((id, i) => id === BLOCK_IDS[i]));

      // Says where a block landed, in the status line that reports every action.
      function reportPlace(id) {
        report(`Moved "${BLOCK_NAMES[id]}" to ${blockIndex(id) + 1} of ${BLOCK_IDS.length}.`);
      }

      function toggleArranging() {
        arranging.value = !arranging.value;
      }

      // Leaves arrange mode and gives focus back to the button that entered it.
      function finishArranging() {
        arranging.value = false;
        nextTick(() => document.getElementById('arrange-toggle').focus());
      }

      function resetBlockOrder() {
        settings.blockOrder = [...BLOCK_IDS];
        report('Put the panels back in their first order.');
      }

      /**
       * Moves a block one place up (-1) or down (+1) from its Up or Down button. Vue moves the
       * block's element to do it, which can take focus off the button, so focus is put back.
       */
      function stepBlock(id, step) {
        const to = blockIndex(id) + step;
        if (to < 0 || to >= BLOCK_IDS.length) return;
        settings.blockOrder = moveItem(settings.blockOrder, id, to);
        reportPlace(id);
        const buttonId = `move-${step < 0 ? 'up' : 'down'}-${id}`;
        nextTick(() => {
          const button = document.getElementById(buttonId);
          if (button && document.activeElement !== button) button.focus();
        });
      }

      /**
       * Starts dragging a block by its bar (any pointer: mouse, pen or touch). The window, not the
       * bar, listens for the rest of the drag, since Vue moves the bar's element as the order changes.
       */
      function startDrag(id, event) {
        if (event.button !== 0 || event.target.closest('button')) return;
        event.preventDefault();
        drag.value = { id, startOrder: [...settings.blockOrder] };
        window.addEventListener('pointermove', onDragMove);
        window.addEventListener('pointerup', endDrag);
        window.addEventListener('pointercancel', cancelDrag);
        window.addEventListener('keydown', onDragKey);
      }

      // The dragged block goes below every other block whose middle is above the pointer.
      function onDragMove(event) {
        if (!drag.value || !panelsBox.value) return;
        const others = Array.from(panelsBox.value.querySelectorAll('[data-block]'))
          .filter((el) => el.dataset.block !== drag.value.id);
        const to = others.filter((el) => {
          const box = el.getBoundingClientRect();
          return box.top + box.height / 2 < event.clientY;
        }).length;
        if (to !== blockIndex(drag.value.id)) settings.blockOrder = moveItem(settings.blockOrder, drag.value.id, to);
      }

      function stopDragListening() {
        window.removeEventListener('pointermove', onDragMove);
        window.removeEventListener('pointerup', endDrag);
        window.removeEventListener('pointercancel', cancelDrag);
        window.removeEventListener('keydown', onDragKey);
      }

      function endDrag() {
        stopDragListening();
        const { id, startOrder } = drag.value;
        drag.value = null;
        if (blockIndex(id) !== startOrder.indexOf(id)) reportPlace(id);
      }

      // The browser took the pointer (or Escape was pressed): the order goes back to how it was.
      function cancelDrag() {
        stopDragListening();
        settings.blockOrder = drag.value.startOrder;
        drag.value = null;
      }

      function onDragKey(event) {
        if (event.key === 'Escape') cancelDrag();
      }

      // --- Projects and scopes.

      const projects = computed(() => {
        const map = new Map();
        for (const r of readings.value) {
          if (!map.has(r.project)) map.set(r.project, new Set());
          map.get(r.project).add(r.env);
        }
        return Array.from(map, ([name, envs]) => ({
          name,
          envs: Array.from(envs).sort().map((env) => ({ env, key: F.scopeKey(name, env) })),
        })).sort((a, b) => a.name.localeCompare(b.name));
      });

      const allScopes = computed(() => projects.value.flatMap((p) => p.envs.map((e) => e.key)));
      const excludedSet = computed(() => new Set(excluded.value));
      const selectedScopes = computed(() => allScopes.value.filter((key) => !excludedSet.value.has(key)));

      const isSelected = (key) => !excludedSet.value.has(key);

      function setSelected(keys, selected) {
        const set = new Set(excluded.value);
        keys.forEach((key) => (selected ? set.delete(key) : set.add(key)));
        excluded.value = Array.from(set);
      }

      const toggleScope = (key, selected) => setSelected([key], selected);

      function projectKeys(name) {
        const project = projects.value.find((p) => p.name === name);
        return project ? project.envs.map((e) => e.key) : [];
      }

      function projectState(name) {
        const keys = projectKeys(name);
        const count = keys.filter(isSelected).length;
        if (count === 0) return 'none';
        return count === keys.length ? 'all' : 'some';
      }

      const toggleProject = (name, selected) => setSelected(projectKeys(name), selected);

      function selectAll(selected) {
        excluded.value = selected ? [] : [...allScopes.value];
      }

      // --- The month and its forecasts.

      const today = F.localDateString();

      const months = computed(() => {
        const set = new Set(readings.value.map((r) => r.date.slice(0, 7)));
        return Array.from(set).sort().reverse();
      });

      const activeMonth = computed(() => {
        if (settings.month && months.value.includes(settings.month)) return settings.month;
        return months.value[0] || today.slice(0, 7);
      });

      const activeMonthLabel = computed(() => monthLabel(activeMonth.value));

      // A forecast for some scopes, by the chosen weighting and window unless others are given.
      function forecastFor(scopes, { model = settings.model, span = settings.window } = {}) {
        return F.forecast({
          readings: readings.value,
          scopes,
          month: activeMonth.value,
          model,
          window: span,
        });
      }

      // The highest projection any weighting and window would give these scopes: the chart's
      // axis fits it, so changing the forecasting model moves the dashed ends, not the scale.
      function highestProjection(scopes) {
        let highest = 0;
        for (const model of F.MODELS) {
          for (const span of F.WINDOWS) {
            highest = Math.max(highest, forecastFor(scopes, { model, span }).projectedTotal);
          }
        }
        return highest;
      }

      const overall = computed(() => forecastFor(selectedScopes.value));

      /**
       * Whether "Last 7 days" and "Whole month" give the same forecasts: true until some ticked
       * environment has more counted days than the window holds. A group of environments counts a
       * day only once all of them have, so no group has more counted days than its members do.
       */
      const windowsAlike = computed(() => selectedScopes.value.every((key) => {
        const counted = forecastFor([key]).rows.filter((row) => row.status === 'counted').length;
        return counted <= F.TRAILING_WINDOW_DAYS;
      }));

      const limit = computed(() => {
        const value = Number(settings.monthlyLimit);
        return Number.isFinite(value) && value > 0 ? value : 0;
      });
      const hasLimit = computed(() => limit.value > 0);

      const projectForecasts = computed(() => projects.value
        .map((p) => {
          const selectedEnvs = p.envs.filter((e) => isSelected(e.key));
          const result = forecastFor(selectedEnvs.map((e) => e.key));
          const limitPct = hasLimit.value ? (result.projectedTotal / limit.value) * 100 : 0;
          let limitStatus = 'ok';
          if (limitPct > 100) limitStatus = 'over';
          else if (limitPct >= NEAR_LIMIT_PCT) limitStatus = 'near';
          return {
            name: p.name,
            selectedEnvs: selectedEnvs.map((e) => e.env),
            partial: selectedEnvs.length > 0 && selectedEnvs.length < p.envs.length,
            result,
            limitPct,
            limitStatus,
          };
        })
        .filter((p) => p.result.latestDate !== null));

      const monthProgressPct = computed(() => (
        overall.value.daysInMonth > 0 ? Math.min(100, (overall.value.currentDay / overall.value.daysInMonth) * 100) : 0
      ));

      const currentModel = computed(() => MODEL_OPTIONS.find((m) => m.value === settings.model) || MODEL_OPTIONS[0]);
      const modelDescription = computed(() => currentModel.value.description);
      const modelShortName = computed(() => currentModel.value.short);

      const envSuggestions = computed(() => {
        const set = new Set(SERVICE.envSuggestions);
        readings.value.forEach((r) => set.add(r.env));
        return Array.from(set);
      });

      // --- The chart.

      // Every entity the chosen grouping could draw, ticked or not, so a line keeps its color
      // when others are unticked. Past the palette's length, the rest fold into "Other".
      const chartEntities = computed(() => {
        let entities;
        if (settings.chartBy === 'env') {
          entities = projects.value.flatMap((p) => p.envs.map((e) => ({ id: e.key, label: `${p.name} ${e.env}`, scopes: [e.key] })));
        } else if (settings.chartBy === 'total') {
          entities = [{ id: 'total', label: 'All ticked', scopes: allScopes.value }];
        } else {
          entities = projects.value.map((p) => ({ id: p.name, label: p.name, scopes: p.envs.map((e) => e.key) }));
        }
        if (entities.length <= SERIES_COLORS.length) {
          return entities.map((entity, i) => ({ ...entity, color: SERIES_COLORS[i] }));
        }
        const kept = SERIES_COLORS.length - 1;
        return [
          ...entities.slice(0, kept).map((entity, i) => ({ ...entity, color: SERIES_COLORS[i] })),
          { id: 'other', label: 'Other', scopes: entities.slice(kept).flatMap((entity) => entity.scopes), color: OTHER_COLOR },
        ];
      });

      const chartSeries = computed(() => chartEntities.value
        .map((entity) => {
          const keys = entity.scopes.filter(isSelected);
          if (keys.length === 0) return null;
          const keySet = new Set(keys);
          const result = forecastFor(keys);
          const points = result.rows
            .filter((row) => row.entries.some((e) => keySet.has(F.scopeKey(e.project, e.env))))
            .map((row) => ({ day: Number(row.date.slice(8, 10)), value: row.cumulative }));
          if (points.length === 0) return null;
          return {
            id: entity.id,
            label: entity.label,
            color: entity.color,
            points,
            projectedTotal: result.projectedTotal,
            scaleTotal: highestProjection(keys),
          };
        })
        .filter(Boolean));

      // A function ref, since a string ref inside the blocks' v-for would be filled as an array.
      const chartBox = ref(null);
      const setChartBox = (el) => {
        chartBox.value = el;
      };
      const chartWidth = ref(0);
      const hoverDay = ref(null);
      const keyboardReading = ref(false);

      onMounted(() => {
        if (!('ResizeObserver' in window)) {
          chartWidth.value = chartBox.value ? chartBox.value.clientWidth : 0;
          return;
        }
        const observer = new ResizeObserver(([entry]) => {
          chartWidth.value = Math.floor(entry.contentRect.width);
        });
        watch(chartBox, (box, old) => {
          if (old) observer.unobserve(old);
          if (box) observer.observe(box);
        }, { immediate: true });
      });

      const chart = computed(() => {
        if (chartWidth.value <= 0 || chartSeries.value.length === 0) return null;
        const width = chartWidth.value;
        const height = Math.round(Math.min(CHART_MAX_HEIGHT, Math.max(CHART_MIN_HEIGHT, width * CHART_ASPECT)));
        // A limit is per project, so its line is drawn only when the lines are projects.
        const chartLimit = settings.chartBy === 'project' ? limit.value : 0;
        return C.layout({ series: chartSeries.value, daysInMonth: overall.value.daysInMonth, limit: chartLimit, width, height });
      });

      const chartLabel = computed(() => {
        const names = chartSeries.value.map((s) => `${s.label}, projected ${fmt(s.projectedTotal, 2)}`).join('; ');
        return `Month-to-date ${SERVICE.unitLong} in ${activeMonthLabel.value}, with each line's projection to the month's end: ${names}. Use the left and right arrow keys to read each day.`;
      });

      const hover = computed(() => {
        if (hoverDay.value === null || !chart.value) return null;
        const day = hoverDay.value;
        const x = chart.value.xOf(day);
        const rows = chartSeries.value
          .map((s) => {
            const at = C.valueAt(s, day, overall.value.daysInMonth);
            return at && { id: s.id, label: s.label, color: s.color, value: at.value, projected: at.projected, y: chart.value.yOf(at.value) };
          })
          .filter(Boolean)
          .sort((a, b) => b.value - a.value);
        return { day, x, rows, date: shortDate(activeMonth.value, day), flip: x > chart.value.width * 0.6 };
      });

      const hoverWords = computed(() => {
        if (!hover.value || !keyboardReading.value) return '';
        const parts = hover.value.rows.map((row) => `${row.label} ${fmt(row.value, 2)}${row.projected ? ' projected' : ''}`);
        return `${hover.value.date}: ${parts.length ? parts.join(', ') : 'no readings yet'}.`;
      });

      function onChartPointer(event) {
        if (!chart.value) return;
        keyboardReading.value = false;
        const box = event.currentTarget.getBoundingClientRect();
        hoverDay.value = chart.value.dayAt(event.clientX - box.left);
      }

      function onChartFocus() {
        keyboardReading.value = true;
        hoverDay.value = overall.value.currentDay || 1;
      }

      function onChartKey(event) {
        const last = overall.value.daysInMonth;
        const day = hoverDay.value || overall.value.currentDay || 1;
        const next = { ArrowLeft: day - 1, ArrowRight: day + 1, Home: 1, End: last }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        keyboardReading.value = true;
        hoverDay.value = Math.min(last, Math.max(1, next));
      }

      function clearHover() {
        hoverDay.value = null;
      }

      // --- Logging a reading.

      const form = reactive({ date: today, project: '', env: SERVICE.envSuggestions[0], amount: '' });
      const formError = reactive({ field: '', message: '' });

      function failForm(field, message) {
        formError.field = field;
        formError.message = message;
        document.getElementById(`form-${field}`)?.focus();
      }

      function addReading() {
        formError.field = '';
        formError.message = '';
        if (!F.isDateString(form.date)) return failForm('date', 'Choose the date the reading is for.');
        if (!form.project) return failForm('project', 'Name the project.');
        if (!form.env) return failForm('env', 'Name the environment.');
        if (form.amount === '' || form.amount === null) return failForm('amount', `Enter the month-to-date ${SERVICE.unitLong}.`);
        const reading = F.cleanReading({ ...form, id: F.newId() });
        if (!reading) return failForm('amount', `Enter a number of ${SERVICE.unitLong}, 0 or more.`);

        const key = F.scopeKey(reading.project, reading.env);
        const index = readings.value.findIndex((r) => r.date === reading.date && F.scopeKey(r.project, r.env) === key);
        if (index > -1) readings.value.splice(index, 1, reading);
        else readings.value.push(reading);
        setSelected([key], true);

        // Show the month the reading went into ('' follows the latest).
        const month = reading.date.slice(0, 7);
        settings.month = month === months.value[0] ? '' : month;

        report(`Saved ${reading.project} ${reading.env}: ${fmt(reading.amount, 2)} ${SERVICE.unit} on ${reading.date}${index > -1 ? ', replacing the earlier reading' : ''}.`);
        form.amount = '';
        document.getElementById('form-amount')?.focus();
      }

      function deleteReading(entry) {
        if (!confirm(`Delete the ${entry.project} ${entry.env} reading for ${entry.date} (${fmt(entry.amount, 2)} ${SERVICE.unit})?`)) return;
        readings.value = readings.value.filter((r) => r.id !== entry.id);
        report(`Deleted the ${entry.project} ${entry.env} reading for ${entry.date}.`);
      }

      // --- Sample data, files and reset.

      function loadSampleData() {
        if (readings.value.length > 0 && !confirm('Replace your readings with the sample data? Export them first if you want to keep them.')) return;
        readings.value = sampleReadings(today);
        excluded.value = [];
        settings.month = '';
        report(`Loaded made-up sample data for the last ${SAMPLE_DAYS} days.`);
      }

      function exportJSON() {
        const data = {
          app: EXPORT_APP,
          version: EXPORT_VERSION,
          service: SERVICE.id,
          exportedAt: new Date().toISOString(),
          readings: readings.value,
          settings,
        };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `usage-eye-${SERVICE.id}-${today}.json`;
        link.click();
        URL.revokeObjectURL(url);
        report(`Exported ${plural(readings.value.length, 'reading')}.`);
      }

      // Merges a file's readings into this browser's: a reading for the same date and scope is replaced.
      function importJSON(event) {
        const input = event.target;
        const file = input.files && input.files[0];
        input.value = '';
        if (!file) return;
        file.text().then((text) => {
          let data;
          try {
            data = JSON.parse(text);
          } catch {
            report(`${file.name} isn't a JSON file this page can read.`, 'problem');
            return;
          }
          if (data && !Array.isArray(data) && typeof data.service === 'string' && data.service !== SERVICE.id) {
            report(`${file.name} holds readings for another service (${data.service}), so nothing was imported.`, 'problem');
            return;
          }
          // Either an export from this page, or a bare list of readings.
          const list = Array.isArray(data) ? data : data && data.readings;
          const { readings: incoming, dropped } = F.cleanReadings(list);
          if (incoming.length === 0) {
            report(`${file.name} has no readings this page can use.`, 'problem');
            return;
          }
          const keyOf = (r) => `${r.date}|${F.scopeKey(r.project, r.env)}`;
          const incomingKeys = new Set(incoming.map(keyOf));
          const kept = readings.value.filter((r) => !incomingKeys.has(keyOf(r)));
          const replaced = readings.value.length - kept.length;
          readings.value = [...kept, ...incoming];
          setSelected(incoming.map((r) => F.scopeKey(r.project, r.env)), true);
          settings.month = '';
          const parts = [`Imported ${plural(incoming.length, 'reading')} from ${file.name}`];
          if (replaced > 0) parts.push(`${replaced} replaced`);
          if (dropped > 0) parts.push(`${plural(dropped, 'unreadable item')} skipped`);
          report(`${parts.join(', ')}.`);
        }).catch(() => {
          report(`${file.name} couldn't be read.`, 'problem');
        });
      }

      function clearAllData() {
        if (!confirm('Delete every reading kept in this browser? This can\'t be undone; export them first if you want to keep them.')) return;
        readings.value = [];
        excluded.value = [];
        settings.month = '';
        report('Deleted every reading.');
      }

      return {
        service: SERVICE,
        readings, settings, status, storageNote, isOpen, setOpen,
        blockNames: BLOCK_NAMES, arranging, panelsBox, drag, isDefaultOrder, toggleArranging, finishArranging,
        resetBlockOrder, stepBlock, startDrag,
        projects, allScopes, selectedScopes, isSelected, toggleScope, toggleProject, projectState, selectAll,
        months, activeMonthLabel, monthLabel, overall, projectForecasts, limit, hasLimit, monthProgressPct,
        modelOptions: MODEL_OPTIONS, modelDescription, modelShortName, limitWords: LIMIT_WORDS,
        trailingDays: F.TRAILING_WINDOW_DAYS, windowsAlike, nameMaxLength: F.NAME_MAX_LENGTH, envSuggestions,
        chartGroupOptions: CHART_GROUP_OPTIONS, chartSeries, setChartBox, chart, chartLabel, hover, hoverWords,
        onChartPointer, onChartFocus, onChartKey, clearHover,
        form, formError, addReading, deleteReading,
        loadSampleData, exportJSON, importJSON, clearAllData,
        fmt, fmtTick, scopeKey: F.scopeKey,
      };
    },
  }).mount('#app');
})();
