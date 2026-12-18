const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { isIP } = require("net");
const { runPython, getPythonProgress } = require("./python_runner");

const PYTHON = path.join(
    __dirname,
    "../../build/venv",
    process.platform === "win32"
        ? "Scripts/python.exe"
        : "bin/python"
);

const { loadData } = require("./data");
const { getComponents, getComponentsForMember, getValuechains } = require("./lookup");
const app = express();
const activeModelUpdates = new Set();
const activeProfileAnalysisUpdates = new Map();
const htmlUpdateAttempts = new Map();

function readHtmlUpdateLapseMs() {
    const settingsPath = path.resolve(__dirname, "../../build/models/settings.py");
    const settingsSource = fs.readFileSync(settingsPath, "utf8");
    const match = settingsSource.match(
        /^\s*HTML_UPDATE_BUTTONS_MIN_LAPSE_REQUIRED\s*=\s*(\d+(?:\.\d+)?)\s*(?:#.*)?$/m
    );
    const minutes = match ? Number(match[1]) : NaN;
    if (!Number.isFinite(minutes) || minutes < 0) {
        throw new Error(`Invalid HTML_UPDATE_BUTTONS_MIN_LAPSE_REQUIRED in ${settingsPath}`);
    }
    return minutes * 60 * 1000;
}

const HTML_UPDATE_BUTTONS_MIN_LAPSE_MS = readHtmlUpdateLapseMs();

function acceptHtmlUpdateAttempt(req, res, objectType, objectId) {
    const key = JSON.stringify([objectType, objectId.normalize("NFC").trim()]);
    const now = Date.now();
    const lastAttempt = htmlUpdateAttempts.get(key);
    if (lastAttempt !== undefined && now - lastAttempt < HTML_UPDATE_BUTTONS_MIN_LAPSE_MS) {
        const retryAfterSeconds = Math.ceil(
            (HTML_UPDATE_BUTTONS_MIN_LAPSE_MS - (now - lastAttempt)) / 1000
        );
        res.status(429).json({ ok: false, ignored: true, retryAfterSeconds });
        return false;
    }

    htmlUpdateAttempts.set(key, now);
    for (const [attemptKey, attemptedAt] of htmlUpdateAttempts) {
        if (now - attemptedAt >= HTML_UPDATE_BUTTONS_MIN_LAPSE_MS) {
            htmlUpdateAttempts.delete(attemptKey);
        }
    }
    while (htmlUpdateAttempts.size > 10000) {
        htmlUpdateAttempts.delete(htmlUpdateAttempts.keys().next().value);
    }
    return true;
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

app.use(express.json());
// This app is actively edited while running. Mobile browsers can otherwise
// keep stale HTML, CSS, and JavaScript after a normal refresh.
app.use((req, res, next) => {
    if (
        (req.method === "GET" || req.method === "HEAD") &&
        (/^\/$/.test(req.path) || /\.(?:html|css|js)$/i.test(req.path))
    ) {
        res.set({
            "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
            "Pragma": "no-cache",
            "Expires": "0",
        });
    }
    next();
});
const editTokens = new Map();
const TOKEN_LIFETIME = 30 * 60 * 1000; // 30 minutes
const configuredMaxPassCheck = Number.parseInt(process.env.MAX_PASS_CHECK || "20", 10);
const MAX_PASS_CHECK = Number.isInteger(configuredMaxPassCheck) && configuredMaxPassCheck > 0
    ? configuredMaxPassCheck
    : 20;
const PASS_CHECK_WINDOW_MS = 15 * 60 * 1000;
const PASS_CHECK_LOCK_MS = 15 * 60 * 1000;
const passwordAttempts = new Map();

function consumeEditToken(token) {
    const expires = editTokens.get(token);
    if (!token || !expires || expires < Date.now()) {
        if (token) editTokens.delete(token);
        return false;
    }
    editTokens.delete(token);
    return true;
}

function passwordClientKey(req) {
    const cloudflareIp = req.get("cf-connecting-ip")?.trim();
    if (cloudflareIp && isIP(cloudflareIp)) return cloudflareIp;
    return req.socket.remoteAddress || "unknown";
}

function clearExpiredPasswordAttempts(now = Date.now()) {
    for (const [key, state] of passwordAttempts) {
        if (state.lockedUntil <= now && state.windowExpiresAt <= now) {
            passwordAttempts.delete(key);
        }
    }
    while (passwordAttempts.size > 10000) {
        passwordAttempts.delete(passwordAttempts.keys().next().value);
    }
}

function recordPasswordFailure(key, now = Date.now()) {
    clearExpiredPasswordAttempts(now);
    let state = passwordAttempts.get(key);
    if (!state || state.windowExpiresAt <= now) {
        state = { failures: 0, windowExpiresAt: now + PASS_CHECK_WINDOW_MS, lockedUntil: 0 };
    }
    state.failures += 1;
    if (state.failures >= MAX_PASS_CHECK) {
        state.lockedUntil = now + PASS_CHECK_LOCK_MS;
    }
    passwordAttempts.delete(key);
    passwordAttempts.set(key, state);
    clearExpiredPasswordAttempts(now);
    return state;
}

function requireEditToken(req, res) {
    if (consumeEditToken(req.body?.token)) return true;
    res.status(401).json({ ok: false, error: "Enter password to continue." });
    return false;
}

const CONFIG_PATH =
    path.resolve(__dirname, "../../config/data.json");
    // path.resolve(__dirname, "data.json");

const config =
    JSON.parse(
        fs.readFileSync(CONFIG_PATH, "utf8")
    );

const ROOT = path.join(__dirname, "..");
const BUILD_ROOT = path.join(ROOT, "build");
const SERVER_TASK_SCRIPT = path.join(__dirname, "../../build/tools/server_tasks.py");

// Profile and segment PNGs are synced into the shared data project.
// Serve files from the market plot and reference directories.
const QP_PLOTS_ROOT = path.resolve(__dirname, "../market/plots");
const MARKET_REFS_ROOT = path.resolve(__dirname, "../market/refs");
function sendMarketFile(root, req, res, next) {
    const { filename } = req.params;
    if (!filename || filename === "." || filename === ".." || /[\\/\0]/.test(filename)) {
        return res.sendStatus(400);
    }
    res.sendFile(filename, { root }, error => {
        if (error) next(error);
    });
}
app.get("/market/refs/:filename", (req, res, next) =>
    sendMarketFile(MARKET_REFS_ROOT, req, res, next));
app.get("/plots/:filename", (req, res, next) =>
    sendMarketFile(QP_PLOTS_ROOT, req, res, next));

app.get(["/", "/index.html"], (req, res) => {
    res.sendFile(path.join(ROOT, "index.html"));
});
app.use("/node/html", express.static(path.join(__dirname, "html"), {
    dotfiles: "deny",
    index: false,
}));
let kospiFearGreedRequest = null;
app.get("/api/kospi-fear-greed", async (req, res) => {
    try {
        if (!kospiFearGreedRequest) {
            kospiFearGreedRequest = runServerTask(
                req,
                { action: "kospi_fear_greed" },
                "KOSPI Fear & Greed data"
            ).finally(() => { kospiFearGreedRequest = null; });
        }
        const payload = await kospiFearGreedRequest;
        return res.json(payload);
    } catch (error) {
        console.error("Could not load KOSPI Fear & Greed data:", error);
        return res.status(502).json({ error: error.message || "KOSPI Fear & Greed data is unavailable." });
    }
});
let ratesDataRequest = null;
app.get("/api/rates", async (req, res) => {
    try {
        if (!ratesDataRequest) {
            ratesDataRequest = runServerTask(req, { action: "rates_data" }, "Rates and FX data")
                .finally(() => { ratesDataRequest = null; });
        }
        return res.json(await ratesDataRequest);
    } catch (error) {
        console.error("Could not load rates and FX data:", error);
        return res.status(502).json({ error: error.message || "Rates and FX data is unavailable." });
    }
});
let marketFlowsRequest = null;
app.get("/api/market-flows", async (req, res) => {
    try {
        if (!marketFlowsRequest) {
            marketFlowsRequest = runServerTask(req, { action: "market_flows_data" }, "Market flows data")
                .finally(() => { marketFlowsRequest = null; });
        }
        return res.json(await marketFlowsRequest);
    } catch (error) {
        console.error("Could not load market flows data:", error);
        return res.status(502).json({ error: error.message || "Market flows data is unavailable." });
    }
});
app.use("/build", (req, res, next) => {
    let requestedPath;
    try {
        requestedPath = decodeURIComponent(req.path);
    } catch {
        return res.sendStatus(400);
    }
    if (requestedPath.includes("\\") || requestedPath.split("/").some(part => part === "." || part === "..")) {
        return res.sendStatus(404);
    }
    const isModelPage = /^\/(?:profiles|components|valuechains)\/[^/]+\.html$/.test(requestedPath);
    const isModelImage = /^\/(?:profiles|components|valuechains)\/[^/]+\.png$/.test(requestedPath);
    const isNewsArticle = /^\/news\/(?:profiles|components|valuechains)\/[^/]+\/[^/]+\.md$/.test(requestedPath);
    if (!isModelPage && !isModelImage && !isNewsArticle) return res.sendStatus(404);
    next();
}, express.static(BUILD_ROOT, { dotfiles: "deny", index: false }));

// Serve Plotly's browser bundle from the same Python environment used by the API.
app.get("/plotly.min.js", (req, res) => {
    runServerTask(req, { action: "plotly_bundle" }, "Plotly bundle lookup")
        .then(bundlePath => {
            if (!bundlePath || !fs.existsSync(bundlePath)) {
                console.error("Plotly browser bundle is missing:", bundlePath || "Python returned an empty path");
                return res.status(404).type("text/plain").send(
                    `Plotly is installed at ${bundlePath || "an unknown path"}, but its browser bundle plotly.min.js was not found.`
                );
            }
            res.sendFile(bundlePath);
        })
        .catch(error => {
            console.error("Could not locate the Plotly browser bundle:", error);
            res.status(500).type("text/plain").send("Could not locate the Plotly browser bundle.");
        });
});

const DIRS = {
    profiles: path.join(ROOT, "build", "profiles"),
    components: path.join(ROOT, "build", "components"),
    valuechains: path.join(ROOT, "build", "valuechains"),
};
const CLASSIFICATION_STRUCTURE_FILE = path.join(
    __dirname,
    "../../build/dataset/refs/classification_structure.json"
);

let profileCatPlotCache = { signature: null, payload: null };
let profileCatPlotRequest = null;

function profileJsonSignature() {
    return fs.readdirSync(DIRS.profiles)
        .filter(file => file.endsWith(".json"))
        .sort()
        .map(file => {
            const jsonStat = fs.statSync(path.join(DIRS.profiles, file));
            const htmlPath = path.join(DIRS.profiles, file.replace(/\.json$/, ".html"));
            let htmlState = "missing";
            try {
                const htmlStat = fs.statSync(htmlPath);
                htmlState = `${htmlStat.size}:${htmlStat.mtimeMs}`;
            } catch (error) {
                if (error.code !== "ENOENT") throw error;
            }
            return `${file}:${jsonStat.size}:${jsonStat.mtimeMs}:${htmlState}`;
        })
        .join("|");
}

function loadProfileCatPlotData(req) {
    const signature = profileJsonSignature();
    if (profileCatPlotCache.signature === signature && profileCatPlotCache.payload) {
        return Promise.resolve(profileCatPlotCache.payload);
    }
    if (profileCatPlotRequest?.signature === signature) {
        return profileCatPlotRequest.promise;
    }

    const promise = runServerTask(req, { action: "profile_cat_plot" }, "profile Cat plot data")
        .then(payload => {
            profileCatPlotCache = { signature, payload };
            return payload;
        });
    profileCatPlotRequest = { signature, promise };
    promise.finally(() => {
        if (profileCatPlotRequest?.promise === promise) profileCatPlotRequest = null;
    }).catch(() => {});
    return promise;
}

function uniqueRelationTargets(items) {
    return [...new Map(items.map(item => [item.file, item])).values()];
}

function runPythonRequest(req, script, input, label) {
    return runPython(
        PYTHON,
        script,
        { ...input, progressId: req.body?.progressId },
        label
    );
}

async function runServerTask(req, input, label) {
    const { code, result } = await runPythonRequest(req, SERVER_TASK_SCRIPT, input, label);
    if (code !== 0 || !result?.ok) {
        throw new Error(result?.error || `${label} failed.`);
    }
    return result.value;
}

app.get("/api/python-progress/:id", (req, res) => {
    const after = Number.parseInt(req.query.after, 10) || 0;
    const progress = getPythonProgress(req.params.id, after);
    if (!progress) {
        return res.json({ lines: [], next: after, done: false });
    }
    res.json(progress);
});

app.post("/api/check-password", (req, res) => {
    const key = passwordClientKey(req);
    const now = Date.now();
    clearExpiredPasswordAttempts(now);
    const attemptState = passwordAttempts.get(key);
    if (attemptState?.lockedUntil > now) {
        const retryAfter = Math.max(1, Math.ceil((attemptState.lockedUntil - now) / 1000));
        return res.status(429).set("Retry-After", String(retryAfter)).json({
            ok: false,
            error: `Too many incorrect password attempts. Try again in ${Math.ceil(retryAfter / 60)} minutes.`,
        });
    }

    const password = req.body?.password;

    if (
        typeof password !== "string" ||
        password !== config.edit_password
    ) {
        const state = recordPasswordFailure(key, now);
        if (state.lockedUntil > now) {
            const retryAfter = Math.max(1, Math.ceil((state.lockedUntil - now) / 1000));
            return res.status(429).set("Retry-After", String(retryAfter)).json({
                ok: false,
                error: `Too many incorrect password attempts. Try again in ${Math.ceil(retryAfter / 60)} minutes.`,
            });
        }
        return res.status(401).send("Incorrect password.");
    }

    passwordAttempts.delete(key);
    const token = crypto.randomBytes(32).toString("hex");

    editTokens.set(token, Date.now() + TOKEN_LIFETIME);

    res.json({
        ok: true,
        token: token
    });
});

app.post("/api/update-instance", async (req, res) => {
    const { objectType, objectId } = req.body || {};
    const allowedTypes = new Set(["Profile", "Segment", "Component", "ValueChain"]);

    if (!allowedTypes.has(objectType) || typeof objectId !== "string" || !objectId) {
        return res.status(400).json({ ok: false, error: "Invalid model type or identifier." });
    }
    if (!acceptHtmlUpdateAttempt(req, res, objectType, objectId)) return;
    const updateKey = JSON.stringify([objectType, objectId]);
    if (activeModelUpdates.has(updateKey)) {
        return res.status(409).json({
            ok: false,
            error: `${objectType} ${objectId} is already being updated.`,
        });
    }

    // Reserve synchronously before awaiting so duplicate requests cannot race.
    activeModelUpdates.add(updateKey);
    try {
        const { code, result } = await runPythonRequest(
            req,
            path.join(__dirname, "../../build/tools/update_instance.py"),
            { objectType, objectId },
            "model update"
        );
        if (code !== 0 || !result.ok) {
            return res.status(500).json(result);
        }
        res.json(result);
    } catch (error) {
        console.error("Model update failed:", error);
        const message = error.kind === "spawn"
            ? "Could not start model update."
            : error.kind === "stdin"
                ? "Could not send model update request."
                : "Invalid response from model update.";
        res.status(500).json({ ok: false, error: message });
    } finally {
        activeModelUpdates.delete(updateKey);
    }
});

app.post("/api/reassign-classification", async (req, res) => {
    const { objectType, objectId, action, classificationCode, token } = req.body;
    if (!new Set(["Profile", "Segment"]).has(objectType) || typeof objectId !== "string" || !objectId) {
        return res.status(400).json({ ok: false, error: "Only Profiles and Segments can be reclassified." });
    }
    if (!consumeEditToken(token)) {
        return res.status(401).json({ ok: false, error: "Enter password to reassign classification." });
    }

    const updateKey = JSON.stringify([objectType, objectId]);
    if (activeModelUpdates.has(updateKey)) {
        return res.status(409).json({ ok: false, error: `${objectType} ${objectId} is already being updated.` });
    }
    activeModelUpdates.add(updateKey);
    try {
        const { code, result } = await runPythonRequest(
            req,
            path.join(__dirname, "../../build/tools/reassign_classification.py"),
            { objectType, objectId, action, classificationCode },
            "classification reassignment"
        );
        if (code !== 0 || !result.ok) {
            return res.status(400).json(result);
        }
        res.json(result);
    } catch (error) {
        console.error("Classification reassignment failed:", error);
        const message = error.kind === "spawn"
            ? "Could not start classification reassignment."
            : error.kind === "stdin"
                ? "Could not send classification request."
                : "Classification reassignment failed.";
        res.status(500).json({ ok: false, error: message });
    } finally {
        activeModelUpdates.delete(updateKey);
    }
});

app.post("/api/delete-instance", async (req, res) => {
    const { objectType, objectId, token } = req.body;
    const allowedTypes = new Set(["Profile", "Segment", "Component", "ValueChain"]);

    if (!allowedTypes.has(objectType) || typeof objectId !== "string" || !objectId) {
        return res.status(400).json({ ok: false, error: "Invalid model type or identifier." });
    }
    if (!consumeEditToken(token)) {
        return res.status(401).json({
            ok: false,
            error: "Enter password to confirm deletion.",
        });
    }

    try {
        const { code, result } = await runPythonRequest(
            req,
            path.join(__dirname, "../../build/tools/delete_instance.py"),
            { objectType, objectId },
            "model deletion"
        );
        if (code !== 0 || !result.ok) {
            return res.status(500).json(result);
        }
        res.json(result);
    } catch (error) {
        console.error("Model deletion failed:", error);
        const message = error.kind === "spawn"
            ? "Could not start model deletion."
            : error.kind === "stdin"
                ? "Could not send model deletion request."
                : "Model deletion failed.";
        res.status(500).json({ ok: false, error: message });
    }
});

app.post("/api/update-news", async (req, res) => {
    const { objectType, objectId } = req.body || {};
    const allowedTypes = new Set(["Profile", "Segment", "Component", "ValueChain"]);
    if (!allowedTypes.has(objectType) || typeof objectId !== "string" || !objectId) {
        return res.status(400).json({ ok: false, error: "Invalid model type or identifier." });
    }
    if (!acceptHtmlUpdateAttempt(req, res, objectType, objectId)) return;
    try {
        const { code, result } = await runPythonRequest(
            req,
            path.join(__dirname, "../../build/tools/refresh_news.py"),
            { objectType, objectId },
            "news refresh"
        );
        if (code !== 0 || !result.ok) {
            return res.status(500).json(result);
        }
        res.json(result);
    } catch (error) {
        console.error("News refresh failed:", error);
        res.status(500).json({
            ok: false,
            error: error.kind === "spawn"
                ? "Could not start news refresh."
                : "News refresh failed.",
        });
    }
});

app.post("/api/delete-markdown", async (req, res) => {
    const {
        objectType,
        objectId,
        markdownName,
        markdownPath,
        htmlPath,
        kind = "news_article",
    } = req.body || {};
    const allowedTypes = new Set(["Profile", "Segment", "Component", "ValueChain"]);
    if (!allowedTypes.has(objectType) || typeof objectId !== "string" || !objectId
        || !["news_article", "llm_research"].includes(kind)
        || typeof htmlPath !== "string"
        || (kind === "news_article" && (typeof markdownName !== "string" || typeof markdownPath !== "string"))) {
        return res.status(400).json({ ok: false, error: "Invalid model or Markdown file." });
    }
    if (!requireEditToken(req, res)) return;

    try {
        const { code, result } = await runPythonRequest(
            req,
            path.join(__dirname, "../../build/tools/delete_markdown.py"),
            { objectType, objectId, markdownName, markdownPath, htmlPath, kind },
            kind === "llm_research" ? "LLM research deletion" : "Markdown deletion"
        );
        if (code !== 0 || !result.ok) {
            return res.status(400).json(result);
        }
        res.json(result);
    } catch (error) {
        console.error("Markdown deletion failed:", error);
        res.status(500).json({
            ok: false,
            error: error.kind === "spawn"
                ? "Could not start Markdown file deletion."
                : "Markdown deletion failed.",
        });
    }
});

app.post("/api/update-info", async (req, res) => {

    const {
        token,
        objectType,
        objectId,
        section,
        values
    } = req.body;

    // Check edit token
    if (!consumeEditToken(token)) {
        return res
            .status(401)
            .send("Edit session expired.");
    }

    const data = {
        objectType,
        objectId,
        section,
        values
    };

    try {
        const { code, result } = await runPythonRequest(
            req,
            path.join(__dirname, "../../build/tools/update_info.py"),
            data,
            "information update"
        );
        if (code !== 0) {
            return res.status(500).json(result);
        }
        if (!result.ok) {
            return res.status(400).send(result.error);
        }
        res.json(result);
    } catch (error) {
        console.error("Information update failed:", error);
        const message = error.kind === "spawn"
            ? "Could not start information update."
            : error.kind === "stdin"
                ? "Could not send information update request."
                : "Invalid response from Python.";
        res.status(500).send(message);
    }
});

app.post("/api/get-item", async (req, res) => {
    const query = req.body?.query;
    if (typeof query !== "string" || !query.trim()) {
        return res.status(400).json({ ok: false, error: "Enter a company name or code." });
    }
    if (!requireEditToken(req, res)) return;

    try {
        const { code, result } = await runPythonRequest(
            req,
            path.join(__dirname, "../../build/tools/get_profile.py"),
            { query: query.trim() },
            "profile creation"
        );
        if (code !== 0 || !result.ok) {
            return res.status(422).json(result);
        }
        res.json(result);
    } catch (error) {
        console.error("Profile creation failed:", error);
        const message = error.kind === "spawn"
            ? "Could not start profile creation."
            : error.kind === "stdin"
                ? "Could not send profile creation request."
                : "Profile creation failed.";
        res.status(500).json({ ok: false, error: message });
    }
});

app.get("/api/tag-index", (req, res) => {
    const entries = [];

    for (const section of Object.keys(DIRS)) {
        const dir = DIRS[section];
        for (const file of fs.readdirSync(dir)) {
            if (!file.endsWith(".json")) continue;

            try {
                const data = JSON.parse(
                    fs.readFileSync(path.join(dir, file), "utf8")
                );
                entries.push({
                    section,
                    file: file.replace(/\.json$/, ".html"),
                    tags: data.info_section?.tags ?? "",
                });
            } catch (error) {
                console.error(`Could not read tags from ${file}:`, error);
            }
        }
    }

    res.json(entries);
});

app.get("/api/search-help", (req, res) => {
    runServerTask(req, { action: "search_help" }, "search help")
        .then(text => res.json({ text }))
        .catch(error => {
            console.error("Could not load search tips:", error);
            res.status(500).json({ error: "Could not load search tips." });
        });
});

app.get("/api/list-scopes", (req, res) => {
    runServerTask(req, { action: "list_scopes" }, "model list scopes")
        .then(scopes => res.json({ scopes }))
        .catch(error => {
            console.error("Could not load model list scopes:", error);
            res.status(500).json({ error: "Could not load model list scopes." });
        });
});

app.get("/api/profile-cat-plot", async (req, res) => {
    try {
        res.json(await loadProfileCatPlotData(req));
    } catch (error) {
        console.error("Could not prepare profile Cat plot data:", error);
        res.status(500).json({ error: "Could not prepare profile Cat plot data." });
    }
});

app.get("/api/categorizations", (req, res) => {
    runServerTask(req, { action: "categorization_options" }, "categorization options")
        .then(categorizations => res.json({ categorizations }))
        .catch(error => {
            console.error("Could not load categorizations:", error);
            res.status(500).json({ error: "Could not load categorizations." });
        });
});

function getQpMarketCandidates(model, categorization) {
    const modelDirectories = {
        Profile: DIRS.profiles,
        Component: DIRS.components,
        ValueChain: DIRS.valuechains,
    };
    const modelFolders = {
        Profile: "profiles",
        Component: "components",
        ValueChain: "valuechains",
    };
    if (!Object.prototype.hasOwnProperty.call(modelDirectories, model)) {
        throw new Error("Choose a valid model.");
    }

    const candidates = [];
    const finiteNumber = value => {
        if (value === null || value === undefined || typeof value === "boolean") return NaN;
        const number = Number(value);
        return Number.isFinite(number) ? number : NaN;
    };
    for (const file of fs.readdirSync(modelDirectories[model]).filter(name => name.endsWith(".json")).sort()) {
        try {
            const data = JSON.parse(fs.readFileSync(path.join(modelDirectories[model], file), "utf8"));
            const financials = data.financials || {};
            const categories = financials.category;
            const grade = categories && typeof categories === "object"
                ? categories[categorization]
                : undefined;
            if (typeof grade !== "string" || !/^[A-Z]$/.test(grade)) continue;

            const label = model === "Profile" ? data.name : data.key;
            const code = model === "Profile" ? data.code : data.key;
            if (!label || !code) continue;

            const assess = financials.assess_data || {};
            const volatility = finiteNumber(assess.volatility?.["measure_to_base(%)"]);
            const amount = finiteNumber(assess.amount?.["measure_to_base(%)"]);
            const alpha = finiteNumber(assess.alpha_beta?.measure_period?.["alpha(%)"]);
            if (![volatility, amount, alpha].every(Number.isFinite)) continue;

            const pageFile = file.replace(/\.json$/, ".html");
            if (!fs.existsSync(path.join(modelDirectories[model], pageFile))) continue;
            candidates.push({
                grade,
                point: {
                    label,
                    code,
                    volatility,
                    amount,
                    alpha,
                    page_url: `/build/${modelFolders[model]}/${encodeURIComponent(pageFile)}`,
                },
            });
        } catch (error) {
            console.error(`Could not read ${model} financials from ${file}:`, error.message);
        }
    }
    return candidates;
}

app.get("/api/qp-market-categories", (req, res) => {
    const model = req.query.model || "Profile";
    const categorization = req.query.categorization;
    if (!categorization || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(categorization)) {
        return res.status(400).json({ error: "Choose a valid categorization." });
    }
    try {
        const candidates = getQpMarketCandidates(model, categorization);
        const categories = [...new Set(candidates.map(candidate => candidate.grade))].sort();
        res.json({ categories });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

app.get("/api/qp-market-plot", (req, res) => {
    const model = req.query.model || "Profile";
    const categorization = req.query.categorization;
    const category = req.query.category;
    if (!categorization || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(categorization) || !/^[A-Z]$/.test(category || "")) {
        return res.status(400).json({ error: "Choose a valid model and grade." });
    }

    const amountThreshold = 25;
    const volatilityThreshold = 25;
    let candidates;
    try {
        candidates = getQpMarketCandidates(model, categorization);
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }
    const points = candidates
        .filter(candidate => candidate.grade === category)
        .map(candidate => candidate.point);

    res.json({
        amount_threshold: amountThreshold,
        volatility_threshold: volatilityThreshold,
        points,
    });
});

app.get("/api/collection-cat-plot", (req, res) => {
    const { type } = req.query;
    if (!["Component", "ValueChain"].includes(type)) {
        return res.status(400).json({ error: "A Component or ValueChain type is required." });
    }
    runServerTask(req, { action: "collection_cat_plot", type }, `${type} plot data`)
        .then(payload => res.json(payload))
        .catch(error => {
            console.error(`Could not prepare ${type.toLowerCase()} plot data:`, error);
            res.status(500).json({ error: `Could not prepare ${type.toLowerCase()} plot data.` });
        });
});

app.get("/api/cat-plot", (req, res) => {
    const { type, key, categorization, x_axis, y_axis } = req.query;
    if (!['Component', 'ValueChain'].includes(type) || typeof key !== "string" || !key) {
        return res.status(400).json({ error: "A Component or ValueChain type and key are required." });
    }

    runServerTask(req, { action: "cat_plot", type, key, categorization, x_axis, y_axis }, "Cat plot")
        .then(result => res.json(result))
        .catch(error => {
            console.error("Could not create Cat plot:", error);
            res.status(500).json({ error: "Could not create Cat plot." });
        });
});

app.get("/api/mv-plot", (req, res) => {
    const { code } = req.query;
    if (typeof code !== "string" || !/^[A-Za-z0-9]{6}$/.test(code)) {
        return res.status(400).json({ error: "A six-character alphanumeric company code is required." });
    }

    runServerTask(req, { action: "mv_plot", code }, "MV plot")
        .then(figure => res.json({ figure }))
        .catch(error => {
            console.error("Could not create MV plot:", error);
            res.status(500).json({ error: "Could not create MV plot." });
        });
});

app.get("/api/ki-plot", (req, res) => {
    const { type, key } = req.query;
    if (!(["Profile", "Segment", "Component", "ValueChain"].includes(type)
        && typeof key === "string" && key.length > 0)) {
        return res.status(400).json({ error: "Provide a supported model type and key." });
    }
    const input = { action: "ki_plot", type, key };
    runServerTask(req, input, "Key Indicators plot")
        .then(figure => res.json({ figure }))
        .catch(error => {
            console.error("Could not create Key Indicators plot:", error);
            res.status(500).json({ error: "Could not create Key Indicators plot." });
        });
});

app.get("/api/manual", (req, res) => {
    runServerTask(req, { action: "manual" }, "manual rendering")
        .then(html => res.type("html").send(html))
        .catch(error => {
            console.error("Could not render manual:", error);
            res.status(500).type("text/plain").send("Could not load the manual.");
        });
});

app.get("/api/classification-map", (req, res) => {
    try {
        const classificationMap = JSON.parse(
            fs.readFileSync(CLASSIFICATION_STRUCTURE_FILE, "utf8")
        );
        classificationMap.company_names = {};
        classificationMap.company_pages = {};
        for (const file of fs.readdirSync(DIRS.profiles).filter(name => name.endsWith(".json"))) {
            try {
                const record = JSON.parse(fs.readFileSync(path.join(DIRS.profiles, file), "utf8"));
                const key = String(record.key ?? record.code ?? "");
                if (!key) continue;
                const meta = record.financials?.meta ?? {};
                classificationMap.company_names[key] = key.includes("(")
                    ? (record.segment_name || meta.segment_name || key.replace(/\([A-Za-z]\)$/, ""))
                    : (record.profile_name || record.name || meta.name || key);
                const page = record.filename || file.replace(/\.json$/, "");
                if (fs.existsSync(path.join(DIRS.profiles, `${page}.html`))) {
                    classificationMap.company_pages[key] = page;
                }
            } catch (error) { /* Ignore unrelated malformed profile data. */ }
        }
        classificationMap.model_pages = { components: {}, valuechains: {} };
        for (const section of ["components", "valuechains"]) {
            for (const file of fs.readdirSync(DIRS[section]).filter(name => name.endsWith(".json"))) {
                try {
                    const record = JSON.parse(fs.readFileSync(path.join(DIRS[section], file), "utf8"));
                    const key = String(record.key ?? "");
                    const page = record.filename || file.replace(/\.json$/, "");
                    if (key && fs.existsSync(path.join(DIRS[section], `${page}.html`))) {
                        classificationMap.model_pages[section][key] = page;
                    }
                } catch (error) { /* Ignore unrelated malformed model data. */ }
            }
        }
        res.json(classificationMap);
    } catch (error) {
        console.error("Could not read classification structure:", error);
        res.status(500).json({ error: "Could not load the classification map." });
    }
});

app.get("/api/:section", (req, res) => {
    const dir = DIRS[req.params.section];

    if (!dir) {
        return res.status(404).json({ error: "Unknown section" });
    }

    // Search and section lists are based on generated page filenames. Avoid
    // opening every associated JSON file just to fetch review flags on each
    // keystroke; metadata-heavy JSON files can be large.
    const files = fs.readdirSync(dir)
        .filter(file => file.endsWith(".html"))
        .sort();

    res.json(files);
});

// Profile → Components → Valuechains
app.get("/api/profile/:code", (req, res) => {
    const code = req.params.code;
    const { components, valuechains } = loadData();

    const profileComponents = getComponents(
        code,
        components
    );

    const profileValuechains = uniqueRelationTargets(
        profileComponents.flatMap(component =>
            getValuechains(component.name, valuechains)
        )
    );

    res.json({
        components: profileComponents,
        valuechains: profileValuechains,
    });
});

app.get("/api/profile-page/:code", (req, res) => {
    const { code } = req.params;
    if (!/^[A-Za-z0-9]{6}$/.test(code)) {
        return res.status(400).type("text/plain").send("Invalid Profile code.");
    }
    try {
        const match = fs.readdirSync(DIRS.profiles).find(file => {
            if (!file.endsWith(".json")) return false;
            try {
                const record = JSON.parse(fs.readFileSync(path.join(DIRS.profiles, file), "utf8"));
                return String(record.code || "") === code;
            } catch {
                return false;
            }
        });
        const page = match?.replace(/\.json$/, ".html");
        if (!page || !fs.existsSync(path.join(DIRS.profiles, page))) {
            return res.status(404).type("text/plain").send("Profile page was not found.");
        }
        res.redirect(`/build/profiles/${encodeURIComponent(page)}`);
    } catch (error) {
        console.error(`Could not resolve Profile page for ${code}:`, error);
        res.status(500).type("text/plain").send("Could not open the Profile page.");
    }
});

async function getProfileAnalysis(code, force) {
    const existing = activeProfileAnalysisUpdates.get(code);
    if (existing) return existing;
    const pending = runServerTask(
        { body: {} },
        { action: "profile_analysis", code, force },
        "Profile analysis update"
    );
    activeProfileAnalysisUpdates.set(code, pending);
    try {
        return await pending;
    } finally {
        if (activeProfileAnalysisUpdates.get(code) === pending) {
            activeProfileAnalysisUpdates.delete(code);
        }
    }
}

app.get("/api/profile-analysis/:code", async (req, res) => {
    try {
        res.json({ ok: true, data: await getProfileAnalysis(req.params.code, false) });
    } catch (error) {
        console.error(`Could not load Profile analysis for ${req.params.code}:`, error);
        res.status(500).json({ ok: false, error: error.message || "Could not load Profile analysis." });
    }
});

app.post("/api/profile-analysis/:code", async (req, res) => {
    try {
        res.json({ ok: true, data: await getProfileAnalysis(req.params.code, true) });
    } catch (error) {
        console.error(`Could not update Profile analysis for ${req.params.code}:`, error);
        res.status(500).json({ ok: false, error: error.message || "Could not update Profile analysis." });
    }
});

app.get("/api/segment/:key", (req, res) => {
    const key = req.params.key;
    const code = key.replace(/\([A-Za-z]\)$/, "");
    const { components, valuechains } = loadData();
    const segmentComponents = getComponentsForMember(key, components);
    const segmentValuechains = uniqueRelationTargets(
        segmentComponents.flatMap(component =>
            getValuechains(component.name, valuechains)
        )
    );

    let profile = null;
    const segments = [];
    for (const file of fs.readdirSync(DIRS.profiles)) {
        if (!file.endsWith(".json")) continue;

        const data = JSON.parse(
            fs.readFileSync(path.join(DIRS.profiles, file), "utf8")
        );
        if (data.key && data.key.startsWith(`${code}(`) && data.segment_name) {
            segments.push({
                name: data.segment_name,
                file: data.filename ?? file.replace(/\.json$/, ""),
                key: data.key,
            });
        }
        if ((data.code ?? data.key) === code) {
            profile = {
                name: data.name ?? code,
                file: file.replace(/\.json$/, ""),
            };
            break;
        }
    }

    res.json({
        profile,
        segments: segments.sort((a, b) => compareText(a.file, b.file)),
        components: segmentComponents,
        valuechains: segmentValuechains,
    });
});

app.get("/api/component/:name", (req, res) => {
    const name = req.params.name;
    const { components, valuechains } = loadData();
    const component = components.find(item =>
        item.filename === name || (item.key ?? item.name) === name
    );

    const componentValuechains = component
        ? getValuechains(component.key ?? component.name, valuechains)
        : [];

    res.json(componentValuechains);
});

app.get("/api/valuechain/:name", (req, res) => {
    const name = req.params.name;
    const { valuechains } = loadData();
    const item = valuechains.find(valuechain =>
        valuechain.filename === name || valuechain.key === name
    );
    res.json(getValuechains(item?.key ?? name, valuechains));
});

const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, "127.0.0.1", () => {
    console.log(`Server running on port ${PORT}`);
});
// const server = app.listen(3000, "127.0.0.1", () => {
//     console.log("http://localhost:3000 running...");
// });

server.on("error", error => {
    console.error("Server error:", error);
});
