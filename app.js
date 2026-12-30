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
const hosted = location.origin === "https://tweenware.github.io" &&
  ["/ladybug-api/", "/ladybug-api/index.html"].includes(location.pathname);
const nativeBridge = hosted && window.ladybugNative;
const nativeCalls = new Map();
if (nativeBridge) {
  nativeBridge.onmessage = (event) => {
    const { id, result, error } = JSON.parse(event.data);
    const request = nativeCalls.get(id);
    if (!request) return;
    nativeCalls.delete(id);
    clearTimeout(request.timer);
    if (error) request.reject(new Error(error));
    else request.resolve(result);
  };
}
const loopback = "http://127.0.0.1:8794";
let hostedToken = hosted ? store.read("hosted-token", "") : "";
let pairingCode = "";
let pairingWindow;
let pollTimer;
let referenceMode = "frames";
let frameSettings;
let fileTarget;
const referenceFiles = new Map();
const imageTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
const imageLimit = 10 * 1024 * 1024;
const settingsKey = "generation-settings-v2";
const defaultSettings = { model: "gemini-omni-1-1", duration: 10, ratio: "16:9" };

function setOptions(select, options, preferred) {
  select.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
  if (options.some(([value]) => String(value) === String(preferred))) select.value = preferred;
}

function updateModelOptions(preferred = {}) {
  const model = VIDEO_MODELS[$("model").value];
  const referenceSettings = referenceMode === "images" ? model.references : undefined;
  const durations = referenceSettings?.duration ? [referenceSettings.duration] : model.durations;
  const ratios = referenceSettings?.ratio ? [referenceSettings.ratio] : model.ratios;
  setOptions($("duration"), durations.map((seconds) => [seconds, `${seconds} s`]), preferred.duration);
  setOptions($("ratio"), ratios.map((ratio) => [ratio, ratio]), preferred.ratio);
  $("duration").disabled = Boolean(referenceSettings?.duration);
  $("ratio").disabled = Boolean(referenceSettings?.ratio);
  $("model-note").textContent = referenceSettings?.duration && referenceSettings?.ratio
    ? `720p output · References use ${referenceSettings.duration} seconds at ${referenceSettings.ratio}.`
    : "720p output · Model access depends on your Adobe plan.";
}

function generationSettings() {
  return { model: $("model").value, duration: Number($("duration").value), ratio: $("ratio").value, resolution: "720p" };
}

function settingsSummary(entry) {
  const resolution = entry.width && entry.height ? `${entry.width} × ${entry.height}` : entry.resolution;
  return [VIDEO_MODELS[entry.model]?.name, entry.duration && `${entry.duration}s`, entry.ratio, resolution].filter(Boolean);
}

function imageCountLabel(count) {
  if (count) return `${count} ${count === 1 ? "image" : "images"}`;
  return "";
}

const savedSettings = { ...defaultSettings, ...store.read(settingsKey, {}) };
setOptions($("model"), Object.entries(VIDEO_MODELS).map(([id, model]) => [id, model.name]), savedSettings.model);
updateModelOptions(savedSettings);
$("model").addEventListener("change", () => {
  const previous = frameSettings || generationSettings();
  referenceMode = "frames";
  frameSettings = undefined;
  updateModelOptions(previous);
  store.write(settingsKey, generationSettings());
  renderReferences();
});
for (const field of ["duration", "ratio"]) {
  $(field).addEventListener("change", () => store.write(settingsKey, generationSettings()));
}

function visibleSlots() {
  const model = VIDEO_MODELS[$("model").value];
  return referenceMode === "images"
    ? Array.from({ length: model.references.limit }, (_, index) => `reference-${index + 1}`)
    : model.frames;
}

function slotLabel(slot) {
  if (slot === "first") return "First frame";
  if (slot === "last") return "Last frame";
  return `Reference ${slot.split("-")[1]}`;
}

function clearReference(slot) {
  const old = referenceFiles.get(slot);
  if (old) URL.revokeObjectURL(old.url);
  referenceFiles.delete(slot);
}

function setReference(slot, file) {
  clearReference(slot);
  referenceFiles.set(slot, { file, url: URL.createObjectURL(file) });
}

function addImages(files, target) {
  const slots = visibleSlots();
  const candidates = target ? [target, ...slots.filter((slot) => slot !== target && !referenceFiles.has(slot))]
    : slots.filter((slot) => !referenceFiles.has(slot));
  let count = 0;
  let error = "";
  for (const file of files) {
    if (!imageTypes.has(file.type) || !file.size || file.size > imageLimit) {
      error = "Use a PNG, JPG, or WebP image up to 10 MB.";
      continue;
    }
    if (!candidates[count]) {
      error = "All image slots are filled. Select a slot to replace its image.";
      break;
    }
    setReference(candidates[count], file);
    count++;
  }
  if (count) {
    renderReferences();
    if (target) $("reference-slots").querySelector(`[data-slot="${target}"]`)?.focus();
  }
  if (error) notify(error);
}

function renderReferences() {
  const supportsImages = Boolean(VIDEO_MODELS[$("model").value].references);
  $("reference-modes").hidden = !supportsImages;
  $("frames-mode").setAttribute("aria-pressed", String(referenceMode === "frames"));
  $("images-mode").setAttribute("aria-pressed", String(referenceMode === "images"));
  $("reference-slots").replaceChildren(...visibleSlots().map((slot) => {
    const wrapper = document.createElement("div");
    wrapper.className = "reference-slot";
    const tile = document.createElement("button");
    const current = referenceFiles.get(slot);
    const label = slotLabel(slot);
    tile.type = "button";
    tile.className = "reference-add";
    tile.dataset.slot = slot;
    tile.setAttribute("aria-label", `${current ? "Replace" : "Add"} ${label.toLowerCase()}`);
    tile.setAttribute("aria-describedby", "reference-hint");
    if (current) {
      const thumbnail = document.createElement("img");
      thumbnail.src = current.url;
      thumbnail.alt = "";
      tile.classList.add("has-image");
      tile.title = current.file.name;
      tile.append(thumbnail);
    } else tile.append(icon("image"));
    const text = document.createElement("span");
    text.textContent = label;
    tile.append(text);
    tile.addEventListener("click", () => {
      fileTarget = slot;
      $("reference-files").multiple = referenceMode === "images";
      $("reference-files").click();
    });
    tile.addEventListener("dragover", (event) => {
      event.preventDefault();
      tile.classList.add("drop-target");
    });
    tile.addEventListener("dragleave", () => tile.classList.remove("drop-target"));
    tile.addEventListener("drop", (event) => {
      event.preventDefault();
      tile.classList.remove("drop-target");
      addImages(event.dataTransfer.files, slot);
    });
    wrapper.append(tile);
    if (current) {
      const remove = button("close", `Remove ${label.toLowerCase()}`, () => {
        clearReference(slot);
        renderReferences();
        $("reference-slots").querySelector(`[data-slot="${slot}"]`)?.focus();
      });
      remove.classList.add("reference-remove");
      wrapper.append(remove);
    }
    return wrapper;
  }));
}

function chooseReferenceMode(mode) {
  if (referenceMode === mode) return;
  if (mode === "images") frameSettings = generationSettings();
  referenceMode = mode;
  updateModelOptions(frameSettings);
  if (mode === "frames") frameSettings = undefined;
  renderReferences();
}

$("frames-mode").addEventListener("click", () => chooseReferenceMode("frames"));
$("images-mode").addEventListener("click", () => chooseReferenceMode("images"));
$("reference-files").addEventListener("change", () => {
  addImages($("reference-files").files, fileTarget);
  $("reference-files").value = "";
});
$("prompt-form").addEventListener("paste", (event) => {
  const files = [...(event.clipboardData?.files || [])].filter((file) => file.type.startsWith("image/"));
  if (!files.length) return;
  event.preventDefault();
  addImages(files, event.target.closest("[data-slot]")?.dataset.slot);
});

function currentImages() {
  return visibleSlots().flatMap((slot) => referenceFiles.has(slot) ? [{ slot, file: referenceFiles.get(slot).file }] : []);
}

async function encodeImages(images) {
  return Promise.all(images.map(({ slot, file }) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ slot, type: file.type, bytes: reader.result.split(",")[1] });
    reader.onerror = () => reject(new Error("Couldn't read an attached image."));
    reader.readAsDataURL(file);
  })));
}

async function stageNativeImages(images) {
  const staged = [];
  for (const { slot, file } of images) {
    const uploadId = crypto.randomUUID();
    for (let offset = 0; offset < file.size; offset += 49152) {
      const chunk = new Uint8Array(await file.slice(offset, offset + 49152).arrayBuffer());
      await requestConnector("stage-image", { uploadId, offset, type: file.type, bytes: btoa(String.fromCharCode(...chunk)) });
    }
    staged.push({ slot, uploadId, type: file.type });
  }
  return staged;
}

renderReferences();

function connectorFetch(resource, body) {
  const headers = new Headers();
  if (body) headers.set("Content-Type", "application/json");
  if (hostedToken && resource !== "api/pair") headers.set("Authorization", `Bearer ${hostedToken}`);
  const options = { cache: "no-store", headers, credentials: "omit" };
  if (hosted) {
    options.targetAddressSpace = "loopback";
    options.referrerPolicy = "no-referrer";
    options.redirect = "error";
  }
  if (body) Object.assign(options, { method: "POST", body: JSON.stringify(body) });
  return fetch(hosted ? `${loopback}/${resource}` : `./${resource}`, options);
}

async function requestConnector(route, body) {
  if (nativeBridge) {
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      const timer = setTimeout(() => {
        nativeCalls.delete(id);
        reject(new Error("The phone connector did not respond."));
      }, 15000);
      nativeCalls.set(id, { resolve, reject, timer });
      nativeBridge.postMessage(JSON.stringify({ id, route, body }));
    });
  }
  const response = await connectorFetch(`api/${route}`, body);
  if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("The local connector is unavailable.");
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || "The connector request failed.");
    error.status = response.status;
    throw error;
  }
  return result;
}

function showConnection(message) {
  if (!hosted || nativeBridge) return;
  $("connect-firefly").hidden = false;
  $("ladybug-sign-out").hidden = true;
  $("connect-label").textContent = pairingCode ? "Finish connection" : "Connect Firefly";
  $("connection-guide").hidden = false;
  if (message) $("connection-help").textContent = message;
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    refreshConnector().catch((error) => {
      $("workspace-mode").textContent = "Connector offline";
      if (hosted && !nativeBridge) {
        if (error.status === 401) {
          hostedToken = "";
          store.write("hosted-token", "");
        }
        clearInterval(pollTimer);
        pollTimer = undefined;
        showConnection("Start the Ladybug connector, then reconnect Firefly.");
      }
    });
  }, 2000);
}

async function finishPairing() {
  $("connect-firefly").disabled = true;
  try {
    if (pairingCode) {
      const result = await requestConnector("pair", { code: pairingCode });
      hostedToken = result.token;
      store.write("hosted-token", hostedToken);
      pairingCode = "";
    }
    await refreshConnector();
    startPolling();
  } catch (error) {
    if (error.status === 401) {
      pairingCode = "";
      hostedToken = "";
      store.write("hosted-token", "");
    }
    showConnection(error.status === 401
      ? "This connection expired. Select Connect Firefly to pair again."
      : "Start the connector and allow this site to reach it when your browser asks. Then try again.");
  } finally {
    $("connect-firefly").disabled = false;
  }
}

function connectFirefly() {
  if (pairingCode || hostedToken) {
    void finishPairing();
    return;
  }
  if (pairingWindow && !pairingWindow.closed) {
    pairingWindow.focus();
    return;
  }
  pairingWindow = window.open(`${loopback}/connect`, "ladybug-connector", "popup,width=480,height=520");
  if (!pairingWindow) {
    location.assign(`${loopback}/connect`);
    return;
  }
  showConnection("Create or sign in to your Ladybug account in the connector window.");
}

async function mayReconnect() {
  for (const name of ["loopback-network", "local-network", "local-network-access"]) {
    try {
      return (await navigator.permissions.query({ name })).state === "granted";
    } catch {
      // Older browsers expose the permission under a different name.
    }
  }
  return false;
}

async function refreshConnector() {
  const status = await requestConnector("status");
  $("workspace-mode").textContent = hosted && status.owner ? `Signed in as ${status.owner}` : "Firefly connector";
  $("connection-guide").hidden = true;
  $("connect-firefly").hidden = true;
  $("ladybug-sign-out").hidden = !hosted;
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
    $("account-instructions").textContent = "Enter your Adobe email once. Finish signing in in the Adobe window.";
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

function openGeneratorButton(accountId, labelled = false) {
  const control = button("film", "Open Firefly generator", async () => {
    control.disabled = true;
    try {
      await requestConnector("generator", { account: accountId });
      notify("Firefly is open in the linked account’s browser window.");
    } catch (error) {
      notify(error.message);
    } finally {
      control.disabled = false;
    }
  });
  if (labelled) {
    const label = document.createElement("span");
    label.textContent = "Open generator";
    control.append(label);
  }
  return control;
}

function renderAccounts() {
  const list = $("account-list");
  const visibleAccounts = connector ? connector.accounts.map((account) => account.email) : accounts;
  if (!visibleAccounts.length) {
    list.replaceChildren(emptyState("users", "No accounts added", hosted && !connector
      ? "Connect Firefly to link your Adobe accounts." : "Add the email you use for Firefly."));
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
    const relink = button("external", `Sign in to Adobe for ${email}`, async () => {
      relink.disabled = true;
      try {
        await requestConnector("accounts", { email });
        notify("Adobe sign-in is open in the account’s browser window.");
      } catch (error) {
        notify(error.message);
      } finally {
        relink.disabled = false;
      }
    });
    const signInLabel = document.createElement("span");
    signInLabel.textContent = "Sign in";
    relink.append(signInLabel);
    item.append(select, connector ? relink : remove);
    const profile = !nativeBridge && connector?.accounts.find((account) => account.email === email);
    if (profile) item.append(openGeneratorButton(profile.id));
    return item;
  }));
}

function renderPrompts() {
  if (connector) {
    const jobs = [...connector.jobs].reverse();
    $("queue").hidden = !jobs.length;
    const labels = { queued: "Queued", running: "Generating", done: "In library", error: "Needs attention" };
    $("prompt-list").replaceChildren(...jobs.map((job) => {
      const item = row(job.text,
        [labels[job.status], ...settingsSummary(job), imageCountLabel(job.images?.length), job.accountEmail, job.message].filter(Boolean).join(" · "));
      if (!nativeBridge && job.status === "error") {
        const profile = connector.accounts.find((account) => account.email === job.accountEmail);
        if (profile) item.append(openGeneratorButton(profile.id, true));
      }
      return item;
    }));
    return;
  }
  $("queue").hidden = !prompts.length;
  $("prompt-list").replaceChildren(...prompts.map((prompt) => {
    const item = row(prompt.text, [...settingsSummary(prompt), imageCountLabel(prompt.imageCount), prompt.account].filter(Boolean).join(" · "));
    if (prompt.imageCount) item.append(button("image", "Restore prompt and images", async () => {
      try {
        const saved = await libraryTransaction("readonly", (entries) => entries.get(prompt.id), "references");
        if (!saved) throw new Error("The saved images are unavailable.");
        $("model").value = prompt.model;
        referenceMode = prompt.referenceMode;
        frameSettings = undefined;
        updateModelOptions(prompt);
        for (const slot of visibleSlots()) clearReference(slot);
        for (const image of saved.images) setReference(image.slot, image.file);
        $("prompt").value = prompt.text;
        $("prompt").dispatchEvent(new Event("input"));
        renderReferences();
        $("prompt").focus();
      } catch (error) {
        notify(error.message);
      }
    }));
    item.append(button("copy", "Copy prompt", async () => {
      try {
        await navigator.clipboard.writeText(prompt.text);
        notify("Prompt copied. Paste it into Firefly.");
      } catch {
        window.prompt("Copy your video prompt", prompt.text);
      }
    }), button("trash", "Remove prompt", async () => {
      const updated = prompts.filter((entry) => entry.id !== prompt.id);
      if (!store.write("prompts", updated)) return;
      prompts = updated;
      if (prompt.imageCount) await libraryTransaction("readwrite", (entries) => entries.delete(prompt.id), "references").catch(() => {});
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
  if (hosted && !nativeBridge && (!connector || !$("connection-guide").hidden)) {
    connectFirefly();
    return;
  }
  if (connector) {
    $("submit-prompt").disabled = true;
    try {
      const account = connector.accounts.find((item) => item.email === selected)?.id;
      const files = currentImages();
      const images = nativeBridge ? await stageNativeImages(files) : await encodeImages(files);
      await requestConnector("jobs", { text, ...generationSettings(), account, images });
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
  const images = currentImages();
  const entry = { id: crypto.randomUUID(), text, ...generationSettings(), account: selected, referenceMode, imageCount: images.length };
  $("submit-prompt").disabled = true;
  try {
    if (images.length) await libraryTransaction("readwrite", (entries) => entries.add({ id: entry.id, images }), "references");
    const updated = [entry, ...prompts];
    if (!store.write("prompts", updated)) {
      if (images.length) await libraryTransaction("readwrite", (entries) => entries.delete(entry.id), "references");
      return;
    }
    prompts = updated;
    $("prompt").value = "";
    $("prompt-count").textContent = "0 / 1200";
    renderPrompts();
    notify("Prompt added to your queue.");
  } catch {
    notify("Couldn't save the images in this browser.");
  } finally {
    $("submit-prompt").disabled = false;
  }
});

$("add-account").addEventListener("click", () => {
  if (hosted && !nativeBridge && (!connector || !$("connection-guide").hidden)) {
    connectFirefly();
    return;
  }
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
      notify("Adobe sign-in is open. If it’s behind this tab, select Sign in next to your account.");
      await refreshConnector();
    } catch (error) {
      notify(error.message);
      await refreshConnector().catch(() => {});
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
    const request = indexedDB.open("ladybug-library", 2);
    request.onupgradeneeded = (event) => {
      if (event.oldVersion < 1) request.result.createObjectStore("videos", { keyPath: "id" });
      request.result.createObjectStore("references", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

async function libraryTransaction(mode, operation, collection = "videos") {
  const db = await getDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(collection, mode);
    const request = operation(transaction.objectStore(collection));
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

async function previewFireflyVideo(job) {
  if (nativeBridge) {
    try { await requestConnector("preview", { id: job.id }); }
    catch (error) { notify(error.message); }
    return;
  }
  const resource = `clips/${encodeURIComponent(job.filename)}`;
  let source = `./${resource}`;
  if (hosted) {
    try {
      const response = await connectorFetch(resource);
      if (!response.ok) throw new Error("Video unavailable");
      const blob = await response.blob();
      if ($("video-dialog").open) return;
      videoUrl = URL.createObjectURL(blob);
      source = videoUrl;
    } catch {
      notify("Couldn't open this video. Check the Firefly connection.");
      return;
    }
  }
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
  if (hosted) {
    list.replaceChildren(emptyState("film", "No videos yet", "Finished Firefly generations appear here after you connect."));
    return;
  }
  const videos = await libraryTransaction("readonly", (library) => library.getAll());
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
        await libraryTransaction("readwrite", (library) => library.delete(video.id));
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
      await libraryTransaction("readwrite", (library) => library.add({ id: crypto.randomUUID(), added: Date.now(), file }));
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
if (nativeBridge) {
  $("open-firefly").hidden = true;
  $("import-video").hidden = true;
  $("submit-label").textContent = "Generate video";
  $("add-account-label").textContent = "Link account";
  $("ladybug-sign-out").addEventListener("click", async () => {
    try { await requestConnector("sign-out", {}); }
    catch (error) { notify(error.message); }
  });
  refreshConnector().then(startPolling).catch((error) => notify(error.message));
} else if (hosted) {
  $("open-firefly").hidden = true;
  $("import-video").hidden = true;
  $("workspace-mode").textContent = "Connector offline";
  $("submit-label").textContent = "Generate video";
  $("add-account-label").textContent = "Link account";
  $("library-description").textContent = "Finished Firefly videos appear here automatically.";
  const code = new URLSearchParams(location.hash.slice(1)).get("connect");
  if (code && /^[0-9a-f]{64}$/.test(code)) {
    pairingCode = code;
    history.replaceState(null, "", location.pathname + location.search);
  }
  showConnection(pairingCode ? "Finish connecting to the Ladybug connector on this computer." : "");
  $("connect-firefly").addEventListener("click", connectFirefly);
  $("ladybug-sign-out").addEventListener("click", async () => {
    try {
      await requestConnector("sign-out", {});
    } catch (error) {
      notify(error.message);
      return;
    }
    clearInterval(pollTimer);
    pollTimer = undefined;
    hostedToken = "";
    store.write("hosted-token", "");
    connector = null;
    connectorSnapshot = "";
    $("workspace-mode").textContent = "Signed out";
    $("queue-description").textContent = "Your saved drafts.";
    showConnection("Sign in to your Ladybug account to connect Firefly again.");
    renderAccounts();
    renderPrompts();
    await renderVideos();
  });
  window.addEventListener("message", (event) => {
    if (event.origin !== loopback || !pairingWindow || event.source !== pairingWindow ||
      event.data?.type !== "ladybug-pair" || !/^[0-9a-f]{64}$/.test(event.data.code)) return;
    pairingCode = event.data.code;
    showConnection("Your browser may ask for permission to connect to Ladybug.");
    void finishPairing();
  });
  if (hostedToken && !pairingCode) {
    void mayReconnect().then((granted) => {
      if (granted) void finishPairing();
    });
  }
}

