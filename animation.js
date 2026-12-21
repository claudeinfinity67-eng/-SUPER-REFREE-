const $ = (selector) => document.querySelector(selector);
const setupCard = $("#setup-card");
const loginCard = $("#login-card");
const workspace = $("#admin-workspace");
const apiBaseUrl = window.BRIEFLY_ANIMATION_CONFIG?.apiBaseUrl?.replace(/\/+$/, "") || "";
const adminTokenKey = "briefly-animation-admin-token";
let adminToken = sessionStorage.getItem(adminTokenKey) || "";
const phaseLabels = {
  idle: "À configurer",
  registration: "Inscriptions ouvertes",
  closed: "Inscriptions fermées",
  quiz: "Quiz en cours",
  finished: "Quiz terminé",
};
let savedConfig = null;

async function api(url, options = {}) {
  const headers = { "Content-Type": "application/json", ...options.headers };
  if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
  const response = await fetch(url, {
    ...options,
    headers,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `Erreur ${response.status}`);
  return result;
}

function message(element, text, type = "") {
  element.textContent = text;
  element.dataset.error = String(type === "error");
  element.dataset.success = String(type === "success");
}

function showWorkspace() {
  setupCard.hidden = true;
  loginCard.hidden = true;
  workspace.hidden = false;
}

async function loadGuilds(preferredGuild = "") {
  const data = await api("/api/admin/guilds");
  const select = $("#guild-select");
  select.replaceChildren(new Option("Sélectionnez un serveur", ""));
  data.guilds.forEach((guild) => select.add(new Option(guild.name, guild.id)));
  select.value = preferredGuild;
  if (!select.value && data.guilds.length === 1) select.value = data.guilds[0].id;
  await loadOptions(select.value);
}

async function loadOptions(guildId) {
  for (const select of document.querySelectorAll('select[name="registration"], select[name="rules"], select[name="quiz"], select[name="podium"]')) {
    select.replaceChildren(new Option("Sélectionnez un salon", ""));
  }
  $("#role-select").replaceChildren(new Option("Sélectionnez un rôle", ""));
  if (!guildId) return;
  const options = await api(`/api/admin/options?guildId=${encodeURIComponent(guildId)}`);
  document.querySelectorAll('select[name="registration"], select[name="rules"], select[name="quiz"], select[name="podium"]').forEach((select) => {
    options.channels.forEach((channel) => select.add(new Option(`# ${channel.name}`, channel.id)));
  });
  options.roles.forEach((role) => $("#role-select").add(new Option(role.name, role.id)));
  if (savedConfig?.guildId === guildId) {
    Object.entries(savedConfig.channels || {}).forEach(([key, value]) => {
      const select = document.querySelector(`[name="${key}"]`);
      if (select) select.value = value;
    });
    $("#role-select").value = savedConfig.roleId || "";
  }
}

function updateWorkflow(state) {
  const phase = state.phase || "idle";
  $("#phase-pill").textContent = phaseLabels[phase] || phase;
  $("#phase-pill").dataset.phase = phase;
  $("#player-count").textContent = state.registered ?? state.players ?? 0;
  $("#completed-count").textContent = state.completed ?? 0;
  const enabled = {
    registrations: phase === "idle" || phase === "finished" || (phase === "closed" && (state.registered ?? state.players ?? 0) === 0),
    "close-registrations": phase === "registration",
    launch: phase === "closed" && (state.registered ?? state.players ?? 0) > 0,
    end: phase === "quiz",
  };
  document.querySelectorAll("[data-action]").forEach((button) => {
    button.disabled = !state.hasConfiguration || !enabled[button.dataset.action];
  });
}

async function refreshOverview() {
  const state = await api("/api/admin/overview");
  updateWorkflow(state);
}

async function initialLoad() {
  const status = await api("/api/status");
  $("#connection-state").textContent = status.configured ? "Bot configuré" : "Configuration requise";
  if (!status.configured) {
    setupCard.hidden = false;
    $("#setup-title").textContent = "Connecter vos services";
    return;
  }
  if (!status.loggedIn) {
    loginCard.hidden = false;
    return;
  }
  showWorkspace();
  try {
    savedConfig = await api("/api/admin/config");
  } catch (error) {
    message($("#config-notice"), error.message, "error");
  }
  const baseUrl = $("#config-form").elements.baseUrl;
  baseUrl.value = savedConfig?.baseUrl || new URL(".", window.location.href).href.replace(/\/$/, "");
  await loadGuilds(savedConfig?.guildId || "");
  if (savedConfig?.guildId) {
    for (const key of ["registration", "rules", "quiz", "podium"]) {
      const select = document.querySelector(`[name="${key}"]`);
      select.value = savedConfig.channels?.[key] || "";
    }
    $("#role-select").value = savedConfig.roleId || "";
  }
  await refreshOverview();
}

$("#setup-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button");
  button.disabled = true;
  message($("#setup-notice"), "Connexion au bot Discord et enregistrement sécurisé…");
  try {
    const result = await api("/api/setup", {
      method: "POST",
      body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget))),
    });
    adminToken = result.token;
    sessionStorage.setItem(adminTokenKey, adminToken);
    event.currentTarget.reset();
    await initialLoad();
  } catch (error) {
    message($("#setup-notice"), error.message, "error");
  } finally {
    button.disabled = false;
  }
});

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button");
  button.disabled = true;
  try {
    const result = await api("/api/login", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget))) });
    adminToken = result.token;
    sessionStorage.setItem(adminTokenKey, adminToken);
    await initialLoad();
  } catch (error) {
    message($("#login-notice"), error.message, "error");
  } finally {
    button.disabled = false;
  }
});

$("#guild-select").addEventListener("change", async (event) => {
  try {
    await loadOptions(event.target.value);
  } catch (error) {
    message($("#config-notice"), error.message, "error");
  }
});

$("#config-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form));
  const body = {
    guildId: values.guildId,
    channels: Object.fromEntries(["registration", "rules", "quiz", "podium"].map((key) => [key, values[key]])),
    roleId: values.roleId,
    baseUrl: values.baseUrl,
  };
  try {
    await api("/api/admin/config", { method: "POST", body: JSON.stringify(body) });
    savedConfig = body;
    message($("#config-notice"), "Configuration enregistrée.", "success");
    await refreshOverview();
  } catch (error) {
    message($("#config-notice"), error.message, "error");
  }
});

$("#logout-button").addEventListener("click", async () => {
  await api("/api/logout", { method: "POST", body: "{}" });
  adminToken = "";
  sessionStorage.removeItem(adminTokenKey);
  window.location.reload();
});

document.querySelectorAll("[data-action]").forEach((button) => {
  button.addEventListener("click", async () => {
    const action = button.dataset.action;
    const prompts = {
      registrations: "Ouvrir les inscriptions pour un nouveau quiz ?",
      "close-registrations": "Fermer les inscriptions maintenant ?",
      launch: "Lancer le quiz ? Les rôles seront attribués, les questions générées et les codes envoyés en privé.",
      end: "Clôturer le quiz et publier le podium ?",
    };
    if (!window.confirm(prompts[action])) return;
    button.disabled = true;
    message($("#workflow-notice"), action === "launch" ? "Génération des questions et lancement… Cela peut prendre quelques instants." : "Action en cours…");
    try {
      const result = await api(`/api/admin/${action}`, { method: "POST", body: "{}" });
      const note = action === "launch" && result.dmFailures?.length
        ? `Quiz lancé. Message privé impossible pour : ${result.dmFailures.join(", ")}. Vérifiez leurs paramètres Discord.`
        : "Étape effectuée sur Discord.";
      message($("#workflow-notice"), note, action === "launch" && result.dmFailures?.length ? "error" : "success");
      await refreshOverview();
    } catch (error) {
      message($("#workflow-notice"), error.message, "error");
      await refreshOverview().catch(() => {});
    }
  });
});

initialLoad().catch((error) => {
  $("#connection-state").textContent = "Erreur de connexion";
  if (!setupCard.hidden) message($("#setup-notice"), error.message, "error");
  else if (!loginCard.hidden) message($("#login-notice"), error.message, "error");
  else message($("#config-notice"), error.message, "error");
});
window.setInterval(() => {
  if (!workspace.hidden) {
    refreshOverview().catch((error) => message($("#workflow-notice"), error.message, "error"));
  }
}, 5000);
