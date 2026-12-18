(() => {
    // Older generated model pages may predate the viewport tag in the shared
    // template. Keep their mobile layout aligned with the current page too.
    if (!document.querySelector('meta[name="viewport"]')) {
        const viewport = document.createElement("meta");
        viewport.name = "viewport";
        viewport.content = "width=device-width, initial-scale=1";
        document.head.appendChild(viewport);
    }

    const nav = document.createElement("nav");
    nav.className = "navbar";
    nav.setAttribute("aria-label", "Main navigation");

    for (const [section, label, href] of [
        ["QP", "(Q)P", "/"],
        ["profiles", "(P)rofs", "/#profiles"],
        ["components", "(C)omps", "/#components"],
        ["valuechains", "(V)chains", "/#valuechains"],
    ]) {
        const link = document.createElement("a");
        link.className = "nav-link";
        link.href = href;
        link.dataset.section = section;
        link.textContent = label;
        nav.appendChild(link);
    }

    const marketMenu = document.createElement("details");
    marketMenu.className = "nav-dropdown";
    marketMenu.addEventListener("pointerleave", event => {
        if (event.pointerType === "mouse") marketMenu.open = false;
    });
    const marketSummary = document.createElement("summary");
    marketSummary.className = "nav-link nav-dropdown-summary";
    marketSummary.textContent = "Mkt";
    marketMenu.appendChild(marketSummary);
    const marketItems = document.createElement("div");
    marketItems.className = "nav-dropdown-items";
    const fgLink = document.createElement("a");
    fgLink.className = "nav-link nav-dropdown-link";
    fgLink.href = "/#fg-chart";
    fgLink.dataset.section = "fg-chart";
    fgLink.textContent = "F(G) chart";
    fgLink.target = "_blank";
    fgLink.rel = "noopener";
    marketItems.appendChild(fgLink);
    const ratesLink = document.createElement("a");
    ratesLink.className = "nav-link nav-dropdown-link";
    ratesLink.href = "/#rates";
    ratesLink.dataset.section = "rates";
    ratesLink.textContent = "(R)ates";
    ratesLink.target = "_blank";
    ratesLink.rel = "noopener";
    marketItems.appendChild(ratesLink);
    const flowsLink = document.createElement("a");
    flowsLink.className = "nav-link nav-dropdown-link";
    flowsLink.href = "/#flows";
    flowsLink.dataset.section = "flows";
    flowsLink.textContent = "(F)lows";
    flowsLink.target = "_blank";
    flowsLink.rel = "noopener";
    marketItems.appendChild(flowsLink);
    marketMenu.appendChild(marketItems);
    nav.appendChild(marketMenu);

    const infoMenu = document.createElement("details");
    infoMenu.className = "nav-dropdown";
    infoMenu.addEventListener("pointerleave", event => {
        if (event.pointerType === "mouse") infoMenu.open = false;
    });
    const infoSummary = document.createElement("summary");
    infoSummary.className = "nav-link nav-dropdown-summary";
    infoSummary.textContent = "Info";
    infoMenu.appendChild(infoSummary);
    const infoItems = document.createElement("div");
    infoItems.className = "nav-dropdown-items";
    for (const [section, label, href] of [
        ["manual", "Manual", "/#manual"],
    ]) {
        const link = document.createElement("a");
        link.className = "nav-link nav-dropdown-link";
        link.href = href;
        link.dataset.section = section;
        link.textContent = label;
        link.target = "_blank";
        link.rel = "noopener";
        infoItems.appendChild(link);
    }

    const classificationMapLink = document.createElement("a");
    classificationMapLink.className = "nav-link nav-dropdown-link";
    classificationMapLink.href = "/#classification-map";
    classificationMapLink.dataset.section = "classification-map";
    classificationMapLink.target = "_blank";
    classificationMapLink.rel = "noopener";
    classificationMapLink.textContent = "Classification";
    infoItems.appendChild(classificationMapLink);
    infoMenu.appendChild(infoItems);
    nav.appendChild(infoMenu);

    // Opening another tab is awkward on small screens. Keep desktop behavior
    // while letting these links follow normal same-tab navigation on mobile.
    const marketInfoLinks = [fgLink, ratesLink, flowsLink, ...infoItems.querySelectorAll("a")];
    const smallScreen = window.matchMedia("(max-width: 720px)");
    const updateMarketInfoTargets = () => {
        marketInfoLinks.forEach(link => {
            if (smallScreen.matches) link.removeAttribute("target");
            else link.target = "_blank";
        });
    };
    updateMarketInfoTargets();
    smallScreen.addEventListener("change", updateMarketInfoTargets);

    // Details menus work on touch, where pointerleave never fires. Keep the
    // two navigation menus mutually exclusive and dismiss them on outside taps.
    const dropdowns = [marketMenu, infoMenu];
    dropdowns.forEach(menu => menu.querySelector("summary").addEventListener("click", () => {
        dropdowns.forEach(other => {
            if (other !== menu) other.open = false;
        });
    }));
    document.addEventListener("click", event => {
        if (dropdowns.some(menu => menu.contains(event.target))) return;
        dropdowns.forEach(menu => { menu.open = false; });
    });

    document.addEventListener("keydown", event => {
        const target = event.target;
        const typing = target instanceof Element && (
            target.matches("input, textarea, select, [contenteditable='true']")
            || target.closest("[contenteditable='true']")
        );
        if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || typing) return;

        const section = {
            q: "QP",
            p: "profiles",
            c: "components",
            v: "valuechains",
            g: "fg-chart",
            r: "rates",
            f: "flows",
        }[event.key.toLowerCase()];
        if (!section) return;

        const link = nav.querySelector(`.nav-link[data-section="${section}"]`);
        if (!link) return;
        event.preventDefault();
        link.click();
    });

    const search = document.createElement("input");
    search.id = "search";
    search.type = "text";
    search.placeholder = "(/) Search...";
    nav.appendChild(search);

    // Escape leaves the active text-editing field on every page.
    document.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;

        const target = event.target;
        const isTextEditor = target.matches(
            "textarea, [contenteditable='true'], input:not([type='checkbox']):not([type='radio']):not([type='button']):not([type='submit']):not([type='reset'])"
        );

        if (isTextEditor) {
            event.preventDefault();
            target.blur();
        }
    });

    const isLandingPage =
        location.pathname === "/" || location.pathname.endsWith("/index.html");
    if (!isLandingPage) {
        search.addEventListener("keydown", event => {
            if (event.key !== "Enter" || !search.value.trim()) return;
            const params = new URLSearchParams({ q: search.value.trim() });
            window.location.href = "/?" + params.toString();
        });
    }

    document.body.prepend(nav);
})();
