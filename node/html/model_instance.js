if (typeof window.showPythonProgress !== "function") {
    window.showPythonProgress = message => {
        const status = document.createElement("div");
        status.className = "python-progress visible";
        status.setAttribute("role", "status");
        status.setAttribute("aria-live", "polite");
        status.innerHTML = `<div class="python-progress-message"></div><div class="python-progress-track"><div class="python-progress-bar"></div></div>`;
        status.querySelector(".python-progress-message").textContent = message || "Python is working…";
        document.body.appendChild(status);
        return () => status.remove();
    };
}

function requestDeletionPassword() {
    const dialog = document.createElement("dialog");
    dialog.className = "deletion-password-dialog";
    dialog.innerHTML = `
        <form>
            <label for="deletion-password">Enter the info-section password to confirm deletion:</label>
            <input id="deletion-password" type="password" autocomplete="current-password" required>
            <div class="deletion-password-actions">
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

document.querySelectorAll(".model-instance-update-button").forEach(button => {
    button.addEventListener("click", async () => {
        button.disabled = true;
        const originalText = button.textContent;
        const originalAriaLabel = button.getAttribute("aria-label");
        button.classList.add("is-updating");
        button.innerHTML = '<span class="update-spinner" aria-hidden="true"></span>';
        button.setAttribute("aria-label", "Updating");
        const hideProgress = window.showPythonProgress("Updating item…");

        try {
            const response = await fetch("/api/update-instance", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    objectType: button.dataset.objectType,
                    objectId: button.dataset.objectId,
                    progressId: hideProgress.progressId,
                }),
            });
            const result = await response.json();
            if (result.ignored) {
                button.disabled = false;
                button.textContent = originalText;
                if (originalAriaLabel === null) button.removeAttribute("aria-label");
                else button.setAttribute("aria-label", originalAriaLabel);
                button.classList.remove("is-updating");
                return;
            }
            if (!response.ok || !result.ok) {
                throw new Error(result.error || "Model update failed.");
            }
            window.location.reload();
        } catch (error) {
            alert(error.message || "Model update failed.");
            button.disabled = false;
            button.textContent = originalText;
            if (originalAriaLabel === null) button.removeAttribute("aria-label");
            else button.setAttribute("aria-label", originalAriaLabel);
            button.classList.remove("is-updating");
        } finally {
            hideProgress();
        }
    });
});

function requestClassificationPassword() {
    const dialog = document.createElement("dialog");
    dialog.className = "deletion-password-dialog";
    dialog.innerHTML = `
        <form>
            <label for="classification-password">Enter the info-section password to reassign classification:</label>
            <input id="classification-password" type="password" autocomplete="current-password" required>
            <div class="deletion-password-actions">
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

document.querySelectorAll("[data-modify-dialog]").forEach(dialog => {
    const input = dialog.querySelector("[data-classification-code]");
    const message = dialog.querySelector("[data-classification-message]");
    const openButton = document.querySelector("[data-modify-open]");
    const reassignButton = dialog.querySelector("[data-classification-reassign]");
    const autoButton = dialog.querySelector("[data-classification-auto]");
    const closeButton = dialog.querySelector("[data-modify-close]");

    openButton?.addEventListener("click", () => {
        if (message) message.textContent = "";
        dialog.showModal();
        input?.focus();
        input?.select();
    });
    closeButton?.addEventListener("click", () => dialog.close());
    input?.addEventListener("input", () => {
        input.value = input.value.replace(/\D/g, "").slice(0, 4);
        message.textContent = "";
    });

    async function submitClassification(action) {
        const classificationCode = input?.value.trim() || "";
        if (action === "reassign" && !/^\d{4}$/.test(classificationCode)) {
            message.textContent = "Enter a 4-digit classification code.";
            input.focus();
            return;
        }

        const password = await requestClassificationPassword();
        if (password === null) return;
        if (!password) {
            message.textContent = "Enter the password to continue.";
            return;
        }

        if (reassignButton) reassignButton.disabled = true;
        if (autoButton) autoButton.disabled = true;
        message.textContent = action === "auto" ? "Automatically classifying…" : "Checking classification…";
        const hideProgress = window.showPythonProgress("Updating classification and affected components…");
        try {
            const passwordResponse = await fetch("/api/check-password", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password }),
            });
            if (!passwordResponse.ok) {
                throw new Error(await passwordResponse.text());
            }
            const { token } = await passwordResponse.json();
            const response = await fetch("/api/reassign-classification", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    objectType: dialog.dataset.objectType,
                    objectId: dialog.dataset.objectId,
                    action,
                    classificationCode,
                    token,
                    progressId: hideProgress.progressId,
                }),
            });
            const result = await response.json();
            if (!response.ok || !result.ok) {
                throw new Error(result.error || "Classification update failed.");
            }
            dialog.close();
            window.location.reload();
        } catch (error) {
            message.textContent = error.message || "Classification update failed.";
        } finally {
            if (reassignButton) reassignButton.disabled = false;
            if (autoButton) autoButton.disabled = false;
            hideProgress();
        }
    }

    reassignButton?.addEventListener("click", () => submitClassification("reassign"));
    autoButton?.addEventListener("click", () => submitClassification("auto"));
});

document.querySelectorAll(".model-instance-delete-button").forEach(button => {
    button.addEventListener("click", async () => {
        const objectType = button.dataset.objectType;
        const objectId = button.dataset.objectId;

        const password = await requestDeletionPassword();
        if (password === null) return;
        if (!password) {
            alert("Enter password.");
            return;
        }

        button.disabled = true;
        const originalText = button.textContent;
        button.textContent = "Deleting…";
        const hideProgress = window.showPythonProgress("Deleting item…");

        try {
            const passwordResponse = await fetch("/api/check-password", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password }),
            });
            if (!passwordResponse.ok) {
                throw new Error(await passwordResponse.text());
            }
            const { token } = await passwordResponse.json();

            const response = await fetch("/api/delete-instance", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    objectType,
                    objectId,
                    token,
                    progressId: hideProgress.progressId,
                }),
            });
            const result = await response.json();
            if (!response.ok || !result.ok) {
                throw new Error(result.error || "Model deletion failed.");
            }
            window.location.href = "/";
        } catch (error) {
            alert(error.message || "Model deletion failed.");
            button.disabled = false;
            button.textContent = originalText;
        } finally {
            hideProgress();
        }
    });
});
