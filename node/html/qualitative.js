function requestInfoEditPassword() {
    const dialog = document.createElement("dialog");
    dialog.className = "password-dialog";
    dialog.innerHTML = `
        <form>
            <label for="settings-info-password">Enter password to edit:</label>
            <input id="settings-info-password" type="password" autocomplete="current-password" required>
            <div class="password-dialog-actions">
                <button type="button" data-cancel>Cancel</button>
                <button type="submit">Continue</button>
            </div>
        </form>
    `;
    document.body.appendChild(dialog);

    return new Promise(resolve => {
        const input = dialog.querySelector("input");
        const finish = value => {
            dialog.close();
            dialog.remove();
            resolve(value);
        };
        dialog.querySelector("form").addEventListener("submit", event => {
            event.preventDefault();
            finish(input.value);
        });
        dialog.querySelector("[data-cancel]").addEventListener("click", () => finish(null));
        dialog.addEventListener("cancel", event => {
            event.preventDefault();
            finish(null);
        });
        dialog.showModal();
        input.focus();
    });
}

function enterEditMode(card, passwordOverride = null, onAuthorized = null) {
    const passwordInput = card.querySelector(".edit-password");
    const password = passwordOverride ?? passwordInput.value;

    if (!password) {
        alert("Enter password.");
        return;
    }

    const sectionName = card.dataset.section;

    fetch("/api/check-password", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            password: password
        })
    })
    .then(response => {
        if (!response.ok) {
            throw new Error("Incorrect password.");
        }

        return response.json();
    })
    .then(data => {
        card.dataset.editToken = data.token;
        onAuthorized?.();
        createEditor(card, sectionName);
    })
    .catch(error => {
        alert(error.message);
    });
}


function createEditor(card, sectionName) {

    const content = card.querySelector(".qualitative-content");

    /*
     * Save the current HTML so Cancel can restore it.
     */
    card.dataset.originalContent = content.innerHTML;

    /*
     * The server already rendered the current values.
     * Extract them from the existing table.
     */
    const values = {};

    content.querySelectorAll(
        ".qualitative-table > tbody > tr"
    ).forEach(row => {

        const label = row.querySelector("th");

        if (!label) {
            return;
        }

        const key = label.textContent.trim();

        /*
         * reviewed is read from the badge.
         */
        if (key === "reviewed") {
            const status = row.querySelector(".reviewed-status");
            values[key] =
                status.classList.contains("reviewed");
            return;
        }

        const segmentControlInputs = row.querySelectorAll(".segment-control-checkbox");
        if (segmentControlInputs.length) {
            values[key] = [...segmentControlInputs]
                .map(input => input.checked);
            return;
        }

        const booleanInput = row.querySelector(".qualitative-checkbox");
        if (booleanInput) {
            values[key] = booleanInput.checked;
            return;
        }

        /*
         * Lists are represented by nested tables.
         */
        const nestedTable =
            row.querySelector("td > .qualitative-table");

        if (nestedTable) {
            values[key] = [];

            nestedTable.querySelectorAll("tbody > tr")
                .forEach(itemRow => {
                    values[key].push(
                        itemRow.textContent.trim()
                    );
                });

            return;
        }

        /*
         * Scalar
         */
        const td = row.querySelector("td");

        values[key] = td
            ? td.textContent.trim()
            : "";
    });

    renderEditor(card, values);
}


function renderEditor(card, values) {

    const content = card.querySelector(".qualitative-content");

    const editor = document.createElement("div");
    editor.className = "info-edit";

    for (const [key, value] of Object.entries(values)) {
        if (key === "updated") {
            continue;
        }

        const row = document.createElement("div");
        row.className = "edit-row";

        const label = document.createElement("div");
        label.className = "edit-label";
        label.dataset.fieldKey = key;
        label.textContent = key === "tags"
            ? "#tags (t)"
            : key === "notes"
                ? "notes (n)"
                : key;

        const valueDiv = document.createElement("div");
        valueDiv.className = "edit-value";

        if (key === "reviewed") {
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.className = "edit-reviewed";
            checkbox.checked = value;

            const text = document.createElement("span");
            text.textContent = value
                ? " Reviewed (v)"
                : " Not reviewed (v)";

            checkbox.addEventListener("change", () => {
                text.textContent = checkbox.checked
                    ? " Reviewed (v)"
                    : " Not reviewed (v)";
            });

            valueDiv.appendChild(checkbox);
            valueDiv.appendChild(text);
        } else if (typeof value === "boolean") {
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.className = "edit-boolean";
            checkbox.checked = value;
            valueDiv.appendChild(checkbox);

            if (key === "create_segments") {
                const shortcut = document.createElement("span");
                shortcut.textContent = " (s)";
                valueDiv.appendChild(shortcut);
            }
        } else if (key === "create_segments" && Array.isArray(value)) {
            const controls = document.createElement("div");
            controls.className = "edit-segment-controls";
            value.forEach((checked, index) => {
                const option = document.createElement("label");
                option.textContent = `${String.fromCharCode(65 + index)} `;
                const checkbox = document.createElement("input");
                checkbox.type = "checkbox";
                checkbox.className = "edit-segment-control";
                checkbox.dataset.segmentIndex = String(index);
                checkbox.checked = Boolean(checked);
                option.appendChild(checkbox);
                controls.appendChild(option);
            });
            valueDiv.appendChild(controls);
        } else if (Array.isArray(value)) {

            const list = document.createElement("div");
            list.className = "edit-list";

            value.forEach(item => {
                addListItem(list, item);
            });

            const addButton =
                document.createElement("button");

            addButton.type = "button";
            addButton.className = "add-item-button";
            addButton.textContent = "+ Add";

            addButton.addEventListener("click", () => {
                addListItem(list, "");
            });

            valueDiv.appendChild(list);
            valueDiv.appendChild(addButton);
        } else {
            if (key === "notes") {
                const input = document.createElement("textarea");
                input.className = "edit-scalar edit-notes";
                input.rows = 6;
                input.value = value ?? "";
                valueDiv.appendChild(input);
            } else {
                const input = document.createElement("input");
                input.type = "text";
                input.className = "edit-scalar";
                input.value = value ?? "";
                valueDiv.appendChild(input);
            }
        }

        row.appendChild(label);
        row.appendChild(valueDiv);

        editor.appendChild(row);
    }

    const cancelButton =
        document.createElement("button");

    cancelButton.type = "button";
    cancelButton.className = "cancel-button";
    cancelButton.textContent = "Cancel (^c)";

    cancelButton.addEventListener("click", () => {
        exitEditMode(card, false);
    });

    const saveButton =
        document.createElement("button");

    saveButton.type = "button";
    saveButton.className = "save-button";
    saveButton.textContent = "Save (^e)";

    saveButton.addEventListener("click", () => {
        saveEdit(card);
    });

    content.replaceChildren(editor);

    /*
     * Replace password/edit controls.
     */
    const actions = card.querySelector(".qualitative-actions");
    card.dataset.originalActions = actions.innerHTML;

    actions.replaceChildren(
        cancelButton.cloneNode(true),
        saveButton.cloneNode(true)
    );

    /*
     * Reattach listeners to the cloned buttons.
     */
    const buttons = actions.querySelectorAll("button");

    buttons[0].addEventListener("click", () => {
        exitEditMode(card, false);
    });

    buttons[1].addEventListener("click", () => {
        saveEdit(card);
    });
}


function addListItem(list, value) {

    const item = document.createElement("div");
    item.className = "edit-list-item";

    const input = document.createElement("input");

    input.type = "text";
    input.value = value;

    item.appendChild(input);
    list.appendChild(item);
}


function collectEditValues(card) {

    const values = {};

    const editor =
        card.querySelector(".info-edit");

    editor.querySelectorAll(".edit-row")
        .forEach(row => {

            const key =
                row.querySelector(".edit-label")
                    .dataset.fieldKey ||
                row.querySelector(".edit-label").textContent.trim();

            /*
             * reviewed
             */
            if (key === "reviewed") {

                values[key] =
                    row.querySelector(
                        ".edit-reviewed"
                    ).checked;

                return;
            }

            if (key === "create_segments") {
                values[key] = [...row.querySelectorAll(".edit-segment-control")]
                    .map(input => input.checked);
                return;
            }

            const booleanInput = row.querySelector(".edit-boolean");
            if (booleanInput) {
                values[key] = booleanInput.checked;
                return;
            }

            /*
             * List
             */
            const list =
                row.querySelector(".edit-list");

            if (list) {

                values[key] =
                    [...list.querySelectorAll("input")]
                        .map(input => input.value.trim())
                        .filter(value => value !== "");

                return;
            }

            /*
             * Scalar
             */
            const input =
                row.querySelector(".edit-scalar");

            const scalarValue = input ? input.value.trim() : "";
            values[key] = scalarValue === "None" ? null : scalarValue;

            if (key === "tags") {
                const normalizedTags = values[key]
                    .split(/[\s,]+/)
                    .map(tag => tag.replace(/[^\p{L}\p{N}_]/gu, "").toLowerCase())
                    .filter(tag => Array.from(tag).length > 1);

                values[key] = [...new Set(normalizedTags)]
                    .map(tag => `#${tag}`)
                    .join(" ");
            }
        });

    return values;
}

async function saveEdit(card) {
    const objectType = card.dataset.objectType;
    const objectId = card.dataset.objectId;
    const sectionName = card.dataset.section;
    const token = card.dataset.editToken;
    const values = collectEditValues(card);

    if (Array.isArray(values.opmargin)) {
        values.opmargin = values.opmargin.map(value => {
            if (value === null || /^none$/i.test(String(value).trim())) return null;
            const number = Number(value);
            return Number.isFinite(number) ? number : value;
        });
    }

    if (Array.isArray(values.segments) && Array.isArray(values.revenue_share)) {
        if (values.segments.length !== values.revenue_share.length) {
            alert("The number of revenue shares must match the number of segments.");
            return;
        }

        const shares = values.revenue_share.map(value => Number(value));
        if (shares.some(value => !Number.isFinite(value) || value < 0)) {
            alert("Revenue shares must be valid non-negative numbers.");
            return;
        }

        const total = shares.reduce((sum, value) => sum + value, 0);
        if (shares.length > 0 && total <= 0) {
            alert("The total revenue share must be greater than zero.");
            return;
        }

        values.revenue_share = total > 0
            ? shares.map(value => Math.round((value / total) * 100) / 100)
            : [];
    }

    const hideProgress = window.showPythonProgress("Saving information…");

    try {
        const response = await fetch("/api/update-info", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                token: token,
                objectType: objectType,
                objectId: objectId,
                section: sectionName,
                values: values,
                progressId: hideProgress.progressId,
            })
        });

        if (!response.ok) {
            throw new Error(await response.text());
        }

        const result = await response.json();

        console.log(result);

        window.location.reload();

    } catch (error) {
        console.error(error);
        alert(error.message);
    } finally {
        hideProgress();
    }
}

function exitEditMode(card, reload) {

    if (reload) {
        location.reload();
        return;
    }

    const content =
        card.querySelector(".qualitative-content");

    content.innerHTML =
        card.dataset.originalContent;

    /*
     * Restore password/edit controls.
     */
    const actions =
        card.querySelector(".qualitative-actions");

    actions.innerHTML = card.dataset.originalActions;

    actions.querySelector(".edit-button")
        .addEventListener("click", () => {
            enterEditMode(card);
        });
}

async function deleteLlmResearch(button, dialog, mirrorDialog = dialog) {
    const buttonWindow = button.ownerDocument.defaultView || window;
    if (!dialog || !buttonWindow.confirm("Delete this saved LLM Research Markdown file?")) {
        return;
    }
    let token;
    try {
        token = await window.requestEditToken(
            "Enter password to delete LLM research:",
            button.ownerDocument
        );
    } catch (error) {
        buttonWindow.alert(error.message || "Password check failed.");
        return;
    }
    if (!token) return;

    const sourceWindow = dialog.ownerDocument.defaultView;
    const htmlPath = decodeURIComponent(sourceWindow.location.pathname.replace(/^\//, ""));
    const hideProgress = window.showPythonProgress("Deleting LLM research…");
    button.disabled = true;
    try {
        const response = await fetch("/api/delete-markdown", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                objectType: dialog.dataset.objectType,
                objectId: dialog.dataset.objectId,
                token,
                htmlPath,
                kind: "llm_research",
                progressId: hideProgress.progressId,
            }),
        });
        const result = await response.json();
        if (!response.ok || !result.ok) {
            throw new Error(result.error || "Could not delete LLM research.");
        }

        for (const target of new Set([dialog, mirrorDialog])) {
            if (!target) continue;
            const status = target.querySelector(".llm-research-status");
            if (status) status.textContent = "(update to create)";
            const markdown = target.querySelector(".llm-research-markdown");
            if (markdown) {
                markdown.innerHTML = '<p class="llm-research-missing">LLM research md file is missing...</p>';
            }
            target.removeAttribute("data-research-hash");
            target.querySelector(".llm-research-delete-button")?.remove();
        }
    } catch (error) {
        for (const target of new Set([dialog, mirrorDialog])) {
            const status = target?.querySelector(".llm-research-status");
            if (status) status.textContent = error.message || "Could not delete LLM research.";
        }
    } finally {
        button.disabled = false;
        hideProgress();
    }
}

function popupWindowFeatures() {
    const popupWidth = Math.round(window.screen.availWidth * 0.85);
    const popupHeight = Math.round(window.screen.availHeight * 0.8);
    const popupLeft = window.screen.availLeft + Math.round((window.screen.availWidth - popupWidth) / 2);
    const popupTop = window.screen.availTop + Math.round(window.screen.availHeight * 0.08);
    return `popup=yes,width=${popupWidth},height=${popupHeight},left=${popupLeft},top=${popupTop},resizable=yes,scrollbars=yes`;
}

function analysisUnitLabel(unit) {
    const known = new Map([[1e6, "백만원"], [1e8, "억원"], [1e9, "십억원"], [1e12, "조원"]]);
    return known.get(Number(unit)) || `KRW / ${Number(unit).toLocaleString()}`;
}

function renderAnalysisTable(container, title, rows, unitLabel, dateFormat, notes = []) {
    const section = container.ownerDocument.createElement("section");
    section.className = "analysis-section";
    const heading = container.ownerDocument.createElement("h2");
    heading.textContent = unitLabel ? `${title} (${unitLabel})` : title;
    section.appendChild(heading);

    const dates = [...new Set(rows.flatMap(row => row.points.map(point => point.date)))].sort();
    if (!dates.length) {
        const empty = container.ownerDocument.createElement("p");
        empty.textContent = "No data available.";
        section.appendChild(empty);
        container.appendChild(section);
        return;
    }

    const table = container.ownerDocument.createElement("table");
    table.className = "analysis-data-table";
    const head = table.createTHead().insertRow();
    const itemHeading = container.ownerDocument.createElement("th");
    itemHeading.scope = "col";
    itemHeading.textContent = "Item";
    head.appendChild(itemHeading);
    for (const value of dates) {
        const cell = container.ownerDocument.createElement("th");
        cell.scope = "col";
        cell.textContent = dateFormat(value);
        head.appendChild(cell);
    }
    const body = table.createTBody();
    for (const row of rows) {
        const tr = body.insertRow();
        const name = tr.insertCell();
        name.textContent = row.unit ? `${row.label || row.name} (${row.unit})` : (row.label || row.name);
        name.scope = "row";
        const values = new Map(row.points.map(point => [point.date, point.value]));
        for (const value of dates) {
            const cell = tr.insertCell();
            const item = values.get(value);
            const decimals = Math.min(20, Math.max(0, -Number(row.precision || 0)));
            cell.textContent = item == null ? "" : typeof item === "number"
                ? new Intl.NumberFormat(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(item)
                : String(item);
        }
    }
    section.appendChild(table);
    for (const note of notes) {
        const paragraph = container.ownerDocument.createElement("p");
        paragraph.className = "analysis-note";
        paragraph.textContent = note;
        section.appendChild(paragraph);
    }
    container.appendChild(section);
}

function openAnalysisWindow(button) {
    const code = button.dataset.code;
    if (!code) return;
    const popup = window.open("", `financial-analysis-${code}`, popupWindowFeatures());
    if (!popup) return;
    popup.document.open();
    popup.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Analysis — ${code}</title>
        <link rel="stylesheet" href="/node/html/analysis.css">
        </head><body><header class="analysis-toolbar"><span id="analysis-status" role="status">Loading…</span><button id="analysis-update" type="button">Update</button></header>
        <p id="analysis-error" role="status"></p><main id="analysis-tables"></main></body></html>`);
    popup.document.close();
    const updateButton = popup.document.getElementById("analysis-update");
    const refresh = async force => {
        updateButton.disabled = true;
        popup.document.getElementById("analysis-status").textContent = force ? "Updating…" : "Loading…";
        popup.document.getElementById("analysis-error").textContent = "";
        try {
            const response = await fetch(`/api/profile-analysis/${encodeURIComponent(code)}`, {
                method: force ? "POST" : "GET",
                headers: force ? { "Content-Type": "application/json" } : undefined,
                body: force ? "{}" : undefined,
            });
            const result = await response.json();
            if (!response.ok || !result.ok) throw new Error(result.error || "Could not load Analysis data.");
            const data = result.data || {};
            popup.document.getElementById("analysis-status").textContent = data.updated
                ? `Updated ${data.updated}` : "Not updated";
            const tables = popup.document.getElementById("analysis-tables");
            tables.replaceChildren();
            const analysisRows = series => Object.entries(series || {})
                .filter(([key]) => data.series_meta?.[key]?.display !== false)
                .map(([key, points]) => {
                const metadata = data.series_meta?.[key] || {};
                const unit = typeof metadata.unit === "number"
                    ? analysisUnitLabel(metadata.unit)
                    : metadata.unit;
                return { label: metadata.label || key, unit, precision: metadata.precision, points };
            });
            const financialNotes = Object.keys(data.financial_statements || {})
                .map(key => data.series_meta?.[key]?.note).filter(Boolean);
            renderAnalysisTable(tables, "Selected financials", analysisRows(data.financial_statements), null, value => value, financialNotes);
            renderAnalysisTable(tables, "Consensus", analysisRows(data.consensus), null, value => value);
            popup.document.getElementById("analysis-error").textContent = data.refresh_error
                ? `Showing saved data; refresh failed: ${data.refresh_error}` : "";
        } catch (error) {
            popup.document.getElementById("analysis-error").textContent = error.message || "Could not load Analysis data.";
        } finally {
            updateButton.disabled = false;
        }
    };
    updateButton.addEventListener("click", () => refresh(true));
    refresh(false);
}

function openParentProfile(button) {
    const code = button.dataset.code;
    if (!code) return;
    window.open(`/api/profile-page/${encodeURIComponent(code)}`, `profile-${code}`, popupWindowFeatures());
}

function openLlmResearchWindow(dialog) {
    if (window.matchMedia("(max-width: 700px)").matches) {
        dialog.showModal();
        return;
    }

    const objectType = dialog.dataset.objectType;
    const objectId = dialog.dataset.objectId;
    const windowName = `llm-research-${objectType}-${objectId}`
        .replace(/[^a-zA-Z0-9_-]/g, "-");
    const researchWindow = window.open(
        "",
        windowName,
        popupWindowFeatures()
    );
    if (!researchWindow) {
        dialog.showModal();
        return;
    }

    const popupDocument = researchWindow.document;
    popupDocument.open();
    popupDocument.write("<!DOCTYPE html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\"></head><body></body></html>");
    popupDocument.close();
    popupDocument.title = `LLM Research — ${objectId}`;

    for (const stylesheet of document.querySelectorAll('link[rel="stylesheet"]')) {
        const link = popupDocument.createElement("link");
        link.rel = "stylesheet";
        link.href = stylesheet.href;
        popupDocument.head.appendChild(link);
    }
    const popupStyle = popupDocument.createElement("style");
    popupStyle.textContent = `
        html, body { width: 100%; height: 100%; min-height: 100dvh; margin: 0; overflow: hidden; }
        body { color: #1f2937; background: #fff; }
        .llm-research-popup { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 100dvh; }
        .llm-research-popup .llm-research-dialog-header { flex: 0 0 auto; position: static; }
        .llm-research-popup .llm-research-dialog-content {
            box-sizing: border-box; flex: 1 1 auto; width: 100%; min-height: 0;
            max-height: none; overflow: auto;
        }
    `;
    popupDocument.head.appendChild(popupStyle);

    const header = popupDocument.importNode(
        dialog.querySelector(".llm-research-dialog-header"), true
    );
    const content = popupDocument.importNode(
        dialog.querySelector(".llm-research-dialog-content"), true
    );
    const popupDialog = popupDocument.createElement("div");
    popupDialog.className = "llm-research-popup";
    popupDialog.dataset.objectType = objectType;
    popupDialog.dataset.objectId = objectId;
    if (dialog.dataset.researchHash) {
        popupDialog.dataset.researchHash = dialog.dataset.researchHash;
    }
    popupDialog.append(header, content);
    popupDocument.body.replaceChildren(popupDialog);

    popupDocument.querySelector(".llm-research-close")?.addEventListener(
        "click",
        () => researchWindow.close()
    );
    popupDocument.querySelector(".llm-research-delete-button")?.addEventListener(
        "click",
        event => deleteLlmResearch(event.currentTarget, dialog, popupDialog)
    );
}

function openPlotWindow(button, plotType) {
    const template = document.getElementById(button.getAttribute("aria-controls"));
    if (!template) return;
    const plotWindow = window.open(
        "",
        `${plotType}-plot-${template.id}`,
        popupWindowFeatures()
    );
    if (!plotWindow) return;

    const title = template.dataset.title || `${plotType.toUpperCase()} plot`;
    const stylesheets = [...document.querySelectorAll('link[rel="stylesheet"]')]
        .map(link => `<link rel="stylesheet" href="${link.href}">`)
        .join("");
    plotWindow.document.open();
    plotWindow.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${title.replace(/[<>&"']/g, "")}</title>${stylesheets}
        <style>html,body{width:100%;height:100%;min-height:100vh;min-height:100dvh;margin:0}body{overflow:hidden}.${plotType}-plot-popup{width:100%;height:100%;min-height:100dvh}.${plotType}-plot-popup .plotly-graph-div{width:100%!important;height:100%!important}</style>
        </head><body><main class="${plotType}-plot-popup">${template.innerHTML}</main></body></html>`);
    plotWindow.document.close();
    plotWindow.addEventListener("load", () => {
        plotWindow.document.querySelectorAll(".plotly-graph-div").forEach(graph => {
            plotWindow.Plotly?.Plots.resize(graph);
        });
    }, { once: true });
}

function openRomaPlotWindow(button) {
    openPlotWindow(button, "roma");
}

const plotStatusStyle = `.plot-status {
    position: absolute; top: 12px; left: 12px; z-index: 2; margin: 0; padding: 0;
    color: #475569; font: 14px/1.4 system-ui, sans-serif; pointer-events: none;
}`;

function openCatPlotWindow(button) {
    const objectType = button.dataset.objectType;
    const objectKey = button.dataset.objectId;
    const popupFeatures = popupWindowFeatures();
    const plotWindow = window.open(
        "",
        `cat-plot-${objectType}-${objectKey}`,
        popupFeatures
    );
    if (!plotWindow) return;

    plotWindow.document.open();
    plotWindow.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>html,body{width:100%;height:100%;margin:0}body{overflow:hidden}
        body{display:flex;flex-direction:column}
        .cat-controls{padding:8px 12px;font:14px Arial,sans-serif;display:flex;gap:12px;flex-wrap:wrap}
        .cat-controls label{display:flex;align-items:center;gap:6px}
        .cat-controls select{padding:4px 8px}
        #cat-plot{width:100%;height:calc(100% - 42px)}${plotStatusStyle}</style>
        </head><body><div class="cat-controls">
        <label for="cat-categorization">Categorization<select id="cat-categorization"></select></label>
        <label for="cat-x-axis">X axis<select id="cat-x-axis"></select></label>
        <label for="cat-y-axis">Y axis<select id="cat-y-axis"></select></label></div>
        <div id="cat-plot-status" class="plot-status" role="status">Loading Cat plot…</div>
        <div id="cat-plot"></div></body></html>`);
    plotWindow.document.close();
    plotWindow.document.title = `Cat plot — ${objectKey}`;

    const plotlyScript = plotWindow.document.createElement("script");
    plotlyScript.src = new URL("/plotly.min.js", location.origin).href;
    plotlyScript.onload = async () => {
        const status = plotWindow.document.getElementById("cat-plot-status");
        try {
            const graph = plotWindow.document.getElementById("cat-plot");
            const categorizationSelect = plotWindow.document.getElementById("cat-categorization");
            const xAxisSelect = plotWindow.document.getElementById("cat-x-axis");
            const yAxisSelect = plotWindow.document.getElementById("cat-y-axis");
            let optionsLoaded = false;
            const render = async categorization => {
                const endpoint = new URL("/api/cat-plot", location.origin);
                endpoint.searchParams.set("type", objectType);
                endpoint.searchParams.set("key", objectKey);
                if (categorization) endpoint.searchParams.set("categorization", categorization);
                if (xAxisSelect.value) endpoint.searchParams.set("x_axis", xAxisSelect.value);
                if (yAxisSelect.value) endpoint.searchParams.set("y_axis", yAxisSelect.value);
                const response = await fetch(endpoint);
                const result = await response.json();
                if (!response.ok) throw new Error(result.error || "Could not load Cat plot.");
                if (!optionsLoaded) {
                    for (const name of result.categorizations || []) {
                        const option = plotWindow.document.createElement("option");
                        option.value = name;
                        option.textContent = name;
                        categorizationSelect.appendChild(option);
                    }
                    categorizationSelect.value = result.selected_categorization;
                    for (const [value, optionData] of Object.entries(result.y_axis_options || {})) {
                        const option = plotWindow.document.createElement("option");
                        option.value = value;
                        option.textContent = optionData.select_label || optionData.label;
                        yAxisSelect.appendChild(option);
                    }
                    for (const [value, optionData] of Object.entries(result.x_axis_options || {})) {
                        const option = plotWindow.document.createElement("option");
                        option.value = value;
                        option.textContent = optionData.select_label || optionData.label;
                        xAxisSelect.appendChild(option);
                    }
                    xAxisSelect.value = result.selected_x_axis;
                    yAxisSelect.value = result.selected_y_axis;
                    optionsLoaded = true;
                }
                await plotWindow.Plotly.react(
                    graph,
                    result.figure.data,
                    result.figure.layout,
                    { responsive: true }
                );
            };
            categorizationSelect.addEventListener("change", () => {
                render(categorizationSelect.value).catch(error => {
                    status.textContent = error.message || "Could not load Cat plot.";
                });
            });
            for (const select of [xAxisSelect, yAxisSelect]) {
                select.addEventListener("change", () => {
                    render(categorizationSelect.value).catch(error => {
                        status.textContent = error.message || "Could not load Cat plot.";
                    });
                });
            }
            await render("");
            const resizePlot = () => plotWindow.Plotly.Plots.resize(graph);
            const resizeObserver = new plotWindow.ResizeObserver(() => {
                plotWindow.requestAnimationFrame(resizePlot);
            });
            resizeObserver.observe(graph);
            plotWindow.addEventListener("resize", resizePlot);
            status.remove();
            graph.on("plotly_click", event => {
                const points = event.points || [];
                const labelPoint = points.find(point =>
                    graph.data[point.curveNumber]?.meta?.cat_label_trace
                );
                const point = labelPoint || points.find(item => item.customdata?.[0]);
                const pageUrl = point?.customdata?.[0];
                if (pageUrl) {
                    plotWindow.open(new URL(pageUrl, location.origin), "_blank", "noopener");
                }
            });
        } catch (error) {
            status.textContent = error.message || "Could not load Cat plot.";
        }
    };
    plotlyScript.onerror = () => {
        plotWindow.document.getElementById("cat-plot-status").textContent = "Could not load Plotly.";
    };
    plotWindow.document.head.appendChild(plotlyScript);
}

function openMvPlotWindow(button) {
    const code = button.dataset.code;
    const plotWindow = window.open(
        "",
        `mv-plot-${code}`,
        popupWindowFeatures()
    );
    if (!plotWindow) return;

    plotWindow.document.open();
    plotWindow.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>MV plot — ${code}</title>
        <style>html,body{width:100%;height:100%;margin:0}body{overflow:hidden}
        #mv-plot{width:100%;height:100%}${plotStatusStyle}</style>
        </head><body><div id="mv-plot-status" class="plot-status" role="status">Loading MV plot…</div>
        <div id="mv-plot"></div></body></html>`);
    plotWindow.document.close();

    const plotlyScript = plotWindow.document.createElement("script");
    plotlyScript.src = new URL("/plotly.min.js", location.origin).href;
    plotlyScript.onload = async () => {
        const status = plotWindow.document.getElementById("mv-plot-status");
        try {
            const endpoint = new URL("/api/mv-plot", location.origin);
            endpoint.searchParams.set("code", code);
            const response = await fetch(endpoint);
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "Could not load MV plot.");

            await plotWindow.Plotly.react(
                plotWindow.document.getElementById("mv-plot"),
                result.figure.data,
                result.figure.layout,
                { responsive: true }
            );
            status.remove();
        } catch (error) {
            status.textContent = error.message || "Could not load MV plot.";
        }
    };
    plotlyScript.onerror = () => {
        plotWindow.document.getElementById("mv-plot-status").textContent = "Could not load Plotly.";
    };
    plotWindow.document.head.appendChild(plotlyScript);
}

function openKiPlotWindow(button) {
    const type = button.dataset.objectType;
    const plotKey = button.dataset.objectId;
    if (!type || !plotKey) return;
    const plotWindow = window.open(
        "",
        `ki-plot-${plotKey}`,
        popupWindowFeatures()
    );
    if (!plotWindow) return;
    plotWindow.document.open();
    plotWindow.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Key Indicators — ${plotKey}</title>
        <style>html,body{width:100%;height:100%;margin:0}body{min-height:100%;height:auto;overflow-y:auto}#ki-plot{width:100%;min-height:calc(100vh - 16px)}${plotStatusStyle}</style>
        </head><body><div id="ki-plot-status" class="plot-status" role="status">Loading Key Indicators…</div><div id="ki-plot"></div></body></html>`);
    plotWindow.document.close();
    const plotlyScript = plotWindow.document.createElement("script");
    plotlyScript.src = new URL("/plotly.min.js", location.origin).href;
    plotlyScript.onload = async () => {
        const status = plotWindow.document.getElementById("ki-plot-status");
        try {
            const endpoint = new URL("/api/ki-plot", location.origin);
            endpoint.searchParams.set("type", type);
            endpoint.searchParams.set("key", plotKey);
            const response = await fetch(endpoint);
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "Could not load Key Indicators plot.");
            const plot = plotWindow.document.getElementById("ki-plot");
            const isGroup = type === "Component" || type === "ValueChain";
            const layout = {
                ...result.figure.layout,
                width: Math.max(320, plotWindow.innerWidth - 35),
                height: isGroup ? result.figure.layout.height : Math.max(400, plotWindow.innerHeight - 40),
                autosize: false,
            };
            await plotWindow.Plotly.react(plot, result.figure.data, layout, { responsive: true });
            plotWindow.onresize = () => plotWindow.Plotly.relayout(plot, {
                width: Math.max(320, plotWindow.innerWidth - 35),
                height: isGroup ? result.figure.layout.height : Math.max(400, plotWindow.innerHeight - 40),
            });
            status.remove();
        } catch (error) {
            status.textContent = error.message || "Could not load Key Indicators plot.";
        }
    };
    plotlyScript.onerror = () => {
        plotWindow.document.getElementById("ki-plot-status").textContent = "Could not load Plotly.";
    };
    plotWindow.document.head.appendChild(plotlyScript);
}


/*
 * Initial event handlers
 */
document.addEventListener("DOMContentLoaded", () => {

    // Upgrade buttons in pages generated before the Cat plot rename.
    document.querySelectorAll(".mp-plot-link").forEach(button => {
        button.classList.replace("mp-plot-link", "cat-plot-link");
    });

    // Older generated pages contain the model keys as headings. Format only
    // their visible text; identifiers used by APIs remain unchanged.
    document.querySelectorAll(
        ".qualitative-card .qualitative-header h4, .qualitative-card .qualitative-table th"
    ).forEach(title => {
        title.textContent = title.textContent.replaceAll("_", " ");
    });

    const plotTarget = [...document.querySelectorAll(".llm-research-trigger-row")]
        .find(row => ["Component", "ValueChain"].includes(row.dataset.objectType));
    if (plotTarget && !plotTarget.querySelector(".cat-plot-link")) {
        const catButton = document.createElement("button");
        catButton.className = "cat-plot-link";
        catButton.type = "button";
        catButton.textContent = "Cat plot (n)";
        catButton.title = "Category plot (n)";
        catButton.setAttribute("aria-haspopup", "dialog");
        catButton.dataset.objectType = plotTarget.dataset.objectType;
        catButton.dataset.objectId = plotTarget.dataset.objectId;
        const romaButton = plotTarget.querySelector(".roma-plot-link");
        if (romaButton) romaButton.after(catButton);
        else plotTarget.appendChild(catButton);
    }

    // Keep the research entry point available on older generated Profile pages.
    const profileButton = [...document.querySelectorAll(".model-instance-update-button")]
        .find(button => button.dataset.objectType === "Profile");
    if (profileButton) {
        const objectId = profileButton.dataset.objectId;
        let researchRow = document.querySelector(".llm-research-trigger-row");
        if (!researchRow) {
            researchRow = document.createElement("div");
            researchRow.className = "llm-research-trigger-row";
            const newsHeading = [...document.querySelectorAll("h3")]
                .find(heading => heading.textContent.trim().toLowerCase() === "news");
            if (newsHeading) {
                newsHeading.before(researchRow);
            } else {
                document.querySelector(".qualitative-section")?.after(researchRow);
            }
        }
        if (researchRow) {
            researchRow.dataset.objectType = "Profile";
            researchRow.dataset.objectId = objectId;
            const dialogId = `llm-research-dialog-${objectId.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
            let researchLink = researchRow.querySelector(".llm-research-link");
            if (!researchLink) {
                researchLink = document.createElement("button");
                researchLink.className = "llm-research-link";
                researchLink.type = "button";
                researchLink.textContent = "Research (l)";
                researchLink.setAttribute("aria-haspopup", "dialog");
                researchRow.appendChild(researchLink);
            }
            researchLink.setAttribute("aria-controls", dialogId);

            let dialog = document.getElementById(dialogId);
            if (!dialog) {
                dialog = document.createElement("dialog");
                dialog.className = "llm-research-dialog";
                dialog.id = dialogId;
                dialog.innerHTML = `
                    <div class="llm-research-dialog-header">
                        <h2 id="${dialogId}-title">LLM Research</h2>
                        <div class="llm-research-dialog-header-actions">
                            <button class="llm-research-close" type="button" aria-label="Close research">×</button>
                        </div>
                    </div>
                    <div class="llm-research-dialog-content">
                        <div class="llm-research-markdown"></div>
                        <div class="llm-research-dialog-actions"></div>
                    </div>`;
                document.body.appendChild(dialog);
                const legacyContent = document.querySelector(".llm-research-card .llm-research-content");
                const markdown = dialog.querySelector(".llm-research-markdown");
                if (legacyContent) {
                    markdown.innerHTML = legacyContent.innerHTML;
                    legacyContent.closest(".llm-research-card")?.remove();
                } else {
                    markdown.innerHTML = '<p class="llm-research-missing">LLM research md file is missing...</p>';
                }
            }
            dialog.dataset.objectType = "Profile";
            dialog.dataset.objectId = objectId;
            dialog.setAttribute("aria-labelledby", `${dialogId}-title`);

            const dialogContent = dialog.querySelector(".llm-research-dialog-content");
            if (dialogContent && !dialogContent.querySelector(".llm-research-markdown")) {
                const markdown = document.createElement("div");
                markdown.className = "llm-research-markdown";
                const existingActions = dialogContent.querySelector(".llm-research-dialog-actions");
                [...dialogContent.childNodes]
                    .filter(node => node !== existingActions)
                    .forEach(node => markdown.appendChild(node));
                dialogContent.insertBefore(markdown, existingActions || null);
            }

            let actions = dialog.querySelector(".llm-research-dialog-actions");
            if (!actions) {
                actions = document.createElement("div");
                actions.className = "llm-research-dialog-actions";
                dialog.querySelector(".llm-research-dialog-content")?.appendChild(actions);
            }
            let headerActions = dialog.querySelector(".llm-research-dialog-header-actions");
            if (!headerActions) {
                headerActions = document.createElement("div");
                headerActions.className = "llm-research-dialog-header-actions";
                const closeButton = dialog.querySelector(".llm-research-close");
                if (closeButton) headerActions.appendChild(closeButton);
                dialog.querySelector(".llm-research-dialog-header")?.appendChild(headerActions);
            }

            const markdown = dialog.querySelector(".llm-research-markdown");
            const hasResearch = Boolean(markdown?.textContent.trim())
                && !markdown.querySelector(".llm-research-missing");
            let deleteButton = dialog.querySelector(".llm-research-delete-button")
                || researchRow.querySelector(".llm-research-delete-button");
            if (hasResearch && !deleteButton) {
                deleteButton = document.createElement("button");
                deleteButton.className = "llm-research-delete-button";
                deleteButton.type = "button";
            }
            if (hasResearch) {
                deleteButton.textContent = "Delete";
                headerActions.insertBefore(deleteButton, headerActions.querySelector(".llm-research-close"));
            } else {
                deleteButton?.remove();
            }
            researchRow.querySelector(".llm-research-status")?.remove();

            if (!dialog.querySelector(".llm-research-status")) {
                const status = document.createElement("span");
                status.className = "llm-research-status";
                status.setAttribute("role", "status");
                status.setAttribute("aria-live", "polite");
                actions.appendChild(status);
            }
        }
    }

    // Remove legacy plot and analysis actions from Segment pages.
    document.querySelectorAll('.llm-research-trigger-row[data-object-type="Segment"]').forEach(row => {
        row.querySelectorAll(".analysis-profile-link, .analysis-popup-link, .roma-plot-link, .mv-plot-link, .ki-plot-link")
            .forEach(button => button.remove());
    });

    // Add KI buttons to existing Profile, Component, and ValueChain pages.
    document.querySelectorAll(".llm-research-trigger-row").forEach(row => {
        const type = row.dataset.objectType;
        if (!(type === "Profile" || type === "Component" || type === "ValueChain")
            || row.querySelector(".ki-plot-link")) return;
        const objectId = row.dataset.objectId || "";
        const code = type === "Component" || type === "ValueChain" ? null
            : (row.querySelector(".mv-plot-link")?.dataset.code || objectId);
        if (type !== "Component" && type !== "ValueChain" && !code) return;
        const button = document.createElement("button");
        button.className = "ki-plot-link";
        button.type = "button";
        button.textContent = "KI plot (k)";
        button.title = "Key Indicators plot (k)";
        button.setAttribute("aria-haspopup", "dialog");
        button.dataset.objectType = type;
        button.dataset.objectId = type === "Component" || type === "ValueChain"
            ? objectId : code;
        const mvButton = row.querySelector(".mv-plot-link");
        const romaButton = row.querySelector(".roma-plot-link");
        if (mvButton) mvButton.after(button);
        else if (romaButton) romaButton.after(button);
        else row.appendChild(button);
    });

    // Add MV plot buttons to existing Profile pages generated before
    // the button was added to their HTML markup.
    document.querySelectorAll(".llm-research-trigger-row").forEach(row => {
        if (!(row.dataset.objectType === "Profile")
            || row.querySelector(".mv-plot-link")) return;
        const objectId = row.dataset.objectId || "";
        const code = objectId;
        if (!code) return;
        const mvButton = document.createElement("button");
        mvButton.className = "mv-plot-link";
        mvButton.type = "button";
        mvButton.textContent = "MV plot (m)";
        mvButton.title = "Market-cap movement plot (m)";
        mvButton.setAttribute("aria-haspopup", "dialog");
        mvButton.dataset.code = code;
        const romaButton = row.querySelector(".roma-plot-link");
        if (romaButton) romaButton.after(mvButton);
        else row.appendChild(mvButton);
    });

    // Keep plot actions in the same sequence on newly rendered and older pages.
    document.querySelectorAll(".llm-research-trigger-row").forEach(row => {
        [".roma-plot-link", ".cat-plot-link", ".mv-plot-link", ".ki-plot-link"]
            .map(selector => row.querySelector(selector))
            .filter(Boolean)
            .forEach(button => row.appendChild(button));
    });

    document.querySelectorAll(".llm-research-link").forEach(button => {
        const dialog = document.getElementById(button.getAttribute("aria-controls"));
        if (!dialog) return;

        const markdown = dialog.querySelector(".llm-research-markdown");
        const hasResearch = Boolean(markdown?.textContent.trim())
            && !markdown.querySelector(".llm-research-missing");
        button.classList.toggle("llm-research-missing", !hasResearch);
        button.textContent = "Research (l)";

        button.addEventListener("click", () => openLlmResearchWindow(dialog));
        dialog.querySelector(".llm-research-close")?.addEventListener("click", () => dialog.close());
        dialog.addEventListener("click", event => {
            if (event.target === dialog) dialog.close();
        });
    });

    document.querySelectorAll(".roma-plot-link").forEach(button => {
        button.addEventListener("click", () => openRomaPlotWindow(button));
    });
    document.querySelectorAll(".cat-plot-link").forEach(button => {
        button.textContent = "Cat plot (n)";
        button.title = "Category plot (n)";
        button.addEventListener("click", () => openCatPlotWindow(button));
    });
    document.querySelectorAll(".mv-plot-link").forEach(button => {
        button.textContent = "MV plot (m)";
        button.title = "Market-cap movement plot (m)";
        button.addEventListener("click", () => openMvPlotWindow(button));
    });
    document.querySelectorAll(".ki-plot-link").forEach(button => {
        button.textContent = "KI plot (k)";
        button.title = "Key Indicators plot (k)";
        button.addEventListener("click", () => openKiPlotWindow(button));
    });
    document.querySelectorAll(".analysis-popup-link").forEach(button => {
        button.addEventListener("click", () => openAnalysisWindow(button));
    });
    document.querySelectorAll(".analysis-profile-link").forEach(button => {
        button.addEventListener("click", () => openParentProfile(button));
    });

    document.addEventListener("keydown", event => {
        const target = event.target;
        const typing = target instanceof Element && (
            target.matches("input, textarea, select, [contenteditable='true']")
            || target.closest("[contenteditable='true']")
        );
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || typing) return;
        const key = event.key.toLowerCase();
        const button = key === "a"
            ? document.querySelector(".analysis-popup-link, .analysis-profile-link")
            : key === "r"
            ? document.querySelector(".roma-plot-link")
            : key === "m"
                ? document.querySelector(".mv-plot-link")
                : key === "n"
                    ? document.querySelector(".cat-plot-link")
                    : key === "k"
                        ? document.querySelector(".ki-plot-link")
                        : null;
        if (button) {
            event.preventDefault();
            if (key === "a") {
                if (button.classList.contains("analysis-profile-link")) openParentProfile(button);
                else openAnalysisWindow(button);
            }
            else if (key === "r") openRomaPlotWindow(button);
            else if (key === "m") openMvPlotWindow(button);
            else if (key === "k") openKiPlotWindow(button);
            else openCatPlotWindow(button);
        }
    });

    document.querySelectorAll(".llm-research-delete-button").forEach(button => {
        button.addEventListener("click", () => {
            const dialog = button.closest(".llm-research-dialog");
            if (dialog) deleteLlmResearch(button, dialog);
        });
    });

    const instanceButton = document.querySelector(".model-instance-update-button");
    const objectType = instanceButton?.dataset.objectType;
    const objectId = instanceButton?.dataset.objectId;
    const newsCard = [...document.querySelectorAll(".qualitative-card")]
        .find(card => card.querySelector(".qualitative-header h4")
            ?.textContent.trim().toLowerCase() === "news");

    if (newsCard && objectType && objectId
        && !document.querySelector(".news-update-button")) {
        const actions = document.createElement("div");
        actions.className = "qualitative-actions";
        const button = document.createElement("button");
        button.className = "news-update-button";
        button.type = "button";
        button.textContent = "Update";
        actions.appendChild(button);
        newsCard.querySelector(".qualitative-header")?.appendChild(actions);
    }

    document.querySelectorAll(".news-row").forEach(row => {
        row.dataset.objectType ||= objectType || "";
        row.dataset.objectId ||= objectId || "";
        if (!row.dataset.newsFile) {
            const onclick = row.querySelector("a")?.getAttribute("onclick") || "";
            const match = onclick.match(/openPopup\(['\"]([^'\"]+)/);
            if (match) {
                try {
                    row.dataset.newsFile = decodeURIComponent(
                        new URL(match[1], location.href).pathname.split("/").pop()
                    );
                } catch (error) {
                    console.error("Could not identify saved news article:", error);
                }
            }
        }
        if (!row.dataset.newsPath) {
            const onclick = row.querySelector("a")?.getAttribute("onclick") || "";
            const match = onclick.match(/openPopup\(['\"]([^'\"]+)/);
            if (match) {
                try {
                    row.dataset.newsPath = decodeURIComponent(
                        new URL(match[1], location.href).pathname.replace(/^\/+/, "")
                    );
                } catch (error) {
                    console.error("Could not identify saved news article path:", error);
                }
            }
        }
        if (row.dataset.newsFile && !row.querySelector(".news-delete-button")) {
            const button = document.createElement("button");
            button.className = "news-delete-button";
            button.type = "button";
            button.title = "Delete article";
            button.setAttribute("aria-label", "Delete article");
            button.textContent = "×";
            row.appendChild(button);
        }
    });

    document.querySelectorAll(".news-update-button").forEach(button => {
        button.addEventListener("click", async () => {
            const hideProgress = window.showPythonProgress("Collecting and summarizing news…");
            button.disabled = true;
            try {
                const response = await fetch("/api/update-news", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        objectType: button.dataset.objectType || objectType,
                        objectId: button.dataset.objectId || objectId,
                        progressId: hideProgress.progressId,
                    }),
                });
                const result = await response.json();
                if (result.ignored) {
                    button.disabled = false;
                    return;
                }
                if (!response.ok || !result.ok) {
                    throw new Error(result.error || "News update failed.");
                }
                window.location.reload();
            } catch (error) {
                alert(error.message || "News update failed.");
                button.disabled = false;
            } finally {
                hideProgress();
            }
        });
    });

    document.querySelectorAll(".news-delete-button").forEach(button => {
        button.addEventListener("click", async () => {
            let token;
            try {
                token = await window.requestEditToken("Enter password to delete this news article:");
            } catch (error) {
                alert(error.message || "Password check failed.");
                return;
            }
            if (!token) return;

            const row = button.closest(".news-row");
            const hideProgress = window.showPythonProgress("Deleting news article…");
            button.disabled = true;
            try {
                const response = await fetch("/api/delete-markdown", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        objectType: row.dataset.objectType,
                        objectId: row.dataset.objectId,
                        token,
                        markdownName: row.dataset.newsFile,
                        markdownPath: row.dataset.newsPath,
                        htmlPath: decodeURIComponent(location.pathname.slice(1)),
                        progressId: hideProgress.progressId,
                    }),
                });
                const result = await response.json();
                if (!response.ok || !result.ok) {
                    throw new Error(result.error || "Could not delete news article.");
                }
                row.remove();
                const section = document.querySelector(".news-section");
                if (section && !section.querySelector(".news-row")) {
                    section.previousElementSibling?.remove();
                    section.remove();
                }
            } catch (error) {
                alert(error.message || "Could not delete news article.");
                button.disabled = false;
            } finally {
                hideProgress();
            }
        });
    });

    document.addEventListener("keydown", event => {
        const infoCard = [...document.querySelectorAll(
            '.qualitative-card[data-section="info_section"]'
        )][0];
        const targetIsTextField = event.target.matches(
            "input:not([type='checkbox']), textarea, select, [contenteditable='true']"
        );
        const editor = infoCard?.querySelector(".info-edit");

        if (
            event.ctrlKey &&
            !event.altKey &&
            !event.metaKey &&
            event.key.toLowerCase() === "c" &&
            editor
        ) {
            const actionButton = infoCard.querySelector(".cancel-button");

            if (actionButton) {
                event.preventDefault();
                actionButton.click();
                return;
            }
        }

        if (
            event.ctrlKey &&
            !event.altKey &&
            !event.metaKey &&
            event.key.toLowerCase() === "e" &&
            editor &&
            !targetIsTextField
        ) {
            const actionButton = infoCard.querySelector(".save-button");

            if (actionButton) {
                event.preventDefault();
                actionButton.click();
                return;
            }
        }

        if (
            !event.ctrlKey &&
            !event.altKey &&
            !event.metaKey &&
            event.key.toLowerCase() === "l" &&
            !targetIsTextField
        ) {
            const researchButton = document.querySelector(".llm-research-link");
            if (researchButton) {
                event.preventDefault();
                researchButton.click();
                return;
            }
        }

        if (event.key.toLowerCase() === "p") {
            const targetIsEditable = event.target.matches(
                "input, textarea, select, [contenteditable='true']"
            );

            if (infoCard && !infoCard.querySelector(".info-edit") && !targetIsEditable) {
                const passwordInput = infoCard.querySelector(".edit-password");
                if (passwordInput) {
                    event.preventDefault();
                    passwordInput.focus();
                }
            }
            return;
        }

        if (event.key.toLowerCase() === "v") {
            if (editor && !targetIsTextField) {
                const reviewed = editor.querySelector(".edit-reviewed");
                if (reviewed) {
                    event.preventDefault();
                    reviewed.checked = !reviewed.checked;
                    reviewed.dispatchEvent(new Event("change", { bubbles: true }));
                }
            }
            return;
        }

        if (event.key.toLowerCase() === "s") {
            if (editor && !targetIsTextField) {
                const createSegmentsRow = [...editor.querySelectorAll(".edit-row")]
                    .find(row => row.querySelector(".edit-label")?.textContent.trim() === "create_segments");
                const createSegments = createSegmentsRow?.querySelector(".edit-boolean");

                if (createSegments) {
                    event.preventDefault();
                    createSegments.checked = !createSegments.checked;
                }
            }
            return;
        }

        if (event.key.toLowerCase() === "t") {
            if (editor && !targetIsTextField) {
                const fieldRow = [...editor.querySelectorAll(".edit-row")]
                    .find(row => row.querySelector(".edit-label")?.dataset.fieldKey === "tags");
                const field = fieldRow?.querySelector(".edit-scalar");

                if (field) {
                    event.preventDefault();
                    field.focus();
                }
            }
            return;
        }

        if (event.key.toLowerCase() === "n") {
            if (editor && !targetIsTextField) {
                const fieldRow = [...editor.querySelectorAll(".edit-row")]
                    .find(row => row.querySelector(".edit-label")?.dataset.fieldKey === "notes");
                const field = fieldRow?.querySelector(".edit-scalar");

                if (field) {
                    event.preventDefault();
                    field.focus();
                }
            }
            return;
        }

        if (
            event.key !== "Enter" ||
            !event.target.matches(".edit-password")
        ) {
            return;
        }

        event.preventDefault();

        const card = event.target.closest(".qualitative-card");
        card?.querySelector(".edit-button")?.click();
    });

    document
        .querySelectorAll(".qualitative-card[data-section]")
        .forEach(card => {

            const button =
                card.querySelector(".edit-button");

            if (button) {
                button.addEventListener(
                    "click",
                    () => enterEditMode(card)
                );
            }
        });

    document.querySelectorAll("[data-settings-info-edit]").forEach(button => {
        button.addEventListener("click", async () => {
            const card = document.querySelector('.qualitative-card[data-section="info_section"]');
            if (!card) return;
            const password = await requestInfoEditPassword();
            if (password === null) return;
            const settingsDialog = button.closest("[data-modify-dialog]");
            enterEditMode(card, password, () => settingsDialog?.close());
        });
    });
});
