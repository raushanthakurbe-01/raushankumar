const sectionInfo = {
    hero: ["Home", "Your name, role, introduction, photo and resume."],
    social: ["Social links", "Contact details used across the site."],
    about: ["About", "Your introduction and the quick facts beside it."],
    services: ["Services", "Add, remove or edit the service cards and their features."],
    skills: ["Skills", "Edit skills and their displayed proficiency bars."],
    projects: ["Projects", "Manage project cards, technology tags, demos and repositories."],
    education: ["Education", "Manage the items in your education timeline."],
    certificates: ["Certificates", "Manage certificate cards and their details."],
    contact: ["Contact", "The heading and short message in the contact section."]
};

const sectionOrder = Object.keys(sectionInfo);
const labels = {
    name: "Full name", role: "Main role", roles: "Rotating role titles", description: "Description",
    photo: "Profile photo path", resume: "Resume file path", email: "Email address", whatsapp: "WhatsApp URL",
    instagram: "Instagram URL", linkedin: "LinkedIn URL", github: "GitHub URL", cardTitle: "Profile card title",
    cardDescription: "Profile card description", heading: "Heading", paragraphs: "About paragraphs",
    facts: "Quick facts", label: "Label", value: "Value", icon: "Font Awesome icon class", title: "Title",
    features: "Features", level: "Level / status", institution: "School / institution", tech: "Technology tags",
    demoUrl: "Live demo URL", repoUrl: "GitHub repository URL", key: "Certificate key", issuer: "Issuer",
    contact: "Contact", percentage: "Percentage", description: "Description"
};

let content = null;
let activeSection = "hero";

const byId = id => document.getElementById(id);
const loginPanel = byId("loginPanel");
const dashboard = byId("dashboard");
const loadingState = byId("loadingState");
const editorContent = byId("editorContent");
const editorStatus = byId("editorStatus");

function setStatus(element, message, type = "") {
    element.textContent = message;
    element.className = `status ${type}`.trim();
}

async function api(action, options = {}) {
    const response = await fetch(`/api/admin?action=${encodeURIComponent(action)}`, {
        credentials: "same-origin",
        ...options,
        headers: { Accept: "application/json", ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "The request could not be completed.");
    return result;
}

function showLogin(message = "") {
    loadingState.hidden = true;
    dashboard.hidden = true;
    loginPanel.hidden = false;
    if (message) setStatus(byId("loginStatus"), message, "error");
}

function showDashboard() {
    loadingState.hidden = true;
    loginPanel.hidden = true;
    dashboard.hidden = false;
    renderNavigation();
    renderSection();
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function niceLabel(key) {
    return labels[key] || key.replace(/([A-Z])/g, " $1").replace(/^./, char => char.toUpperCase());
}

function renderNavigation() {
    const nav = byId("sectionNav");
    nav.replaceChildren();
    sectionOrder.forEach(key => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `nav-item${key === activeSection ? " active" : ""}`;
        button.innerHTML = `<span class="nav-dot"></span>${escapeHtml(sectionInfo[key][0])}`;
        button.addEventListener("click", () => {
            activeSection = key;
            renderNavigation();
            renderSection();
        });
        nav.append(button);
    });
}

function setAtPath(path, value) {
    let target = content;
    for (let i = 0; i < path.length - 1; i++) target = target[path[i]];
    target[path[path.length - 1]] = value;
}

function makeField(path, key, value, options = {}) {
    const field = document.createElement("div");
    field.className = `field${options.wide ? " wide" : ""}`;
    const id = `field-${path.join("-")}-${key}`.replace(/[^a-zA-Z0-9_-]/g, "-");
    const label = document.createElement("label");
    label.htmlFor = id;
    label.textContent = niceLabel(key);
    field.append(label);

    const isMultiline = options.multiline || ["description", "paragraphs"].includes(key) || (typeof value === "string" && value.length > 100);
    let input;
    if (isMultiline) {
        input = document.createElement("textarea");
        input.value = value ?? "";
    } else {
        input = document.createElement("input");
        input.type = options.number ? "number" : "text";
        input.value = value ?? "";
        if (options.number) { input.min = "0"; input.max = "100"; }
    }
    input.id = id;
    input.addEventListener("input", () => {
        const next = options.number ? Math.max(0, Math.min(100, Number(input.value) || 0)) : input.value;
        setAtPath([...path, key], next);
    });
    field.append(input);

    if (options.upload) {
        const upload = document.createElement("input");
        upload.className = "file-input";
        upload.type = "file";
        upload.accept = options.upload === "resume" ? ".pdf,application/pdf" : "image/*";
        upload.setAttribute("aria-label", `Upload ${niceLabel(key).toLowerCase()}`);
        upload.addEventListener("change", async () => {
            const file = upload.files?.[0];
            if (!file) return;
            if (file.size > 8 * 1024 * 1024) {
                setStatus(editorStatus, "Please choose a file smaller than 8 MB.", "error");
                upload.value = "";
                return;
            }
            setStatus(editorStatus, "Uploading file to GitHub…");
            upload.disabled = true;
            try {
                const dataUrl = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result);
                    reader.onerror = () => reject(new Error("Could not read that file."));
                    reader.readAsDataURL(file);
                });
                const result = await api("asset", { method: "POST", body: JSON.stringify({ fileName: file.name, purpose: options.upload, data: String(dataUrl).split(",")[1] }) });
                input.value = result.path;
                setAtPath([...path, key], result.path);
                setStatus(editorStatus, "File uploaded. Save changes to publish its new path.", "success");
            } catch (error) {
                setStatus(editorStatus, error.message, "error");
            } finally {
                upload.disabled = false;
                upload.value = "";
            }
        });
        field.append(upload);
    }
    return field;
}

function renderValue(path, key, value) {
    if (!Array.isArray(value)) return makeField(path, key, value, { wide: true, upload: key === "photo" ? "photo" : key === "resume" ? "resume" : "" });
    if (value.every(item => typeof item === "string")) {
        const field = document.createElement("div");
        field.className = "field wide";
        const label = document.createElement("label");
        label.textContent = niceLabel(key);
        const input = document.createElement("textarea");
        input.value = value.join("\n");
        input.setAttribute("aria-label", niceLabel(key));
        input.addEventListener("input", () => setAtPath([...path, key], input.value.split(/\r?\n/).map(item => item.trim()).filter(Boolean)));
        field.append(label, input);
        const hint = document.createElement("small");
        hint.textContent = "Put one item on each line.";
        field.append(hint);
        return field;
    }
    return renderList(path, key, value);
}

function renderList(path, key, list) {
    const wrapper = document.createElement("div");
    wrapper.className = "field wide";
    const title = document.createElement("label");
    title.textContent = niceLabel(key);
    wrapper.append(title);
    const items = document.createElement("div");
    items.className = "editor-content";
    items.style.padding = "8px 0";
    list.forEach((item, index) => {
        const card = document.createElement("article");
        card.className = "item-card";
        const head = document.createElement("div");
        head.className = "item-card-head";
        const heading = document.createElement("h3");
        heading.textContent = item.title || item.label || `${niceLabel(key).replace(/s$/, "")} ${index + 1}`;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove-button";
        remove.textContent = "Remove";
        remove.addEventListener("click", () => {
            list.splice(index, 1);
            renderSection();
        });
        head.append(heading, remove);
        card.append(head);
        const grid = document.createElement("div");
        grid.className = "field-grid";
        Object.entries(item).forEach(([fieldKey, fieldValue]) => {
            if (Array.isArray(fieldValue)) grid.append(renderValue([...path, index], fieldKey, fieldValue));
            else grid.append(makeField([...path, index], fieldKey, fieldValue, { wide: ["description"].includes(fieldKey), number: fieldKey === "level" && key === "skills" }));
        });
        card.append(grid);
        items.append(card);
    });
    if (!list.length) {
        const empty = document.createElement("div");
        empty.className = "empty-note";
        empty.textContent = "Nothing here yet. Use the button below to add the first item.";
        items.append(empty);
    }
    wrapper.append(items);
    const add = document.createElement("button");
    add.type = "button";
    add.className = "add-button";
    add.textContent = `+ Add ${niceLabel(key).replace(/s$/, "")}`;
    add.addEventListener("click", () => {
        const template = list[0] ? Object.fromEntries(Object.entries(list[0]).map(([name, value]) => [name, Array.isArray(value) ? [] : typeof value === "number" ? 50 : ""])) : { title: "", description: "" };
        if (template.key !== undefined) template.key = `${key}-${Date.now()}`;
        if (template.icon !== undefined) template.icon = "fas fa-star";
        list.push(template);
        renderSection();
    });
    wrapper.append(add);
    return wrapper;
}

function renderSection() {
    const [title, help] = sectionInfo[activeSection];
    byId("sectionTitle").textContent = title;
    byId("sectionHelp").textContent = help;
    editorContent.replaceChildren();
    const section = content[activeSection];
    if (Array.isArray(section)) {
        editorContent.append(renderList([activeSection], activeSection, section));
    } else {
        const grid = document.createElement("div");
        grid.className = "field-grid";
        Object.entries(section).forEach(([key, value]) => grid.append(renderValue([activeSection], key, value)));
        editorContent.append(grid);
    }
    setStatus(editorStatus, "");
}

byId("loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button[type=submit]");
    button.disabled = true;
    setStatus(byId("loginStatus"), "Signing in…");
    try {
        await api("login", { method: "POST", body: JSON.stringify({ password: byId("adminPassword").value }) });
        const result = await api("content");
        content = result.content;
        showDashboard();
    } catch (error) {
        setStatus(byId("loginStatus"), error.message, "error");
    } finally {
        button.disabled = false;
    }
});

byId("saveButton").addEventListener("click", async () => {
    const button = byId("saveButton");
    button.disabled = true;
    button.textContent = "Saving…";
    setStatus(editorStatus, "Saving content to GitHub…");
    try {
        const result = await api("content", { method: "PUT", body: JSON.stringify({ content }) });
        const message = result.commit ? "Saved. Vercel is deploying the update now." : "Saved. Vercel is deploying the update now.";
        setStatus(editorStatus, message, "success");
    } catch (error) {
        if (/sign in/i.test(error.message)) showLogin("Your session ended. Please sign in again.");
        else setStatus(editorStatus, error.message, "error");
    } finally {
        button.disabled = false;
        button.textContent = "Save changes";
    }
});

byId("logoutButton").addEventListener("click", async () => {
    try { await api("logout", { method: "POST", body: "{}" }); } catch { /* the session may already be expired */ }
    content = null;
    showLogin();
});

async function initialize() {
    try {
        const session = await api("session");
        if (!session.authenticated) return showLogin();
        const result = await api("content");
        content = result.content;
        showDashboard();
    } catch (error) {
        showLogin(error.message);
    }
}

initialize();
