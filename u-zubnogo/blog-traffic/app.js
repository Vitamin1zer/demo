"use strict";

const numbers = new Intl.NumberFormat("ru-RU");
const percents = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const postDates = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const MONTHS_SHORT = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;

function monthName(month, short = false) {
  const [year, index] = month.split("-");
  const name = (short ? MONTHS_SHORT : MONTHS)[Number(index) - 1];
  return name + " " + (short ? year.slice(-2) : year);
}

function normalized(text) {
  return text.toLocaleLowerCase("ru-RU").replaceAll("ё", "е").trim();
}

function prepareData(source) {
  const { months, articles } = source || {};
  if (!Array.isArray(months) || !months.length || !Array.isArray(articles) || !articles.length) {
    throw new Error("Нет месяцев или статей");
  }
  if (!months.every((month, index) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
      && (index === 0 || month > months[index - 1]))) {
    throw new Error("Неожиданный порядок или формат месяцев");
  }

  const isSeries = (series) => Array.isArray(series) && series.length === months.length
    && series.every((value) => value === null || isCount(value));
  const hasOrganic = articles.some(({ organic, periodOrganic }) => isSeries(organic) || isCount(periodOrganic));
  const ids = new Set();
  const items = articles.map((article) => {
    const { id, title, url, visits } = article;
    if (!Number.isSafeInteger(id) || ids.has(id) || typeof title !== "string" || !title.trim() || !isSeries(visits)) {
      throw new Error("Некорректная строка статьи");
    }
    const link = new URL(url);
    if (link.protocol !== "https:" && link.protocol !== "http:") {
      throw new Error("Некорректный адрес статьи");
    }
    ids.add(id);
    const organic = isSeries(article.organic) ? article.organic : Array(months.length).fill(null);
    return { ...article, organic, search: normalized(title + " " + link.pathname + " " + id) };
  });
  return { months, articles: items, hasOrganic, sourceNote: source.sourceNote };
}

function summarize(values) {
  const visible = values.filter((value) => value !== null);
  const total = visible.reduce((sum, value) => sum + value, 0);
  const peak = Math.max(0, ...visible);
  return {
    total: visible.length ? total : null,
    partial: visible.length !== values.length,
    peak,
    peakIndex: peak > 0 ? values.indexOf(peak) : -1,
  };
}

function countText(value, partial = false) {
  return value === null ? "—" : (partial ? "≥ " : "") + numbers.format(value);
}

function scaleStep(peak) {
  const target = Math.max(1, peak / 4);
  const order = 10 ** Math.floor(Math.log10(target));
  return Math.ceil(target / order) * order;
}

function gainText(value, previous) {
  if (previous === 0) return value > 0 ? "после месяца без визитов" : "как и в предыдущем месяце";
  const delta = (value - previous) * 100 / previous;
  if (Math.abs(delta) < 0.05) return "как и в предыдущем месяце";
  return (delta > 0 ? "+" : "−") + percents.format(Math.abs(delta)) + "% к предыдущему месяцу";
}

function createNode(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createOption(value, title) {
  const option = createNode("option", "", title);
  option.value = value;
  return option;
}

function createCell(text, className = "") {
  return createNode("td", className, text);
}

function makeDashboard(data) {
  const get = (id) => document.getElementById(id);
  const chart = get("chart");
  const insight = get("chart-insight");
  const title = get("chart-heading");
  const monthFrom = get("month-from");
  const monthTo = get("month-to");
  const articleSelect = get("article-select");
  const metricButtons = Array.from(document.querySelectorAll("[data-metric]"));
  const sortButtons = Array.from(document.querySelectorAll("[data-sort]"));
  const state = {
    from: 0, to: data.months.length - 1, metric: "visits",
    selected: "", sort: "total", direction: -1, search: "",
  };

  const getRange = () => data.months.slice(state.from, state.to + 1);
  const getValues = (article) => article[state.metric].slice(state.from, state.to + 1);
  const getStatistics = (article) => {
    const series = summarize(getValues(article));
    const isFullRange = state.from === 0 && state.to === data.months.length - 1;
    const independentTotal = state.metric === "organic" ? article.periodOrganic : article.periodVisits;
    if (!isFullRange || !isCount(independentTotal)) return { ...series, independent: false };
    return { ...series, total: independentTotal, partial: false, independent: true };
  };

  const renderChart = (months, values, partialMonths, defaultMessage) => {
    chart.replaceChildren();
    chart.style.setProperty("--month-count", String(months.length));
    const axis = createNode("div", "axis");
    const plot = createNode("div", "plot");
    const columns = createNode("div", "columns");
    const labels = createNode("div", "month-labels");
    axis.setAttribute("aria-hidden", "true");
    labels.setAttribute("aria-hidden", "true");

    const { peak } = summarize(values);
    const step = scaleStep(peak);
    const axisTop = step * 4;

    for (let row = 0; row <= 4; row += 1) {
      const y = (100 - row * 25) + "%";
      const gridline = createNode("span", "gridline");
      const label = createNode("span", "", numbers.format(row * step));
      gridline.style.top = y;
      label.style.top = y;
      plot.append(gridline);
      axis.append(label);
    }

    let activeBar = null;
    months.forEach((month, index) => {
      const value = values[index];
      const label = value === null ? "нет строки в отчёте" : countText(value, partialMonths[index]) + " виз.";
      const readout = monthName(month) + " — " + label;
      const button = createNode("button", "bar-button");
      button.type = "button";
      button.title = readout;
      button.setAttribute("aria-label", readout);
      button.setAttribute("aria-pressed", "false");
      button.classList.toggle("is-peak", value > 0 && value === peak);
      button.classList.toggle("is-zero", value === 0);
      button.classList.toggle("is-missing", value === null);

      const bar = createNode("span", "bar");
      bar.style.setProperty("--bar-height", (value / axisTop * 100) + "%");
      button.append(bar);
      button.addEventListener("click", () => {
        const next = activeBar === button ? null : button;
        activeBar?.setAttribute("aria-pressed", "false");
        activeBar = next;
        activeBar?.setAttribute("aria-pressed", "true");
        insight.textContent = activeBar ? readout : defaultMessage;
      });
      columns.append(button);

      const [name, year] = monthName(month, true).split(" ");
      const tick = createNode("div");
      tick.append(createNode("span", "", name), createNode("span", "", year));
      labels.append(tick);
    });

    plot.append(columns);
    chart.append(axis, plot, labels);
    insight.textContent = defaultMessage;
  };

  const renderSummary = () => {
    const months = getRange();
    const valuesByArticle = data.articles.map(getValues);
    const totalsByMonth = months.map((_month, index) => summarize(valuesByArticle.map((series) => series[index])));
    const allVisits = totalsByMonth.map(({ total }) => total);
    const activeIndex = data.articles.findIndex((article) => String(article.id) === state.selected);
    const hasArticle = activeIndex !== -1;
    const values = hasArticle ? valuesByArticle[activeIndex] : allVisits;
    const partialMonths = hasArticle ? values.map((value) => value === null) : totalsByMonth.map(({ partial }) => partial);
    const { peak, peakIndex } = summarize(values);
    const statistics = data.articles.map(getStatistics);
    const blogTotal = summarize(statistics.map(({ total }) => total)).total;
    const selected = hasArticle ? statistics[activeIndex] : {
      total: blogTotal,
      partial: statistics.some(({ partial }) => partial),
      independent: statistics.some(({ independent }) => independent),
    };
    get("total-label").textContent = selected.independent ? "Визиты за весь период" : "Видимые визиты за период";
    get("period-total").textContent = countText(selected.total, selected.partial);
    get("period-peak").textContent = peakIndex === -1
      ? "—" : monthName(months[peakIndex], true) + " · " + countText(peak, partialMonths[peakIndex]);
    get("context-label").textContent = hasArticle ? "Доля в учтённом трафике блога" : "Статей с учтёнными визитами";
    get("context-value").textContent = hasArticle
      ? (blogTotal > 0 && selected.total !== null ? percents.format(selected.total * 100 / blogTotal) + "%" : "—")
      : numbers.format(statistics.filter(({ total }) => total > 0).length);
    get("period-note").hidden = !selected.independent || !partialMonths.some(Boolean);

    const lastIndex = values.findLastIndex((value) => value !== null);
    let message = "За выбранный период нет строк в отчёте.";
    if (lastIndex !== -1) {
      const lastMonth = monthName(months[lastIndex]);
      const previousIndex = lastIndex - 1;
      const lastValue = values[lastIndex];
      const trailing = lastIndex < values.length - 1;
      message = (trailing ? "Последний месяц с видимыми данными — " + lastMonth
        : lastMonth[0].toUpperCase() + lastMonth.slice(1)) + ": " + countText(lastValue, partialMonths[lastIndex]) + " виз.";
      if (previousIndex >= 0 && !trailing && !partialMonths[lastIndex] && !partialMonths[previousIndex]) {
        message += " — " + gainText(lastValue, values[previousIndex]) + ".";
      }
    }
    renderChart(months, values, partialMonths, message);
  };

  const makeRow = (article, statistics, months) => {
    const row = createNode("tr");
    const isSelected = String(article.id) === state.selected;
    row.classList.toggle("is-active", isSelected);

    const headingCell = createCell("", "title-cell");
    const show = createNode("button", "article-name", article.title);
    show.type = "button";
    show.setAttribute("aria-pressed", String(isSelected));
    show.title = "Показать визиты статьи на графике";
    show.addEventListener("click", () => {
      state.selected = String(article.id);
      articleSelect.value = state.selected;
      render();
      title.focus({ preventScroll: true });
      title.scrollIntoView({ block: "center" });
    });

    const link = createNode("a", "article-url", "На сайте");
    link.href = article.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute("aria-label", "На сайте: " + article.title);
    const date = new Date(article.published);
    const label = `№${article.id}` + (Number.isNaN(date.getTime()) ? "" : ` · ${postDates.format(date)}`);
    const meta = createNode("div", "article-meta");
    meta.append(createNode("span", "", label), link);
    headingCell.append(show, meta);

    const totalCell = createCell(countText(statistics.total, statistics.partial), "table-total");
    const peakCell = createCell(statistics.peak > 0 ? monthName(months[statistics.peakIndex], true) : "—");
    if (statistics.peak > 0) {
      peakCell.append(createNode("div", "table-peak", numbers.format(statistics.peak) + " виз."));
    }
    row.append(headingCell, totalCell, peakCell);
    return row;
  };

  const renderTable = () => {
    const months = getRange();
    const cmp = new Intl.Collator("ru-RU", { numeric: true });
    const shown = data.articles.filter((article) => article.search.includes(state.search))
      .map((article) => ({ article, statistics: getStatistics(article) }));
    shown.sort((a, b) => {
      const titles = cmp.compare(a.article.title, b.article.title);
      if (state.sort === "title") return titles * state.direction;
      const left = a.statistics[state.sort];
      const right = b.statistics[state.sort];
      if (left === null || right === null) {
        return (left === null ? 1 : 0) - (right === null ? 1 : 0) || titles;
      }
      const order = left - right;
      return order * state.direction || titles;
    });

    const allCount = data.articles.length;
    get("article-count").textContent = shown.length === allCount
      ? "· " + allCount : "· " + shown.length + " из " + allCount;
    get("article-rows").replaceChildren(...shown.map(({ article, statistics }) => makeRow(article, statistics, months)));
    get("empty-search").hidden = shown.length > 0;
    sortButtons.forEach((button) => {
      const cell = button.closest("th");
      if (button.dataset.sort === state.sort) {
        cell.setAttribute("aria-sort", state.direction === 1 ? "ascending" : "descending");
      } else {
        cell.removeAttribute("aria-sort");
      }
    });
  };

  const render = () => {
    renderSummary();
    renderTable();
  };

  const syncDates = () => {
    monthFrom.value = String(state.from);
    monthTo.value = String(state.to);
  };

  [monthFrom, monthTo].forEach((select) => {
    select.append(...data.months.map((month, index) => createOption(index, monthName(month))));
  });
  syncDates();
  monthFrom.addEventListener("change", () => {
    state.from = Number(monthFrom.value);
    state.to = Math.max(state.to, state.from);
    syncDates();
    render();
  });
  monthTo.addEventListener("change", () => {
    state.to = Number(monthTo.value);
    state.from = Math.min(state.from, state.to);
    syncDates();
    render();
  });
  get("reset-period").addEventListener("click", () => {
    state.from = 0;
    state.to = data.months.length - 1;
    syncDates();
    render();
  });

  const articlesByTitle = [...data.articles].sort((a, b) => a.title.localeCompare(b.title, "ru-RU"));
  articleSelect.append(createOption("", "Все статьи"),
    ...articlesByTitle.map((article) => createOption(article.id, article.title)));
  articleSelect.addEventListener("change", () => {
    state.selected = articleSelect.value;
    render();
  });
  get("article-search").addEventListener("input", (event) => {
    state.search = normalized(event.currentTarget.value);
    renderTable();
  });

  metricButtons.forEach((button) => {
    if (button.dataset.metric === "organic" && !data.hasOrganic) {
      button.disabled = true;
      button.title = "В выгрузке нет разбивки по поисковым визитам";
      return;
    }
    button.addEventListener("click", () => {
      state.metric = button.dataset.metric;
      metricButtons.forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
      render();
    });
  });

  sortButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const key = button.dataset.sort;
      state.direction = key === state.sort ? -state.direction : (key === "title" ? 1 : -1);
      state.sort = key;
      renderTable();
    });
  });

  if (typeof data.sourceNote === "string" && data.sourceNote.trim()) {
    const note = get("source-note");
    note.textContent = data.sourceNote;
    note.hidden = false;
  }
  render();
}

try {
  makeDashboard(prepareData(window.BLOG_TRAFFIC));
  document.getElementById("dashboard").hidden = false;
} catch (error) {
  const notice = document.getElementById("data-error");
  notice.textContent = "Не удалось открыть данные отчёта.";
  notice.hidden = false;
  console.error(error);
}
