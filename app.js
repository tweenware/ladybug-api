"use strict";

const $ = (id) => document.getElementById(id);
const store = {
  read(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(`ladybug-${key}`)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  write(key, value) {
    try {
      localStorage.setItem(`ladybug-${key}`, JSON.stringify(value));
      return true;
    } catch {
      notify("This browser couldn't save the change.");
      return false;
    }
  },
};
let toastTimer;
let accounts = store.read("accounts", []);
let prompts = store.read("prompts", []);
let selected = store.read("selected", "");
let videoUrl;
let connector = null;
let connectorSnapshot = "";

function setOptions(select, options, preferred) {
  select.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
  if (options.some(([value]) => String(value) === String(preferred))) select.value = preferred;
}

function updateModelOptions(preferred = {}) {
  const model = VIDEO_MODELS[$("model").value];
  setOptions($("duration"), model.durations.map((seconds) => [seconds, `${seconds} s`]), preferred.duration);
  setOptions($("ratio"), model.ratios.map((ratio) => [ratio, ratio]), preferred.ratio);
}

function generationSettings() {
  return { model: $("model").value, duration: Number($("duration").value), ratio: $("ratio").value };
}

function settingsSummary(entry) {
  return [VIDEO_MODELS[entry.model]?.name, entry.duration && `${entry.duration}s`, entry.ratio].filter(Boolean);
}

const savedSettings = store.read("generation-settings", {});
setOptions($("model"), Object.entries(VIDEO_MODELS).map(([id, model]) => [id, model.name]), savedSettings.model);
updateModelOptions(savedSettings);
$("model").addEventListener("change", () => {
  updateModelOptions(generationSettings());
  store.write("generation-settings", generationSettings());
});
for (const field of ["duration", "ratio"]) {
  $(field).addEventListener("change", () => store.write("generation-settings", generationSettings()));
}

async function requestConnector(route, body) {
  const response = await fetch(`./api/${route}`, body ? {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  } : { cache: "no-store" });
  if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("The local connector is unavailable.");
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The connector request failed.");
  return result;
}

async function refreshConnector() {
  const status = await requestConnector("status");
  $("workspace-mode").textContent = "Firefly connector";
  const snapshot = JSON.stringify(status);
  if (snapshot === connectorSnapshot) return;
  const first = !connector;
  const accountsChanged = first || JSON.stringify(status.accounts) !== JSON.stringify(connector.accounts);
  connector = status;
  connectorSnapshot = snapshot;
  if (first) {
    $("submit-label").textContent = "Generate video";
    $("add-account-label").textContent = "Link account";
    $("account-description").textContent = "Choose the account to try first.";
    $("account-dialog-title").textContent = "Link Firefly account";
    $("account-instructions").textContent = "Use the Adobe window to sign in. Each email has its own browser profile.";
    $("save-account").textContent = "Open Adobe sign-in";
    $("queue-description").textContent = "Track your Firefly generations.";
    $("library-description").textContent = "Finished Firefly videos appear here automatically.";
    $("import-video").hidden = true;
  }
  if (accountsChanged) renderAccounts();
  renderPrompts();
  await renderVideos();
}

function notify(message) {
  $("toast").textContent = message;
  $("toast").classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("visible"), 3200);
}

function icon(name) {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.classList.add("icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(namespace, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

function button(name, label, action) {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "button icon-button";
  element.setAttribute("aria-label", label);
  element.title = label;
  element.append(icon(name));
  element.addEventListener("click", action);
  return element;
}

function emptyState(name, title, detail) {
  const element = document.createElement("div");
  element.className = "empty";
  const heading = document.createElement("strong");
  heading.textContent = title;
  element.append(icon(name), heading);
  if (detail) {
    const description = document.createElement("span");
    description.textContent = detail;
    element.append(description);
  }
  return element;
}

function row(title, detail) {
  const item = document.createElement("div");
  item.className = "entry";
  const text = document.createElement("div");
  text.className = "entry-main";
  const heading = document.createElement("strong");
  heading.textContent = heading.title = title;
  const description = document.createElement("small");
  description.textContent = detail;
  text.append(heading, description);
  item.append(text);
  return item;
}

function renderAccounts() {
  const list = $("account-list");
  const visibleAccounts = connector ? connector.accounts.map((account) => account.email) : accounts;
  if (!visibleAccounts.length) {
    list.replaceChildren(emptyState("users", "No accounts added", "Add the email you use for Firefly."));
    return;
  }
  if (!visibleAccounts.includes(selected)) selected = visibleAccounts[0];
  list.replaceChildren(...visibleAccounts.map((email) => {
    const active = email === selected;
    const item = row(email, active ? "Selected for new prompts" : "Saved account");
    item.classList.toggle("is-active", active);
    const select = button("check", `Select ${email}`, () => {
      if (!store.write("selected", email)) return;
      selected = email;
      renderAccounts();
      list.querySelector('[aria-pressed="true"]')?.focus();
    });
    select.setAttribute("aria-pressed", String(active));
    const remove = button("trash", `Remove ${email}`, () => {
      const updated = accounts.filter((account) => account !== email);
      if (!store.write("accounts", updated)) return;
      accounts = updated;
      if (active) {
        selected = "";
        store.write("selected", selected);
      }
      renderAccounts();
      $("add-account").focus();
      notify("Account label removed.");
    });
    const relink = button("external", `Open Adobe session for ${email}`, async () => {
      try {
        await requestConnector("accounts", { email });
      } catch (error) {
        notify(error.message);
      }
    });
    item.append(select, connector ? relink : remove);
    return item;
  }));
}

function renderPrompts() {
  if (connector) {
    const jobs = [...connector.jobs].reverse();
    $("queue").hidden = !jobs.length;
    const labels = { queued: "Queued", running: "Generating", done: "In library", error: "Needs attention" };
    $("prompt-list").replaceChildren(...jobs.map((job) => row(job.text,
      [labels[job.status], ...settingsSummary(job), job.accountEmail, job.message].filter(Boolean).join(" · "))));
    return;
  }
  $("queue").hidden = !prompts.length;
  $("prompt-list").replaceChildren(...prompts.map((prompt) => {
    const item = row(prompt.text, [...settingsSummary(prompt), prompt.account].filter(Boolean).join(" · "));
    item.append(button("copy", "Copy prompt", async () => {
      try {
        await navigator.clipboard.writeText(prompt.text);
        notify("Prompt copied. Paste it into Firefly.");
      } catch {
        window.prompt("Copy your video prompt", prompt.text);
      }
    }), button("trash", "Remove prompt", () => {
      const updated = prompts.filter((entry) => entry.id !== prompt.id);
      if (!store.write("prompts", updated)) return;
      prompts = updated;
      renderPrompts();
      $("prompt").focus({ preventScroll: true });
      notify("Prompt removed.");
    }));
    return item;
  }));
}

$("focus-prompt").addEventListener("click", () => $("prompt").focus());
$("prompt").addEventListener("input", () => {
  $("prompt").setCustomValidity("");
  $("prompt-count").textContent = `${$("prompt").value.length} / 1200`;
});
$("prompt-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = $("prompt").value.trim();
  if (!text) {
    $("prompt").setCustomValidity("Enter a video prompt.");
    $("prompt").reportValidity();
    return;
  }
  if (connector) {
    $("submit-prompt").disabled = true;
    try {
      const account = connector.accounts.find((item) => item.email === selected)?.id;
      await requestConnector("jobs", { text, ...generationSettings(), account });
      $("prompt").value = "";
      $("prompt-count").textContent = "0 / 1200";
      notify("Generation queued.");
      await refreshConnector();
    } catch (error) {
      notify(error.message);
    } finally {
      $("submit-prompt").disabled = false;
    }
    return;
  }
  const updated = [{ id: crypto.randomUUID(), text, ...generationSettings(), account: selected }, ...prompts];
  if (!store.write("prompts", updated)) return;
  prompts = updated;
  $("prompt").value = "";
  $("prompt-count").textContent = "0 / 1200";
  renderPrompts();
  notify("Prompt added to your queue.");
});

$("add-account").addEventListener("click", () => {
  $("account-form").reset();
  $("account-email").setCustomValidity("");
  $("account-dialog").showModal();
  $("account-email").focus();
});
$("account-email").addEventListener("input", () => $("account-email").setCustomValidity(""));
$("account-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = $("account-email").value.trim().toLowerCase();
  if (connector) {
    $("save-account").disabled = true;
    try {
      await requestConnector("accounts", { email });
      $("account-dialog").close();
      notify("Complete Adobe sign-in in the window that opened.");
      await refreshConnector();
    } catch (error) {
      notify(error.message);
    } finally {
      $("save-account").disabled = false;
    }
    return;
  }
  if (accounts.includes(email)) {
    $("account-email").setCustomValidity("This email is already saved.");
    $("account-email").reportValidity();
    return;
  }
  const updated = [...accounts, email];
  if (!store.write("accounts", updated)) return;
  accounts = updated;
  if (!selected && store.write("selected", email)) selected = email;
  $("account-dialog").close();
  renderAccounts();
  notify("Account label saved.");
});

document.querySelectorAll("[data-close]").forEach((control) => {
  control.addEventListener("click", () => $(control.dataset.close).close());
});

const navNames = { studio: "Studio", accounts: "Accounts", library: "Video library" };
function updateNav() {
  const target = location.hash.slice(1);
  const active = Object.hasOwn(navNames, target) ? target : "studio";
  $("breadcrumb").textContent = navNames[active];
  document.querySelectorAll("[data-nav]").forEach((link) => {
    if (link.dataset.nav === active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}
window.addEventListener("hashchange", updateNav);

let database;
function getDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("ladybug-library", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("videos", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

async function videosTransaction(mode, operation) {
  const db = await getDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("videos", mode);
    const request = operation(transaction.objectStore("videos"));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

function previewVideo(video) {
  videoUrl = URL.createObjectURL(video.file);
  $("video-title").textContent = video.file.name;
  $("video-player").src = videoUrl;
  $("video-download").href = videoUrl;
  $("video-download").download = video.file.name;
  $("video-dialog").showModal();
}

function previewFireflyVideo(job) {
  const source = `./clips/${encodeURIComponent(job.filename)}`;
  $("video-title").textContent = job.text;
  $("video-player").src = source;
  $("video-download").href = source;
  $("video-download").download = job.label;
  $("video-dialog").showModal();
}

$("video-dialog").addEventListener("close", () => {
  $("video-player").pause();
  $("video-player").removeAttribute("src");
  $("video-player").load();
  $("video-download").removeAttribute("href");
  if (videoUrl) URL.revokeObjectURL(videoUrl);
  videoUrl = undefined;
});

async function renderVideos() {
  const list = $("video-list");
  if (connector) {
    const jobs = connector.jobs.filter((job) => job.status === "done").reverse();
    list.replaceChildren(...(jobs.length ? jobs.map((job) => {
      const item = row(job.text, [...settingsSummary(job), job.accountEmail].filter(Boolean).join(" · "));
      item.append(button("play", `Preview ${job.text}`, () => previewFireflyVideo(job)));
      return item;
    }) : [emptyState("film", "No videos yet", "Your finished Firefly generations will appear here.")]));
    return;
  }
  const videos = await videosTransaction("readonly", (library) => library.getAll());
  if (connector) return;
  if (!videos.length) {
    list.replaceChildren(emptyState("film", "No videos yet", "Import a finished clip to start your library."));
    return;
  }
  const ordered = videos.sort((first, second) => second.added - first.added);
  list.replaceChildren(...ordered.map((video) => {
    const size = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(video.file.size / 1024 / 1024);
    const item = row(video.file.name, `${size} MB`);
    item.append(button("play", `Preview ${video.file.name}`, () => previewVideo(video)));
    item.append(button("trash", `Remove ${video.file.name}`, async () => {
      try {
        await videosTransaction("readwrite", (library) => library.delete(video.id));
        await renderVideos();
        $("import-video").focus();
        notify("Video removed from the library.");
      } catch {
        notify("Couldn't remove this video.");
      }
    }));
    return item;
  }));
}

$("import-video").addEventListener("click", () => $("video-files").click());
$("video-files").addEventListener("change", async () => {
  const files = Array.from($("video-files").files);
  $("video-files").value = "";
  $("import-video").disabled = true;
  let saved = 0;
  try {
    for (const file of files) {
      if (!file.type.startsWith("video/") && !/\.(mp4|webm|mov|m4v)$/i.test(file.name)) continue;
      await videosTransaction("readwrite", (library) => library.add({ id: crypto.randomUUID(), added: Date.now(), file }));
      saved++;
    }
    notify(saved ? `Imported ${saved} ${saved === 1 ? "video" : "videos"}.` : "Choose a video file to import.");
  } catch {
    notify(saved ? `Imported ${saved}. The remaining files couldn't be saved.` : "The browser couldn't save this video.");
  } finally {
    $("import-video").disabled = false;
    await renderVideos().catch(() => notify("Couldn't load the video library."));
  }
});

if (!accounts.includes(selected)) selected = "";
renderAccounts();
renderPrompts();
updateNav();
renderVideos().catch(() => {
  $("video-list").replaceChildren(emptyState("film", "Video storage is unavailable", "Try opening this site in a regular browser window."));
});
if (location.hostname === "127.0.0.1" && location.pathname === "/") {
  refreshConnector().then(() => {
    setInterval(() => {
      refreshConnector().catch(() => { $("workspace-mode").textContent = "Connector unavailable"; });
    }, 2000);
  }).catch(() => {});
}

