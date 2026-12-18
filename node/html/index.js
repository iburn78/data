let currentSection = "";
let currentItems = [];
let lastTagSearchQuery = "";
let listPlotLoadId = 0;
let listPlotSection = "";
let qpMarketPlotLoadId = 0;
let plotlyLoadPromise = null;
let manualLoadId = 0;
let searchHelpRequest = 0;
let listScopes = null;
let categorizations = null;
const expandedScopes = new Map();

const HANGUL_INITIALS = [
    "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ",
    "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
];
const DOUBLE_HANGUL_INITIALS = {
    "ㄱ": "ㄲ",
    "ㄷ": "ㄸ",
    "ㅂ": "ㅃ",
    "ㅅ": "ㅆ",
    "ㅈ": "ㅉ",
};

function scopeCharacters(label) {
    if (label === "0-9") return "0123456789";
    if (/^[A-Z]-[A-Z]$/.test(label)) {
        const [first, last] = label.split("-").map(letter => letter.charCodeAt(0));
        return Array.from({ length: last - first + 1 }, (_, index) =>
            String.fromCharCode(first + index)
        ).join("");
    }
    if (/^[ㄱ-ㅎ]-[ㄱ-ㅎ]$/.test(label)) {
        const [first, last] = label.split("-");
        const firstIndex = HANGUL_INITIALS.indexOf(first);
        const lastIndex = HANGUL_INITIALS.indexOf(last);
        if (firstIndex >= 0 && lastIndex >= firstIndex) {
            return HANGUL_INITIALS.slice(firstIndex, lastIndex + 1).join("");
        }
    }

    const characters = new Set();
    for (const character of label.normalize("NFC")) {
        if (HANGUL_INITIALS.includes(character)) {
            characters.add(character);
            if (DOUBLE_HANGUL_INITIALS[character]) {
                characters.add(DOUBLE_HANGUL_INITIALS[character]);
            }
        } else if (/^[A-Z0-9]$/i.test(character)) {
            characters.add(character.toUpperCase());
        }
    }
    return [...characters].join("");
}

async function loadListScopes() {
    if (listScopes) return;
    const response = await fetch("/api/list-scopes");
    if (!response.ok) throw new Error("Could not load list scopes.");
    const result = await response.json();
    listScopes = result.scopes ?? {};
}

function getListScope(name, section) {
    const first = Array.from((name || "").trim().normalize("NFC"))[0] || "";
    if (!first) return "Others";

    const code = first.codePointAt(0);
    const initial = code >= 0xac00 && code <= 0xd7a3
        ? HANGUL_INITIALS[Math.floor((code - 0xac00) / 588)]
        : first.toUpperCase();
    return (listScopes?.[section] ?? []).find(label =>
        scopeCharacters(label).includes(initial)
    ) ?? "Others";
}

function getExpandedScopes(section) {
    if (!expandedScopes.has(section)) {
        expandedScopes.set(section, new Set());
    }
    return expandedScopes.get(section);
}

function renderListActions() {
    const actions = document.getElementById("list-actions");
    actions.replaceChildren();
    actions.hidden = !listScopes?.[currentSection];
    if (actions.hidden) return;

    for (const [label, title, expand] of [
        ["+", `Expand all ${sections[currentSection].toLowerCase()} groups`, true],
        ["−", `Collapse all ${sections[currentSection].toLowerCase()} groups`, false],
    ]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "list-action";
        button.textContent = label;
        button.title = title;
        button.setAttribute("aria-label", title);
        button.addEventListener("click", () => {
            expandedScopes.set(
                currentSection,
                expand
                    ? new Set([...listScopes[currentSection], "Others"])
                    : new Set(),
            );
            renderSection();
        });
        actions.appendChild(button);
    }

    const totalCount = currentSection === "profiles"
        ? currentItems.filter(item => !item.isSegment).length
        : currentItems.length;
    const totalLabel = {
        profiles: "profiles",
        components: "components",
        valuechains: "value chains",
    }[currentSection];
    const total = document.createElement("span");
    total.className = "list-total-count";
    total.textContent = `(${totalCount} ${totalLabel})`;
    actions.appendChild(total);
}

function hideSearchHelp() {
    searchHelpRequest += 1;
    document.getElementById("search-help").hidden = true;
}

async function showSearchHelp() {
    const help = document.getElementById("search-help");
    const request = ++searchHelpRequest;
    help.hidden = false;
    help.textContent = "Loading search tips…";

    try {
        const response = await fetch("/api/search-help");
        if (!response.ok) throw new Error("Could not load search tips.");
        const result = await response.json();
        if (request !== searchHelpRequest) return;
        help.textContent = result.text || "";
    } catch (error) {
        if (request !== searchHelpRequest) return;
        help.textContent = error.message || "Could not load search tips.";
    }
}

function hideListPlot() {
    listPlotLoadId += 1;
    document.getElementById("model-list-plot").hidden = true;
}

function hideQPMarketPlot() {
    document.getElementById("qp-market-plot").hidden = true;
}

function hideFGChart() {
    document.getElementById("fg-chart-page").hidden = true;
    document.getElementById("rates-page").hidden = true;
    document.getElementById("flows-page").hidden = true;
}

function hideRatesPage() {
    document.getElementById("rates-page").hidden = true;
}

function hideFlowsPage() {
    document.getElementById("flows-page").hidden = true;
}

function openRatesImage(image) {
    const popupWidth = Math.round(window.screen.availWidth * 0.85);
    const popupHeight = Math.round(window.screen.availHeight * 0.8);
    const popupLeft = window.screen.availLeft + Math.round((window.screen.availWidth - popupWidth) / 2);
    const popupTop = window.screen.availTop + Math.round(window.screen.availHeight * 0.08);
    const features = `popup=yes,width=${popupWidth},height=${popupHeight},left=${popupLeft},top=${popupTop},resizable=yes,scrollbars=yes`;
    const popup = window.open("", `rates-image-${image.src.split("/").pop()}`, features);
    if (!popup) return;

    const title = image.closest("article")?.querySelector("h2")?.textContent.trim() || image.alt;
    popup.document.open();
    popup.document.write("<!DOCTYPE html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"></head><body></body></html>");
    popup.document.close();
    popup.document.title = title;
    popup.document.documentElement.style.cssText = "width:100%;height:100%;margin:0;background:#111";
    popup.document.body.style.cssText = "width:100%;height:100%;margin:0;display:grid;place-items:center;overflow:hidden";
    const expanded = popup.document.createElement("img");
    expanded.src = image.src;
    expanded.alt = image.alt;
    expanded.style.cssText = "display:block;width:100%;height:100%;object-fit:contain";
    popup.document.body.appendChild(expanded);
}

document.addEventListener("click", event => {
    const image = event.target.closest?.(".rates-reference-image");
    if (image) openRatesImage(image);
});

document.addEventListener("keydown", event => {
    const image = event.target.closest?.(".rates-reference-image");
    if (image && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        openRatesImage(image);
    }
});

async function showRatesPage() {
    hideQPMarketPlot(); hideFGChart(); hideRatesPage(); hideFlowsPage(); hideSearchHelp(); hideListPlot();
    document.getElementById("file-list").replaceChildren();
    document.getElementById("content").replaceChildren();
    document.getElementById("list-actions").hidden = true;
    const page = document.getElementById("rates-page");
    page.hidden = false;
    const updated = document.getElementById("rates-updated");
    updated.textContent = "Loading…";
    try {
        const [Plotly, response] = await Promise.all([loadPlotly(), fetch("/api/rates")]);
        if (!response.ok) throw new Error("Could not load rates and FX data.");
        const data = await response.json();
        const date = data.meta?.downloaded_at ? new Date(data.meta.downloaded_at) : null;
        updated.textContent = date && !Number.isNaN(date.valueOf())
            ? `Updated ${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date)} KST`
            : "Updated —";
        const narrow = window.matchMedia("(max-width: 720px)").matches;
        const base = { paper_bgcolor: "#fff", plot_bgcolor: "#fff", font: { color: "#252a31", family: "-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" }, margin: { l: narrow ? 32 : 44, r: narrow ? 6 : 10, t: 62, b: 48 }, autosize: true };
        const config = { responsive: true, displaylogo: false };
        const plottedSeries = [
            ...["KR1Y", "KR10Y", "KR30Y"].map(key => ({ rows: data.kr_bonds || [], key })),
            ...["US1Y", "US10Y", "US30Y"].map(key => ({ rows: data.us_bonds || [], key })),
            { rows: data.kor_usd_fx || [], key: "Close" },
        ];
        const seriesBounds = plottedSeries.map(({ rows, key }) => rows
            .filter(row => row.Date && row[key] !== null && row[key] !== undefined && Number.isFinite(Number(row[key])))
            .map(row => row.Date)
            .sort());
        const usableBounds = seriesBounds.filter(dates => dates.length);
        const commonStart = usableBounds.length === plottedSeries.length
            ? usableBounds.reduce((latest, dates) => dates[0] > latest ? dates[0] : latest, usableBounds[0][0])
            : null;
        const commonEnd = usableBounds.length === plottedSeries.length
            ? usableBounds.reduce((earliest, dates) => dates[dates.length - 1] < earliest ? dates[dates.length - 1] : earliest, usableBounds[0][usableBounds[0].length - 1])
            : null;
        const commonRange = commonStart && commonEnd && commonStart <= commonEnd ? [commonStart, commonEnd] : undefined;
        const draw = (element, rows, title, unit, visibleKeys) => {
            const dates = rows.map(row => row.Date);
            const keys = visibleKeys.filter(key => Object.hasOwn(rows[0] || {}, key));
            const colors = ["#315f9b", "#d1664d", "#55946c", "#8266a8", "#c39a36", "#3d9b9a", "#aa6681"];
            const traces = keys.map((key, i) => ({ type: "scatter", mode: "lines", name: key, x: dates, y: rows.map(row => row[key]), connectgaps: false, line: { color: colors[i % colors.length], width: 1.8 }, hovertemplate: `%{x}<br>${key}: %{y:.3f} ${unit}<extra></extra>` }));
            const latest = commonEnd ? new Date(`${commonEnd}T00:00:00Z`) : null;
            const periodLines = latest ? [
                { days: Number(data.meta?.base_period_days), label: "(b)" },
                { days: Number(data.meta?.measure_period_days), label: "(m)" },
            ].filter(item => Number.isFinite(item.days) && item.days > 0).map(item => {
                const markerDate = new Date(latest);
                markerDate.setUTCDate(markerDate.getUTCDate() - item.days);
                const x = markerDate.toISOString().slice(0, 10);
                return { x, label: item.label };
            }) : [];
            const shapes = periodLines.map(({ x }) => ({ type: "line", xref: "x", yref: "paper", x0: x, x1: x, y0: 0, y1: 1, line: { color: "#d64545", width: 1.5, dash: "dot" } }));
            const annotations = periodLines.map(({ x, label }) => ({ x, y: 1, xref: "x", yref: "paper", text: label, showarrow: false, yshift: 10, font: { color: "#c83232", size: 12 }, bgcolor: "rgba(255,255,255,0.85)" }));
            Plotly.newPlot(element, traces, { ...base, xaxis: { title: "Date", type: "date", range: commonRange, tickformat: "%Y-%m" }, yaxis: { title, ticksuffix: unit === "%" ? "%" : "" }, legend: { orientation: "h", y: 1.14, x: 0 }, shapes, annotations, height: 310 }, config);
        };
        draw("kr-rates-chart", data.kr_bonds || [], "Yield", "%", ["KR1Y", "KR10Y", "KR30Y"]);
        draw("us-rates-chart", data.us_bonds || [], "Yield", "%", ["US1Y", "US10Y", "US30Y"]);
        draw("kor-usd-chart", data.kor_usd_fx || [], "KRW per USD", "KRW", ["Close"]);
    } catch (error) { updated.textContent = error.message || "Could not load rates and FX data."; }
}

async function showFlowsPage() {
    hideQPMarketPlot(); hideFGChart(); hideRatesPage(); hideFlowsPage(); hideSearchHelp(); hideListPlot();
    document.getElementById("file-list").replaceChildren();
    document.getElementById("content").replaceChildren();
    document.getElementById("list-actions").hidden = true;
    const page = document.getElementById("flows-page");
    page.hidden = false;
    const updated = document.getElementById("flows-updated");
    updated.textContent = "Loading…";
    try {
        const [Plotly, response] = await Promise.all([loadPlotly(), fetch("/api/market-flows")]);
        if (!response.ok) throw new Error("Could not load market flows data.");
        const data = await response.json();
        const date = data.meta?.downloaded_at ? new Date(data.meta.downloaded_at) : null;
        updated.textContent = date && !Number.isNaN(date.valueOf())
            ? `Updated ${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date)}`
            : "Updated —";
        const narrow = window.matchMedia("(max-width: 720px)").matches;
        const base = { paper_bgcolor: "#fff", plot_bgcolor: "#fff", font: { color: "#252a31", family: "-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" }, margin: { l: narrow ? 36 : 48, r: narrow ? 30 : 42, t: 58, b: 48 }, autosize: true };
        const config = { responsive: true, displaylogo: false };
        const colors = ["#315f9b", "#d1664d", "#55946c"];
        const rows = key => data[key] || [];
        const ordered = records => [...records].sort((a, b) => String(a["일자"]).localeCompare(String(b["일자"])));
        const periodMarkers = records => {
            const latestDate = ordered(records).map(row => row["일자"]).filter(Boolean).at(-1);
            if (!latestDate) return { shapes: [], annotations: [] };
            const latest = new Date(`${latestDate}T00:00:00Z`);
            const markers = [
                { days: Number(data.meta?.base_period_days), label: "(b)" },
                { days: Number(data.meta?.measure_period_days), label: "(m)" },
            ].filter(item => Number.isFinite(item.days) && item.days > 0).map(item => {
                const markerDate = new Date(latest);
                markerDate.setUTCDate(markerDate.getUTCDate() - item.days);
                return { x: markerDate.toISOString().slice(0, 10), label: item.label };
            });
            return {
                shapes: markers.map(({ x }) => ({ type: "line", xref: "x", yref: "paper", x0: x, x1: x, y0: 0, y1: 1, line: { color: "#d64545", width: 1.5, dash: "dot" } })),
                annotations: markers.map(({ x, label }) => ({ x, y: 1, xref: "x", yref: "paper", text: label, showarrow: false, yshift: 10, font: { color: "#c83232", size: 12 }, bgcolor: "rgba(255,255,255,0.85)" })),
            };
        };
        const numeric = (row, key, divisor = 1) => {
            const value = row[key];
            if (value == null || value === "") return null;
            const parsed = Number(String(value).replaceAll(",", ""));
            return Number.isFinite(parsed) ? parsed / divisor : null;
        };
        const lineTrace = (records, key, label, i, { axis = "y", divisor = 1, percent = false } = {}) => {
            const rows = ordered(records);
            const values = rows.map(row => numeric(row, key, divisor));
            const lastIndex = values.findLastIndex(value => value !== null);
            const display = value => {
                if (percent) return `${value.toFixed(1)}%`;
                if (key === "잔고주수" && Math.abs(value) >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
                if (key === "잔고주수" && Math.abs(value) >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
                return value.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
            };
            const latestValue = lastIndex >= 0 ? values[lastIndex] : null;
            const legendLabel = latestValue === null ? label : `${label}(${display(latestValue)})`;
            return {
                type: "scatter", mode: "lines", name: legendLabel,
                x: rows.map(row => row["일자"]), y: values,
                yaxis: axis, connectgaps: false,
                line: { color: colors[i % colors.length], width: 1.8 },
                hovertemplate: `%{x}<br>${label}: %{y:,.3f}${percent ? "%" : ""}<extra></extra>`,
            };
        };
        const ratioRows = () => {
            const deposits = new Map(rows("market_fund_trend").map(row => [row["일자"], numeric(row, "투자자예탁금")]));
            return rows("margin_financing_trend").map(row => {
                const deposit = deposits.get(row["일자"]);
                const credit = numeric(row, "신용융자 전체");
                return { ...row, credit_ratio: deposit > 0 && credit !== null ? credit / deposit * 100 : null };
            });
        };
        const flowRatio = ratioRows();
        const draw = (element, records, keys, title, rightTitle = null, rightAxisOptions = {}) => {
            const markers = periodMarkers(records);
            const layout = {
                ...base,
                xaxis: { title: "Date", type: "date", tickformat: "%Y-%m" },
                yaxis: { title, separatethousands: true },
                legend: { orientation: "h", y: 1.14, x: 0 },
                shapes: markers.shapes, annotations: markers.annotations, height: 310,
            };
            if (rightTitle) layout.yaxis2 = { title: rightTitle, overlaying: "y", side: "right", separatethousands: true, showgrid: false, ...rightAxisOptions };
            Plotly.newPlot(element, keys.map(([key, label, axis, divisor, percent], i) => lineTrace(records, key, label, i, { axis, divisor, percent })), layout, config);
        };
        const ratioAxis = { range: [0, 50], dtick: 10, ticksuffix: "%", zeroline: false };
        const ratioLine = ["credit_ratio", "전체/투자자예탁금", "y2", 1, true];
        draw("market-fund-trend-chart", rows("market_fund_trend"), [["투자자예탁금", "투자자예탁금", "y", 1e6], ["장내파생상품 거래예수금", "장내파생상품 거래예수금", "y", 1e6]], "조원");
        draw("margin-financing-trend-chart", flowRatio, [["신용융자 전체", "전체", "y", 1e6], ["신용융자 유가증권", "Kospi", "y", 1e6], ["신용융자 코스닥", "Kosdaq", "y", 1e6], ratioLine], "조원", "Credit ratio", ratioAxis);
        const stockRows = ordered(rows("stock_lending_trend"));
        const stockAmounts = stockRows.map(row => numeric(row, "잔고금액", 1e6)).filter(value => value !== null);
        if (stockAmounts.length) {
            const low = Math.min(...stockAmounts);
            const high = Math.max(...stockAmounts);
            const axisMin = Math.floor((low - 20) / 40) * 40 + 20;
            const axisMax = Math.max(axisMin + 80, Math.ceil((high - 20) / 40) * 40 + 20);
            draw("stock-lending-trend-chart", stockRows, [["잔고주수", "잔고주수", "y", 1], ["잔고금액", "잔고금액", "y2", 1e6]], "Shares", "조원", { range: [axisMin, axisMax], dtick: 40, tickformat: ".0f" });
        } else {
            draw("stock-lending-trend-chart", stockRows, [["잔고주수", "잔고주수", "y", 1], ["잔고금액", "잔고금액", "y2", 1e6]], "Shares", "조원");
        }
    } catch (error) { updated.textContent = error.message || "Could not load market flows data."; }
}

async function showFGChart() {
    hideQPMarketPlot();
    hideFGChart();
    hideSearchHelp();
    hideListPlot();
    document.getElementById("file-list").replaceChildren();
    document.getElementById("content").replaceChildren();
    document.getElementById("list-actions").hidden = true;
    const page = document.getElementById("fg-chart-page");
    page.hidden = false;
    const scoreLabel = document.getElementById("fg-score-label");
    scoreLabel.textContent = "Loading latest KOSPI sentiment…";
    try {
        const [Plotly, response] = await Promise.all([
            loadPlotly(), fetch("/api/kospi-fear-greed"),
        ]);
        if (!response.ok) throw new Error("Could not load KOSPI Fear & Greed data.");
        const data = await response.json();
        const colors = { "Extreme Fear": "#c94141", Fear: "#ed8b43", Neutral: "#d4b94c", Greed: "#78ad72", "Extreme Greed": "#41966e" };
        const color = colors[data.label] || "#6b7280";
        const generatedAt = data.meta?.generated_at_utc;
        const generatedParts = generatedAt
            ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(generatedAt))
            : [];
        const generatedValue = Object.fromEntries(generatedParts.map(part => [part.type, part.value]));
        const generatedKorea = generatedValue.year
            ? `${generatedValue.year}-${generatedValue.month}-${generatedValue.day} ${generatedValue.hour}:${generatedValue.minute}`
            : "—";
        document.getElementById("fg-generated").textContent = `Generated ${generatedKorea} KST`;
        const narrow = window.matchMedia("(max-width: 720px)").matches;
        const base = { paper_bgcolor: "#fff", plot_bgcolor: "#fff", font: { color: "#252a31", family: "-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" }, margin: { l: narrow ? 30 : 40, r: narrow ? 5 : 10, t: 18, b: 42 }, autosize: true };
        const config = { responsive: true, displaylogo: false };
        scoreLabel.textContent = `${data.label || "—"} · ${Number(data.score).toFixed(0)} / 100`;
        scoreLabel.style.color = color;
        Plotly.newPlot("fg-score-chart", [{ type: "bar", orientation: "h", x: [data.score], y: ["Score"], marker: { color }, hovertemplate: "%{x}/100<extra></extra>" }], { ...base, xaxis: { range: [0, 100], dtick: 20, title: "Score (0–100)" }, yaxis: { visible: false }, margin: { l: 8, r: 12, t: 8, b: 42 }, height: 135, showlegend: false }, config);
        const history = data.history || {};
        const historyOrder = ["year", "month", "week", "prev_close"];
        const historyEntries = historyOrder
            .filter(key => history[key] !== null && history[key] !== undefined && Number.isFinite(Number(history[key])))
            .map(key => [key, history[key]]);
        const historyValues = historyEntries.map(([, value]) => Number(value));
        Plotly.newPlot("fg-history-chart", [{ type: "scatter", mode: "lines+markers+text", x: historyEntries.map(([key]) => key), y: historyValues, text: historyValues.map(value => String(value)), textposition: "top center", line: { color: "#738096", width: 2.5 }, marker: { size: 8 }, hovertemplate: "%{x}: %{y}<extra></extra>" }], { ...base, xaxis: { title: "Older → Recent", type: "category" }, yaxis: { title: "Score (0–100)", range: [0, 100] }, height: 300 }, config);
        const kospi = data.kospi?.recent_30d || [];
        const sessions = kospi.map((_, i) => i + 1);
        document.getElementById("fg-kospi-current").textContent = `${Number(data.kospi?.level).toLocaleString(undefined, { maximumFractionDigits: 2 })} pts`;
        Plotly.newPlot("fg-kospi-chart", [{ type: "scatter", mode: "lines", x: sessions, y: kospi, line: { color: "#315f9b", width: 2.5 }, fill: "tozeroy", fillcolor: "rgba(49,95,155,0.08)", hovertemplate: "Session %{x}<br>%{y:,.2f} pts<extra>KOSPI</extra>" }], { ...base, xaxis: { title: "Trading session (oldest → latest)", dtick: 5 }, yaxis: { title: "KOSPI (index points)" }, height: 280 }, config);
        document.getElementById("fg-kospi-change").textContent = `${Number(data.kospi?.change_pct).toFixed(2)}%`;
        document.getElementById("fg-kospi-rank").textContent = `${data.kospi?.today_rank_60d ?? "—"} / 60`;
        document.getElementById("fg-usdkrw-value").textContent = Number(data.usd_krw).toLocaleString(undefined, { maximumFractionDigits: 2 });
        const components = data.components || [];
        Plotly.newPlot("fg-components-chart", [{ type: "bar", orientation: "h", x: components.map(item => item.score), y: components.map(item => item.name), marker: { color: "#738096" }, text: components.map(item => String(item.score)), textposition: "auto", hovertemplate: "%{y}<br>Score %{x}/100<extra></extra>" }], { ...base, xaxis: { title: "Score (0–100)", range: [0, 100] }, yaxis: { automargin: true, autorange: "reversed" }, margin: { l: narrow ? 86 : 112, r: narrow ? 5 : 10, t: 18, b: 48 }, height: Math.max(280, components.length * 42) }, config);
        const notes = document.getElementById("fg-component-notes"); notes.replaceChildren();
        components.forEach(item => { const p = document.createElement("p"); p.textContent = `${item.name} (${item.weight}%): ${item.note}`; notes.appendChild(p); });
        const flows = (data.foreign_flow?.recent || []).filter(item => item.date && [item.individual, item.foreign, item.institution].some(value => value !== null && value !== undefined && Number.isFinite(Number(value))));
        Plotly.newPlot("fg-flows-chart", [
            ["individual", "Individuals", "#4775ab"], ["foreign", "Foreign", "#d1664d"], ["institution", "Institutions", "#55946c"],
        ].map(([key, name, line]) => ({ type: "bar", name, x: flows.map(item => String(item.date).slice(5, 10)), customdata: flows.map(item => item.date), y: flows.map(item => item[key]), marker: { color: line }, hovertemplate: `${name}<br>%{customdata}<br>%{y:,.0f} 100m KRW<extra></extra>` })), { ...base, barmode: "relative", xaxis: { type: "category", categoryorder: "array", categoryarray: flows.map(item => String(item.date).slice(5, 10)), tickangle: 0, automargin: true }, yaxis: { title: "Net purchases (KRW 100 million)", zeroline: true }, legend: { orientation: "h", y: 1.12 }, margin: { l: narrow ? 42 : 52, r: narrow ? 5 : 10, t: 40, b: 40 }, height: 310 }, config);
        const forces = data.three_forces || {};
        Plotly.newPlot("fg-forces-chart", [
            ["individual", "Individuals", "#4775ab"], ["foreign", "Foreign", "#d1664d"], ["institution", "Institutions", "#55946c"],
        ].map(([key, name, line]) => ({ type: "bar", name, x: ["Latest 5 sessions", "Latest 20 sessions"], y: [forces.recent_5d?.[key], forces.recent_window?.[key]], marker: { color: line }, hovertemplate: `${name}<br>%{x}<br>%{y:,.0f} 100m KRW<extra></extra>` })), { ...base, barmode: "group", yaxis: { title: "Net purchases (KRW 100 million)", zeroline: true }, legend: { orientation: "h", y: 1.12 }, margin: { l: narrow ? 42 : 54, r: narrow ? 5 : 10, t: 40, b: 55 }, height: 310 }, config);
        document.getElementById("fg-flow-summary").textContent = `Foreign investor flow latest: ${Number(data.foreign_flow?.latest_net).toLocaleString()} (KRW 100 million); latest 5-session trend: ${Number(data.foreign_flow?.trend_5d).toLocaleString()}.`;
        document.getElementById("fg-method").textContent = `Method: ${data.meta?.methodology || "—"}.`;
    } catch (error) { scoreLabel.textContent = error.message || "Could not load the chart."; }
}

async function loadCategorizations() {
    if (categorizations) return categorizations;
    const response = await fetch("/api/categorizations");
    if (!response.ok) throw new Error("Could not load categorization options.");
    const payload = await response.json();
    categorizations = payload.categorizations || [];
    return categorizations;
}

function setSelectOptions(select, options, selected) {
    const previous = selected || select.value;
    select.replaceChildren(...options.map(value => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = value;
        return option;
    }));
    select.value = options.includes(previous) ? previous : (options[0] || "");
}

async function showQPMarketPlot(refreshCategories = false) {
    const loadId = ++qpMarketPlotLoadId;
    const section = document.getElementById("qp-market-plot");
    section.hidden = false;
    document.getElementById("search-help").hidden = true;
    document.getElementById("file-list").replaceChildren();
    document.getElementById("content").replaceChildren();
    hideListPlot();

    try {
        const model = document.getElementById("qp-model-select").value;
        const categorizationOptions = await loadCategorizations();
        if (loadId !== qpMarketPlotLoadId) return;
        const categorizationSelect = document.getElementById("qp-categorization-select");
        setSelectOptions(categorizationSelect, categorizationOptions);
        const categorization = categorizationSelect.value;
        const categorySelect = document.getElementById("qp-category-select");
        if (refreshCategories) {
            const categoryQuery = new URLSearchParams({ model, categorization });
            const categoryResponse = await fetch(`/api/qp-market-categories?${categoryQuery}`);
            if (!categoryResponse.ok) throw new Error("Could not load available categories.");
            const { categories = [] } = await categoryResponse.json();
            if (loadId !== qpMarketPlotLoadId) return;
            setSelectOptions(categorySelect, categories);
            categorySelect.disabled = categories.length === 0;
            if (categories.length === 0) {
                const option = document.createElement("option");
                option.value = "";
                option.textContent = "No categories available";
                categorySelect.appendChild(option);
            }
        }
        const category = categorySelect.value;
        if (!category) {
            document.getElementById("qp-market-plot-chart").textContent =
                `No models have a saved category for ${categorization}.`;
            return;
        }
        const query = new URLSearchParams({ model, category, categorization });
        const [Plotly, response] = await Promise.all([
            loadPlotly(),
            fetch(`/api/qp-market-plot?${query}`),
        ]);
        if (!response.ok) throw new Error("Could not load financial data for this model and category.");
        const data = await response.json();
        if (loadId !== qpMarketPlotLoadId) return;
        const points = data.points || [];
        const amountThreshold = data.amount_threshold;
        const volatilityThreshold = data.volatility_threshold;
        const axisRange = (values, minimum, maximum) => {
            if (!values.length) return [minimum, maximum];

            const dataMinimum = Math.min(...values);
            const dataMaximum = Math.max(...values);
            const visibleMinimum = Math.max(dataMinimum, minimum);
            const visibleMaximum = Math.min(dataMaximum, maximum);
            if (visibleMinimum > visibleMaximum) return [minimum, maximum];

            const dataSpan = visibleMaximum - visibleMinimum;
            const padding = Math.max(dataSpan * 0.06, (maximum - minimum) * 0.01);
            return [
                Math.max(minimum, visibleMinimum - padding),
                Math.min(maximum, visibleMaximum + padding),
            ];
        };
        const xRange = axisRange(points.map(point => point.volatility), -50, 100);
        const yRange = axisRange(points.map(point => point.amount), -70, 150);
        const maxAbsAlpha = Math.max(...points.map(point => Math.abs(point.alpha)), 0);
        const sizeRef = maxAbsAlpha > 0 ? (2 * maxAbsAlpha) / (30 ** 2) : 1;

        const trace = {
            type: "scatter",
            mode: "markers+text",
            x: points.map(point => point.volatility),
            y: points.map(point => point.amount),
            text: points.map(point => point.label),
            textposition: "top right",
            textfont: { size: 10, color: "#354052" },
            customdata: points.map(point => [point.code, point.alpha, point.page_url]),
            hovertemplate: "%{text} (%{customdata[0]})<br>Volatility: %{x:.2f}%<br>Amount: %{y:.2f}%<br>Alpha (measure period): %{customdata[1]:.3f}%<extra></extra>",
            marker: {
                color: points.map(point => point.alpha > 0 ? "#111111" : point.alpha < 0 ? "#d62728" : "#7b8491"),
                size: points.map(point => Math.abs(point.alpha)),
                sizemode: "area",
                sizeref: sizeRef,
                line: { color: "#ffffff", width: 0.7 },
                opacity: 0.78,
            },
            showlegend: false,
        };
        const legendTraces = [
            { name: "+", color: "#111111" },
            { name: "-", color: "#d62728" },
        ].map(item => ({
            type: "scatter", mode: "markers", name: item.name, x: [null], y: [null],
            marker: { color: item.color, size: 11, line: { color: "#fff", width: 0.7 } },
            hoverinfo: "skip",
        }));
        const shapes = [
            ...[-amountThreshold, amountThreshold].map(y => ({ type: "line", xref: "paper", x0: 0, x1: 1, yref: "y", y0: y, y1: y, line: { color: "#008000", width: 1.3, dash: "dot" } })),
            ...[-volatilityThreshold, volatilityThreshold].map(x => ({ type: "line", yref: "paper", y0: 0, y1: 1, xref: "x", x0: x, x1: x, line: { color: "#008000", width: 1.3, dash: "dot" } })),
        ];
        const xSpan = xRange[1] - xRange[0];
        const ySpan = yRange[1] - yRange[0];
        const annotations = [
            { x: xRange[0] + xSpan * 0.05, y: yRange[1] - ySpan * 0.05, text: "confidence", xanchor: "left", yanchor: "top" },
            { x: xRange[1] - xSpan * 0.05, y: yRange[1] - ySpan * 0.05, text: "unstable", xanchor: "right", yanchor: "top" },
            { x: xRange[0] + xSpan * 0.05, y: yRange[0] + ySpan * 0.05, text: "consumed", xanchor: "left", yanchor: "bottom" },
            { x: xRange[1] - xSpan * 0.05, y: yRange[0] + ySpan * 0.05, text: "speculation", xanchor: "right", yanchor: "bottom" },
        ].map(annotation => ({ ...annotation, showarrow: false, font: { size: 15, color: "#006400", family: "Arial Black, Arial, sans-serif" }, bgcolor: "rgba(255,255,255,0.82)" }));

        const chart = document.getElementById("qp-market-plot-chart");
        await Plotly.newPlot(chart, [trace, ...legendTraces], {
            autosize: true,
            margin: { l: 82, r: 28, t: 38, b: 72 },
            paper_bgcolor: "#fff",
            plot_bgcolor: "#fff",
            legend: { title: { text: "Alpha (measure period, %)" }, orientation: "h", x: 0, xanchor: "left", y: 1.05, yanchor: "top" },
            xaxis: { title: { text: "Volatility (measure_to_base(%))" }, range: xRange, zeroline: true, zerolinecolor: "#000000", gridcolor: "#e8ebef", automargin: true },
            yaxis: { title: { text: "Amount (measure_to_base(%))" }, range: yRange, zeroline: true, zerolinecolor: "#000000", gridcolor: "#e8ebef", automargin: true },
            shapes,
            annotations,
        }, { responsive: true, displaylogo: false });
        chart.on("plotly_click", event => {
            const clickedPoint = event.points?.find(point => point.curveNumber === 0);
            const profileUrl = clickedPoint?.customdata?.[2];
            if (!profileUrl) return;
            const profileTab = window.open(profileUrl, "_blank");
            profileTab?.focus();
        });
    } catch (error) {
        if (loadId !== qpMarketPlotLoadId) return;
        const chart = document.getElementById("qp-market-plot-chart");
        chart.textContent = error.message || "Could not draw the QP market sentiment chart.";
    }
}

document.getElementById("qp-model-select").addEventListener("change", () => showQPMarketPlot(true));
document.getElementById("qp-categorization-select").addEventListener("change", () => showQPMarketPlot(true));
document.getElementById("qp-category-select").addEventListener("change", () => showQPMarketPlot(false));

function loadPlotly() {
    if (window.Plotly) return Promise.resolve(window.Plotly);
    if (plotlyLoadPromise) return plotlyLoadPromise;

    plotlyLoadPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "/plotly.min.js";
        script.onload = () => resolve(window.Plotly);
        script.onerror = () => {
            plotlyLoadPromise = null;
            reject(new Error("Could not load Plotly."));
        };
        document.head.appendChild(script);
    });
    return plotlyLoadPromise;
}

async function showListPlot(section, selectedCategorization) {
    const configs = {
        profiles: {
            endpoint: "/api/profile-cat-plot",
            loadingLabel: "profile",
            title: "Profiles",
        },
        components: {
            endpoint: "/api/collection-cat-plot?type=Component",
            loadingLabel: "component",
            title: "Components",
        },
        valuechains: {
            endpoint: "/api/collection-cat-plot?type=ValueChain",
            loadingLabel: "valuechain",
            title: "Value Chains",
        },
    };
    const config = configs[section];
    if (!config) return;
    listPlotSection = section;
    const loadId = ++listPlotLoadId;
    const plotPanel = document.getElementById("model-list-plot");
    const plot = document.getElementById("model-list-plot-chart");
    document.getElementById("model-list-plot-title").textContent = config.title;
    plotPanel.hidden = false;
    if (!plot.dataset.ready) plot.textContent = `Loading ${config.loadingLabel} plot…`;

    try {
        const [response] = await Promise.all([
            fetch(config.endpoint),
            loadPlotly(),
        ]);
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(payload.error || `Could not load ${config.loadingLabel} plot data (HTTP ${response.status}).`);
        }
        const {
            points,
            category_colors: colors,
            categorizations: availableCategorizations,
            default_categorization: defaultCategorization,
            x_axis_options: xAxisOptions,
            y_axis_options: yAxisOptions,
            selected_x_axis: defaultXAxis,
            selected_y_axis: defaultYAxis,
            plot_style: plotStyle,
        } = payload;
        if (loadId !== listPlotLoadId || plotPanel.hidden) return;
        const categorizationSelect = document.getElementById("model-list-categorization-select");
        setSelectOptions(
            categorizationSelect,
            availableCategorizations || [],
            selectedCategorization || defaultCategorization,
        );
        const categorization = categorizationSelect.value;
        const xAxisSelect = document.getElementById("model-list-x-axis-select");
        const yAxisSelect = document.getElementById("model-list-y-axis-select");
        setSelectOptions(xAxisSelect, Object.keys(xAxisOptions || {}), xAxisSelect.value || defaultXAxis);
        setSelectOptions(yAxisSelect, Object.keys(yAxisOptions || {}), yAxisSelect.value || defaultYAxis);
        for (const option of xAxisSelect.options) {
            option.textContent = xAxisOptions[option.value].select_label || xAxisOptions[option.value].label;
        }
        for (const option of yAxisSelect.options) {
            option.textContent = yAxisOptions[option.value].select_label || yAxisOptions[option.value].label;
        }
        const xAxis = xAxisSelect.value;
        const yAxis = yAxisSelect.value;
        const xAxisLabel = xAxisOptions[xAxis].label;
        const yAxisLabel = yAxisOptions[yAxis].label;

        const hasSelectedAxes = point =>
            point[xAxis] !== null && point[xAxis] !== undefined && Number.isFinite(Number(point[xAxis]))
            && point[yAxis] !== null && point[yAxis] !== undefined && Number.isFinite(Number(point[yAxis]));
        const grades = [...new Set(points.filter(hasSelectedAxes).map(point =>
            (point.categorizations || {})[categorization]
        ).filter(grade => /^[A-Z]$/.test(grade)))].sort();
        const traces = grades.map(category => {
            const categoryPoints = points.filter(point =>
                (point.categorizations || {})[categorization] === category
                && hasSelectedAxes(point)
            );
            const initialVisibility = (plotStyle.default_visible_categories || ["A", "B"])
                .includes(category) ? true : "legendonly";
            const markerTrace = {
                type: "scatter",
                mode: "markers",
                name: category,
                legendgroup: category,
                visible: initialVisibility,
                x: categoryPoints.map(point => point[xAxis]),
                y: categoryPoints.map(point => point[yAxis]),
                text: categoryPoints.map(point => point.label),
                customdata: categoryPoints.map(point => [point.page_url, point.code]),
                marker: { color: colors[category], size: plotStyle.marker_size, opacity: 0.85 },
                hovertemplate: "%{text}<br>Code: %{customdata[1]}<br>"
                    + `${xAxisLabel}: %{x:${xAxisOptions[xAxis].tickformat || ".2f"}}${xAxisOptions[xAxis].ticksuffix || ""}<br>`
                    + `${yAxisLabel}: %{y:${yAxisOptions[yAxis].tickformat || ".2f"}}${yAxisOptions[yAxis].ticksuffix || ""}`
                    + "<extra>" + category + "</extra>",
            };
            const labelTraces = [false, true].flatMap(bold => {
                const labelPoints = categoryPoints.filter(point => Boolean(point.bold_label) === bold);
                if (!labelPoints.length) return [];
                return [{
                    type: "scatter",
                    mode: "text",
                    name: `${category} labels`,
                    legendgroup: category,
                    showlegend: false,
                    visible: initialVisibility,
                    x: labelPoints.map(point => point[xAxis]),
                    y: labelPoints.map(point => point[yAxis]),
                    text: labelPoints.map(point => point.label),
                    textposition: labelPoints.map(() => plotStyle.label_position),
                    textfont: {
                        color: colors[category],
                        size: plotStyle.label_font_size,
                        weight: bold ? 700 : 400,
                    },
                    customdata: labelPoints.map(point => [point.page_url, point.code]),
                    hoverinfo: "none",
                    meta: { modelListLabelTrace: true },
                }];
            });
            return [markerTrace, ...labelTraces];
        });
        const plotTraces = traces.flat();

        if (!plot.dataset.ready) plot.replaceChildren();
        await window.Plotly.react(plot, plotTraces, {
            title: { text: "" },
            template: "plotly_white",
            margin: { t: 12, r: 8, b: 55, l: 65 },
            xaxis: {
                title: { text: `X: ${xAxisLabel}`, standoff: 14 },
                range: xAxisOptions[xAxis].range,
                tickformat: xAxisOptions[xAxis].tickformat,
                ticksuffix: xAxisOptions[xAxis].ticksuffix || "",
                automargin: true,
            },
            yaxis: {
                title: { text: `Y: ${yAxisLabel}`, standoff: 14 },
                range: yAxisOptions[yAxis].range,
                tickformat: yAxisOptions[yAxis].tickformat,
                ticksuffix: yAxisOptions[yAxis].ticksuffix || "",
                automargin: true,
            },
            legend: { title: { text: "Category" }, itemclick: "toggle",
                groupclick: "togglegroup",
                tracegroupgap: plotStyle.legend_tracegroupgap,
                itemdoubleclick: false },
            clickmode: "event",
        }, { responsive: true });
        if (loadId !== listPlotLoadId || plotPanel.hidden) return;
        plot.dataset.ready = "true";

        plot.removeAllListeners?.("plotly_click");
        plot.on("plotly_click", event => {
            const points = event.points || [];
            const labelPoint = points.find(point =>
                plot.data[point.curveNumber]?.meta?.modelListLabelTrace
            );
            const point = labelPoint || points.find(item => item.customdata?.[0]);
            const url = point?.customdata?.[0];
            if (url) window.open(new URL(url, location.origin), "_blank", "noopener");
        });
    } catch (error) {
        if (loadId !== listPlotLoadId) return;
        plot.textContent = error.message || `Could not load ${config.loadingLabel} plot.`;
    }
}

for (const selectorId of [
    "model-list-categorization-select",
    "model-list-x-axis-select",
    "model-list-y-axis-select",
]) {
    document.getElementById(selectorId).addEventListener("change", () => {
        if (listPlotSection) {
            showListPlot(
                listPlotSection,
                document.getElementById("model-list-categorization-select").value,
            );
        }
    });
}

// Use Unicode NFC followed by JavaScript's locale-independent UTF-16 order,
// with the original spelling as a deterministic tie-breaker.
function compareText(a, b) {
    const normalizedA = a.normalize("NFC");
    const normalizedB = b.normalize("NFC");
    if (normalizedA < normalizedB) return -1;
    if (normalizedA > normalizedB) return 1;
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
}

const sections = {
    profiles: "Profiles",
    components: "Components",
    valuechains: "Valuechains"
};

async function getItems(section) {
    const response = await fetch(`/api/${section}`);

    if (!response.ok) {
        throw new Error(`Failed to load ${section}`);
    }

    const files = await response.json();

    const items = files.map(entry => {
        const { file, reviewed = false, recommended = false } = typeof entry === "string"
            ? { file: entry, reviewed: true, recommended: false }
            : entry;
        let text = file.replace(".html", "");

        if (section === "profiles") {
            const [code, ...name] = text.split("_");
            text = `${name.join(" ")} (${code})`;
        } else {
            text = text.replaceAll("_", " ");
        }

        return { file, text, reviewed, recommended };
    });

    if (section !== "profiles") {
        items.sort((a, b) => compareText(a.text, b.text));
        return items;
    }

    // Group profiles and their segments by code.
    const groups = new Map();

    for (const item of items) {
        const base = item.file.replace(".html", "");
        const [codePart, ...name] = base.split("_");

        // Most Korean listings use a six digit code, but some securities
        // (for example newly listed/prelisting instruments) use alphanumeric IDs.
        const match = codePart.match(/^([A-Za-z0-9]+)(?:\(([A-Z])\))?$/);
        if (!match) {
            // Keep an unexpected filename visible instead of failing the whole list.
            groups.set(base, {
                profile: item,
                segments: [],
                key: base,
            });
            continue;
        }
        const code = match[1];
        const segment = match[2] ?? null;
        item.isSegment = segment !== null;

        if (!groups.has(code)) {
            groups.set(code, {
                profile: null,
                segments: [],
                key: code,
            });
        }

        const group = groups.get(code);

        if (segment === null) {
            group.profile = item;
        } else {
            item.text = ` - ${item.text}`;
            group.segments.push({
                item,
                segment,
            });
        }
    }

    // Sort groups by the profile/company name.
    const sortedGroups = [...groups.values()].sort((a, b) => {
        const aName = a.profile?.text ?? a.segments[0]?.item.text ?? "";
        const bName = b.profile?.text ?? b.segments[0]?.item.text ?? "";
        return compareText(aName, bName);
    });

    // Within each group: profile first, then A, B, C...
    return sortedGroups.flatMap(group => {
        group.segments.sort((a, b) => compareText(a.segment, b.segment));

        const groupItems = [
            ...(group.profile ? [group.profile] : []),
            ...group.segments.map(segment => segment.item),
        ];
        const profileName = group.profile?.text.replace(/\s+\([^)]*\)$/, "") ?? "";
        for (const item of groupItems) {
            item.profileName = profileName;
            item.profileGroupKey = group.key;
        }
        return groupItems;
    });
}

// async function getItems(section) {
//     const response = await fetch(`/api/${section}`);

//     if (!response.ok) {
//         throw new Error(`Failed to load ${section}`);
//     }

//     const files = await response.json();

//     const items = files.map(file => {
//         let text = file.replace(".html", "");

//         if (section === "profiles") {
//             const [code, ...name] = text.split("_");
//             text = `${name.join(" ")} (${code})`;
//         } else {
//             text = text.replaceAll("_", " ");
//         }

//         return { file, text };
//     });

//     items.sort((a, b) => compareText(a.text, b.text));

//     return items;
// }


async function showFiles(section) {
    hideFGChart();
    hideQPMarketPlot();
    hideSearchHelp();
    manualLoadId += 1;
    document.getElementById("content").replaceChildren();
    currentSection = section;
    if (["profiles", "components", "valuechains"].includes(section)
        && !document.getElementById("search").value.trim()) {
        showListPlot(section);
    } else {
        hideListPlot();
    }
    currentItems = await getItems(section);
    if (["profiles", "components", "valuechains"].includes(section)) await loadListScopes();
    renderListActions();

    renderSection();
}

async function showManual() {
    hideFGChart();
    hideQPMarketPlot();
    hideSearchHelp();
    const loadId = ++manualLoadId;
    currentSection = "";
    currentItems = [];
    renderListActions();
    hideListPlot();
    document.getElementById("file-list").replaceChildren();

    const content = document.getElementById("content");
    const article = document.createElement("article");
    article.className = "manual-content";
    article.textContent = "Loading manual…";
    content.replaceChildren(article);

    try {
        const response = await fetch("/api/manual");
        if (!response.ok) throw new Error("Could not load the manual.");
        const manual = await response.text();
        if (loadId !== manualLoadId) return;
        article.innerHTML = manual;
    } catch (error) {
        if (loadId !== manualLoadId) return;
        article.textContent = error.message || "Could not load the manual.";
    }
}

function classificationModelHref(classificationMap, section, item) {
    const name = `${item.code} ${item.name?.ko || ""}`.trim();
    const page = classificationMap.model_pages?.[section]?.[name];
    const filename = page || name.replace(/[<>:"/\\|?*]+/g, "").trim().replace(/\s+/g, "_");
    return `/build/${section}/${encodeURIComponent(filename)}.html`;
}

function appendClassificationMapLabel(container, item, classificationMap, section) {
    const link = document.createElement("a");
    link.className = "classification-map-label-link";
    link.href = classificationModelHref(classificationMap, section, item);
    link.target = "_blank";
    link.rel = "noopener";
    link.addEventListener("click", event => event.stopPropagation());
    if (item.code) {
        const code = document.createElement("span");
        code.className = "classification-map-code";
        code.textContent = item.code;
        link.appendChild(code);
    }
    const korean = document.createElement("span");
    korean.textContent = item.name?.ko || "Unnamed";
    link.appendChild(korean);
    if (item.name?.en) {
        const english = document.createElement("span");
        english.className = "classification-map-english";
        english.textContent = item.name.en;
        link.appendChild(english);
    }
    container.appendChild(link);
}

function appendClassificationMapDefinition(container, definition) {
    if (!definition) return;
    const paragraph = document.createElement("p");
    paragraph.className = "classification-map-definition";
    paragraph.textContent = definition;
    container.appendChild(paragraph);
}

function renderClassificationMap(article, classificationMap) {
    article.replaceChildren();
    const requestedLevel = new URLSearchParams(location.search).get("classificationLevel");
    const requestedCode = new URLSearchParams(location.search).get("classificationCode");
    let selectedElement = null;
    const title = document.createElement("h1");
    title.textContent = "Classification";
    article.appendChild(title);

    const actions = document.createElement("div");
    actions.className = "classification-map-actions";

    const tree = document.createElement("div");
    tree.className = "classification-map-tree";
    for (const sector of classificationMap.sectors ?? []) {
        const sectorTarget = requestedLevel === "sector" && sector.code === requestedCode;
        const sectorRow = document.createElement("div");
        sectorRow.className = "classification-map-sector-row";

        const sectorDetails = document.createElement("details");
        const sectorHeading = document.createElement("summary");
        appendClassificationMapLabel(sectorHeading, sector, classificationMap, "valuechains");
        sectorHeading.append(` · ${sector.groups.length} groups`);
        sectorDetails.appendChild(sectorHeading);
        if (sectorTarget) {
            sectorDetails.open = true;
            selectedElement = sectorHeading;
        }

        const sectorActions = document.createElement("div");
        sectorActions.className = "classification-map-sector-actions";
        for (const [label, expand] of [["+", true], ["−", false]]) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "classification-map-action";
            button.textContent = label;
            const sectorName = sector.name?.ko || sector.code;
            button.title = `${expand ? "Expand" : "Collapse"} ${sectorName}`;
            button.setAttribute("aria-label", button.title);
            button.addEventListener("click", () => {
                sectorDetails.open = expand;
                sectorDetails.querySelectorAll("details").forEach(details => {
                    details.open = expand;
                });
            });
            sectorActions.appendChild(button);
        }
        sectorRow.appendChild(sectorDetails);
        sectorRow.appendChild(sectorActions);

        for (const group of sector.groups) {
            const groupTarget = requestedLevel === "group" && group.code === requestedCode;
            const groupDetails = document.createElement("details");
            const groupHeading = document.createElement("summary");
            appendClassificationMapLabel(groupHeading, group, classificationMap, "valuechains");
            groupHeading.append(` · ${group.industries.length} industries`);
            groupDetails.appendChild(groupHeading);
            if (sectorTarget || groupTarget) sectorDetails.open = true;
            if (groupTarget) {
                groupDetails.open = true;
                selectedElement = groupHeading;
            }

            for (const industry of group.industries) {
                const industryTarget = requestedLevel === "industry" && industry.code === requestedCode;
                const industryDetails = document.createElement("details");
                const industryHeading = document.createElement("summary");
                appendClassificationMapLabel(industryHeading, industry, classificationMap, "valuechains");
                industryHeading.append(` · ${industry.subindustries.length} subindustries`);
                industryDetails.appendChild(industryHeading);
                appendClassificationMapDefinition(industryDetails, industry.definition);
                if (industryTarget) {
                    sectorDetails.open = true;
                    groupDetails.open = true;
                    industryDetails.open = true;
                    selectedElement = industryHeading;
                }

                for (const subindustry of industry.subindustries) {
                    const subindustryBlock = document.createElement("section");
                    subindustryBlock.className = "classification-map-subindustry";
                    const subindustryHeading = document.createElement("p");
                    subindustryHeading.className = "classification-map-subindustry-heading";
                    appendClassificationMapLabel(subindustryHeading, subindustry, classificationMap, "components");
                    subindustryHeading.append(` · ${(subindustry.companies ?? []).length} companies`);
                    subindustryBlock.appendChild(subindustryHeading);
                    appendClassificationMapDefinition(subindustryBlock, subindustry.definition);
                    const companies = Array.isArray(subindustry.companies) ? subindustry.companies : [];
                    const members = document.createElement("details");
                    members.className = "classification-map-members";
                    const membersHeading = document.createElement("summary");
                    membersHeading.textContent = `${companies.length} companies`;
                    members.appendChild(membersHeading);
                    const memberList = document.createElement("ul");
                    for (const code of companies) {
                        const item = document.createElement("li");
                        const link = document.createElement("a");
                        const page = classificationMap.company_pages?.[code];
                        link.href = page ? `/build/profiles/${encodeURIComponent(page)}.html` : "#";
                        if (page) {
                            link.target = "_blank";
                            link.rel = "noopener";
                        }
                        link.textContent = `${classificationMap.company_names?.[code] || code.replace(/\([A-Za-z]\)$/, "")}(${code})`;
                        if (!page) {
                            link.removeAttribute("href");
                            link.title = "Profile page not found";
                        }
                        item.appendChild(link);
                        memberList.appendChild(item);
                    }
                    members.appendChild(memberList);
                    if (requestedLevel === "subindustry" && subindustry.code === requestedCode) {
                        members.open = true;
                    }
                    subindustryBlock.appendChild(members);
                    if (requestedLevel === "subindustry" && subindustry.code === requestedCode) {
                        sectorDetails.open = true;
                        groupDetails.open = true;
                        industryDetails.open = true;
                        selectedElement = subindustryBlock;
                    }
                    industryDetails.appendChild(subindustryBlock);
                }
                groupDetails.appendChild(industryDetails);
            }
            sectorDetails.appendChild(groupDetails);
        }
        tree.appendChild(sectorRow);
    }
    for (const [label, expand] of [["+", true], ["−", false]]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "classification-map-action";
        button.textContent = label;
        button.title = expand ? "Expand all" : "Collapse all";
        button.setAttribute("aria-label", button.title);
        button.addEventListener("click", () => {
            tree.querySelectorAll("details").forEach(details => {
                details.open = expand;
            });
        });
        actions.appendChild(button);
    }
    article.appendChild(actions);
    article.appendChild(tree);
    if (selectedElement) {
        requestAnimationFrame(() => selectedElement.scrollIntoView({ block: "center" }));
    }
}

async function showClassificationMap() {
    hideFGChart();
    hideQPMarketPlot();
    hideSearchHelp();
    const loadId = ++manualLoadId;
    currentSection = "";
    currentItems = [];
    renderListActions();
    hideListPlot();
    document.getElementById("file-list").replaceChildren();

    const content = document.getElementById("content");
    const article = document.createElement("article");
    article.className = "manual-content";
    article.textContent = "Loading classification map…";
    content.replaceChildren(article);

    try {
        const response = await fetch("/api/classification-map");
        if (!response.ok) throw new Error("Could not load the classification map.");
        const classificationMap = await response.json();
        if (loadId !== manualLoadId) return;
        renderClassificationMap(article, classificationMap);
    } catch (error) {
        if (loadId !== manualLoadId) return;
        article.textContent = error.message || "Could not load the classification map.";
    }
}


function renderSection() {
    const search = document.getElementById("search").value.trim().toLowerCase();
    const list = document.getElementById("file-list");

    list.replaceChildren();

    if (currentSection === "profiles") {
        renderProfileGroups(search, list);
        return;
    }

    if (currentSection === "components" || currentSection === "valuechains") {
        renderScopedItems(search, list);
        return;
    }

    for (const item of currentItems) {
        if (!item.text.toLowerCase().normalize("NFC").includes(search)) {
            continue;
        }

        list.appendChild(createModelLink(currentSection, item));
    }
}

function renderScopeGroup(label, count, section, list, renderItems, openForSearch = false) {
    const details = document.createElement("details");
    details.className = "profile-scope-group";
    const expanded = getExpandedScopes(section);
    details.open = expanded.has(label) || openForSearch;
    let ignoreInitialToggle = openForSearch && !expanded.has(label);
    details.addEventListener("toggle", () => {
        if (ignoreInitialToggle) {
            ignoreInitialToggle = false;
            return;
        }
        if (details.open) expanded.add(label);
        else expanded.delete(label);
    });

    const heading = document.createElement("summary");
    heading.textContent = `${label} (${count})`;
    details.appendChild(heading);
    const items = document.createElement("div");
    items.className = "profile-scope-items";
    renderItems(items);
    details.appendChild(items);
    list.appendChild(details);
}

function renderProfileGroups(search, list) {
    const groups = new Map();
    for (const item of currentItems) {
        if (!groups.has(item.profileGroupKey)) {
            groups.set(item.profileGroupKey, {
                profileName: item.profileName,
                items: [],
            });
        }
        groups.get(item.profileGroupKey).items.push(item);
    }

    const groupedByScope = new Map();
    for (const group of groups.values()) {
        let matchingItems = group.items.filter(item =>
            item.text.toLowerCase().normalize("NFC").includes(search.normalize("NFC"))
        );
        if (matchingItems.length === 0) continue;

        // Keep the parent profile visible when the query matches one of its segments.
        const parent = group.items.find(item => !item.isSegment);
        if (parent && matchingItems.some(item => item.isSegment) && !matchingItems.includes(parent)) {
            matchingItems = [parent, ...matchingItems];
        }

        const scope = getListScope(group.profileName, "profiles");
        if (!groupedByScope.has(scope)) groupedByScope.set(scope, []);
        groupedByScope.get(scope).push(matchingItems);
    }

    const scopeLabels = [...(listScopes?.profiles ?? []), "Others"];
    for (const label of scopeLabels) {
        const profileGroups = groupedByScope.get(label);
        if (!profileGroups?.length) continue;

        const profileCount = profileGroups.reduce(
            (count, profileItems) => count + Number(profileItems.some(item => !item.isSegment)),
            0,
        );
        renderScopeGroup(label, profileCount, "profiles", list, items => {
            for (const profileItems of profileGroups) {
                for (const item of profileItems) {
                    items.appendChild(createModelLink("profiles", item));
                }
            }
        }, Boolean(search));
    }
}

function renderScopedItems(search, list) {
    const grouped = new Map();
    for (const item of currentItems) {
        if (!item.text.toLowerCase().normalize("NFC").includes(search.normalize("NFC"))) continue;
        const scope = getListScope(item.text, currentSection);
        if (!grouped.has(scope)) grouped.set(scope, []);
        grouped.get(scope).push(item);
    }

    for (const label of [...(listScopes?.[currentSection] ?? []), "Others"]) {
        const items = grouped.get(label);
        if (!items?.length) continue;
        renderScopeGroup(label, items.length, currentSection, list, container => {
            for (const item of items) container.appendChild(createModelLink(currentSection, item));
        }, Boolean(search));
    }
}

function createModelLink(section, item) {
    const link = document.createElement("a");
    link.href = `/build/${section}/${item.file}`;
    link.textContent = item.text;
    if (section === "profiles") {
        const code = item.file.replace(/\.html$/, "").split("_")[0];
        link.dataset.profileCode = code;
        link.dataset.profileSegment = String(item.isSegment ?? false);
        link.dataset.profileName = item.profileName ?? item.text.replace(/\s+\([^)]*\)$/, "");
    }
    if (!item.reviewed) {
        link.classList.add("unreviewed-model");
        if (item.isSegment) link.classList.add("unreviewed-segment");
        else if (item.recommended) link.classList.add("recommended-profile");
    }
    return link;
}

// Show a non-interactive page preview beside hovered search results.
const preview = document.createElement("div");
preview.className = "result-preview";
preview.setAttribute("aria-hidden", "true");
preview.innerHTML = '<iframe title="Page preview" tabindex="-1" sandbox></iframe>';
document.body.appendChild(preview);
const previewFrame = preview.querySelector("iframe");
let previewLink = null;

function hidePreview() {
    previewLink = null;
    preview.classList.remove("visible");
}

document.addEventListener("pointerover", event => {
    if (document.activeElement === document.getElementById("search")) return;
    const link = event.target.closest("#file-list a");
    if (!link || link === previewLink || event.pointerType === "touch") return;
    previewLink = link;
    previewFrame.src = link.href;
    preview.classList.add("visible");
});

document.addEventListener("pointerout", event => {
    const link = event.target.closest("#file-list a");
    if (link && !link.contains(event.relatedTarget)) {
        hidePreview();
    }
});

// The preview can cover the search box while the pointer stays over a result.
document.getElementById("search").addEventListener("focus", hidePreview);


let searchRequest = 0;
async function showMainSearch(queryOverride = null) {
    hideQPMarketPlot();
    hideListPlot();
    const request = ++searchRequest;
    const search = (queryOverride ?? document.getElementById("search").value)
        .trim().toLowerCase().normalize("NFC");
    const list = document.getElementById("file-list");

    list.replaceChildren();

    if (!search) {
        return 0;
    }

    const isTagQuery = search.startsWith("#");
    if (search === "#tags") {
        const response = await fetch("/api/tag-index");
        if (!response.ok) throw new Error("Failed to load tags");
        const tagIndex = await response.json();
        if (request !== searchRequest) return -1;

        const allTags = new Map();
        for (const entry of tagIndex) {
            for (const tag of (entry.tags ?? "").match(/#[\p{L}\p{N}_]+/gu) ?? []) {
                const normalized = tag.slice(1).toLowerCase().normalize("NFC");
                if (normalized) allTags.set(normalized, tag);
            }
        }
        const message = document.createElement("div");
        message.className = "search-message";
        message.textContent = `All tags (${allTags.size}):`;
        list.appendChild(message);
        const tagList = document.createElement("div");
        tagList.className = "tag-list";
        for (const tag of [...allTags.values()].sort((a, b) => a.localeCompare(b, "ko"))) {
            const link = document.createElement("a");
            link.href = `/?q=${encodeURIComponent(tag)}`;
            link.textContent = tag;
            link.addEventListener("click", event => {
                event.preventDefault();
                const searchBox = document.getElementById("search");
                searchBox.value = tag;
                showMainSearch(tag);
            });
            tagList.appendChild(link);
        }
        list.appendChild(tagList);
        lastTagSearchQuery = search;
        return allTags.size;
    }
    const tagQuery = search.slice(1).match(/^[\p{L}\p{N}_]+/u)?.[0] ?? "";
    if (isTagQuery) {
        if (!tagQuery) return 0;
        const response = await fetch("/api/tag-index");
        if (!response.ok) {
            throw new Error("Failed to load tags");
        }
        const tagIndex = await response.json();
        const sectionMatches = [];

        for (const [section, title] of Object.entries(sections)) {
            const items = await getItems(section);
            if (request !== searchRequest) return -1;

            const tagsByFile = new Map(
                tagIndex
                    .filter(entry => entry.section === section)
                    .map(entry => [entry.file, entry.tags])
            );
            const matches = items.filter(item => {
                const tags = (tagsByFile.get(item.file) ?? "")
                    .match(/#[\p{L}\p{N}_]+/gu) ?? [];
                const normalizedTags = tags.map(tag =>
                    tag.slice(1).toLowerCase().normalize("NFC")
                );
                return normalizedTags.includes(tagQuery.toLowerCase().normalize("NFC"));
            });

            if (matches.length > 0) sectionMatches.push({ section, title, matches });
        }

        if (request === searchRequest) {
            lastTagSearchQuery = search;
            const message = document.createElement("div");
            message.className = "search-message";
            const hint = document.createElement("span");
            hint.className = "tag-search-hint";
            hint.textContent = "to list all tags, enter #tags";
            list.appendChild(hint);
            message.textContent = sectionMatches.length > 0
                ? `tag search result of #${tagQuery}:`
                : `tag search result of #${tagQuery}: none found`;
            list.appendChild(message);

            for (const { section, title, matches } of sectionMatches) {
                const heading = document.createElement("div");
                heading.className = "search-section";
                heading.textContent = `${section === "profiles" ? "Profile" : section === "valuechains" ? "Valuechain" : title}:`;
                list.appendChild(heading);

                for (const item of matches) {
                    list.appendChild(createModelLink(section, item));
                }
            }
            return sectionMatches.reduce((total, section) => total + section.matches.length, 0);
        }
        return -1;
    }

    let matchCount = 0;
    for (const [section, title] of Object.entries(sections)) {
        const items = await getItems(section);
        // A newer search has started
        if (request !== searchRequest) {
            return -1;
        }
        const matches = items.filter(item =>
            item.text.toLowerCase().normalize("NFC").includes(search)
        );

        if (matches.length === 0) {
            continue;
        }
        matchCount += matches.length;

        const heading = document.createElement("div");
        heading.className = "search-section";
        heading.textContent = `${title}:`;

        list.appendChild(heading);

        for (const item of matches) {
            list.appendChild(createModelLink(section, item));
        }
    }
    return matchCount;
}

async function getPublicCompanyProfile(query) {
    const list = document.getElementById("file-list");
    let token;
    try {
        token = await window.requestEditToken("Enter password to create a profile:");
    } catch (error) {
        list.replaceChildren();
        const message = document.createElement("div");
        message.className = "search-message";
        message.textContent = error.message || "Password check failed.";
        list.appendChild(message);
        return;
    }
    if (!token) return;

    const hideProgress = window.showPythonProgress("Checking public company and creating profile…");
    try {
        const response = await fetch("/api/get-item", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query, token, progressId: hideProgress.progressId }),
        });
        const result = await response.json();
        if (!response.ok || !result.ok) {
            throw new Error(result.error || "No matching item or public company found.");
        }
        window.location.href = `/build/profiles/${encodeURIComponent(result.file)}`;
    } catch (error) {
        list.replaceChildren();
        const message = document.createElement("div");
        message.className = "search-message";
        message.textContent = error.message || "Could not get item.";
        list.appendChild(message);
    } finally {
        hideProgress();
    }
}

// Navigation is supplied by the shared navbar.js. Delegate clicks so the
// handler also works when the shared menu is added after this script loads.
document.addEventListener("click", event => {
    const link = event.target.closest(".nav-link");
    if (!link) return;
    if (link.target === "_blank") return;

    const section = link.dataset.section;
    if (section === "QP") return;

    if (section === "manual") {
        event.preventDefault();
        document.querySelectorAll(".navbar .nav-dropdown[open]").forEach(menu => menu.removeAttribute("open"));
        history.pushState(null, "", "/#manual");
        document.getElementById("search").value = "";
        showManual();
        return;
    }

    if (section === "classification-map") {
        event.preventDefault();
        document.querySelectorAll(".navbar .nav-dropdown[open]").forEach(menu => menu.removeAttribute("open"));
        history.pushState(null, "", "/#classification-map");
        document.getElementById("search").value = "";
        showClassificationMap();
        return;
    }

    if (["fg-chart", "rates", "flows"].includes(section)) {
        event.preventDefault();
        document.querySelectorAll(".navbar .nav-dropdown[open]").forEach(menu => menu.removeAttribute("open"));
        history.pushState(null, "", "/#" + section);
        document.getElementById("search").value = "";
        if (section === "fg-chart") showFGChart();
        else if (section === "rates") showRatesPage();
        else showFlowsPage();
        return;
    }

    if (!sections[section]) return;

    event.preventDefault();
    history.pushState(null, "", "/#" + section);
    document.getElementById("search").value = "";
    showFiles(section);
});


// Search box
document.getElementById("search").addEventListener("input", () => {
    hideSearchHelp();
    const query = document.getElementById("search").value.trim();
    const listSection = location.hash.slice(1);
    if (["profiles", "components", "valuechains"].includes(listSection) && !query) {
        showListPlot(listSection);
    } else {
        hideListPlot();
    }
    if (query.startsWith("#")) {
        lastTagSearchQuery = "";
        document.getElementById("file-list").replaceChildren();
        return;
    }

    if (location.hash) {
        renderSection();
    } else {
        showMainSearch();
    }
});


// Enter searches the query, then tries the public-company lookup if no item matched.
document.getElementById("search").addEventListener("keydown", event => {
    // Korean IMEs use Enter to commit the current syllable. Do not treat that
    // composition keystroke as a search submission.
    if (event.isComposing || event.keyCode === 229) {
        return;
    }
    if (event.key !== "Enter") {
        return;
    }
    event.preventDefault();

    const query = document.getElementById("search").value.trim();
    if (!query) {
        const links = document.querySelectorAll("#file-list a");
        if (links.length === 1) links[0].click();
        return;
    }

    if (query.startsWith("#") && lastTagSearchQuery !== query) {
        document.getElementById("search").value = "";
        showMainSearch(query);
        return;
    }

    if (query.startsWith("#")) return;

    showMainSearch(query).then(matches => {
        const links = [...document.querySelectorAll("#file-list a")];
        const normalizedQuery = query.toLowerCase().normalize("NFC");
        const exactLabelMatches = links.filter(link =>
            link.textContent.trim().toLowerCase().normalize("NFC") === normalizedQuery
        );
        const exactBaseCodeMatches = links.filter(link =>
            link.dataset.profileCode?.toLowerCase() === normalizedQuery
            && link.dataset.profileSegment !== "true"
        );
        const exactBaseNameMatches = links.filter(link =>
            link.dataset.profileName?.toLowerCase().normalize("NFC") === normalizedQuery
            && link.dataset.profileSegment !== "true"
        );
        const exactSegmentCodeMatches = links.filter(link =>
            link.dataset.profileCode?.toLowerCase() === normalizedQuery
            && link.dataset.profileSegment === "true"
        );
        const exactMatches = exactBaseCodeMatches.length
            ? exactBaseCodeMatches
            : exactBaseNameMatches.length
                ? exactBaseNameMatches
                : exactLabelMatches.length
                    ? exactLabelMatches
                    : exactSegmentCodeMatches;

        if (exactMatches.length === 1) {
            exactMatches[0].click();
        } else if (matches === 1) {
            links[0]?.click();
        } else if (matches === 0) {
            getPublicCompanyProfile(query);
        }
    });
});

// "/" → focus search
document.addEventListener("keydown", event => {
    if (
        event.key === "/" &&
        document.activeElement !== document.getElementById("search") &&
        !event.target.matches("input, textarea, [contenteditable='true']")
    ) {
        event.preventDefault();

        const search = document.getElementById("search");
        history.pushState(null, "", "/");
        search.value = "";
        currentSection = "";
        currentItems = [];
        renderListActions();
        searchRequest += 1;
        lastTagSearchQuery = "";
        hideListPlot();
        hideQPMarketPlot();
        hideFGChart();
        document.getElementById("file-list").replaceChildren();
        document.getElementById("content").replaceChildren();
        showSearchHelp();
        search.focus();
    }
});

document.addEventListener("DOMContentLoaded", () => {
    if (new URLSearchParams(location.search).get("focus") === "search") {
        showSearchHelp();
        document.getElementById("search").focus();
    }
});

// Initial page
const section = location.hash.slice(1);

if (section === "manual") {
    showManual();
} else if (section === "classification-map") {
    showClassificationMap();
} else if (section === "fg-chart") {
    showFGChart();
} else if (section === "rates") {
    showRatesPage();
} else if (section === "flows") {
    showFlowsPage();
} else if (section && sections[section]) {
    showFiles(section);
}
const initialQuery = new URLSearchParams(location.search).get("q");
if (initialQuery) {
    const search = document.getElementById("search");
    search.value = initialQuery;
    showMainSearch();
    search.focus();
} else if (!section && new URLSearchParams(location.search).get("focus") !== "search") {
    showQPMarketPlot(true);
}
