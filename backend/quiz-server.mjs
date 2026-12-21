import { createServer } from "node:http";
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { mkdir, readFile, rename, writeFile, chmod } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  Events,
  GatewayIntentBits,
  PermissionsBitField,
} from "discord.js";
import {
  createPlayerCode,
  createSessionId,
  parseGeneratedQuestions,
  publicQuestions,
  scoreAnswers,
  yesterdayInParis,
} from "./quiz.mjs";

const scrypt = promisify(scryptCallback);
const root = path.dirname(fileURLToPath(import.meta.url));
const websiteRoot = path.resolve(root, "..");
const dataRoot = path.resolve(process.env.QUIZ_DATA_DIR || path.join(root, "data"));
const secretsPath = path.join(dataRoot, "secrets.json");
const settingsPath = path.join(dataRoot, "settings.json");
const statePath = path.join(dataRoot, "quiz-state.json");
const sessions = new Map();
const loginAttempts = new Map();
const playerAttempts = new Map();
let secrets = null;
let settings = null;
let quiz = null;
let discord = null;
let bootstrapCode = null;

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function writePrivateJson(file, value) {
  await mkdir(dataRoot, { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await chmod(temporary, 0o600);
  await rename(temporary, file);
  await chmod(file, 0o600);
}

async function persistQuiz() {
  await writePrivateJson(statePath, quiz);
}

async function loadDiscord(token) {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  let timeout;
  try {
    const ready = new Promise((resolve, reject) => {
      client.once(Events.ClientReady, resolve);
      client.once(Events.Error, reject);
      timeout = setTimeout(() => reject(new Error("Le bot Discord n’a pas terminé sa connexion à temps.")), 20_000);
    });
    await client.login(token);
    await ready;
    return client;
  } catch (error) {
    await client.destroy();
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function isAdmin(request) {
  const token = request.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  const session = token && sessions.get(token);
  if (!session) return false;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function rateLimit(store, key, limit, periodMs) {
  const now = Date.now();
  const entry = store.get(key);
  if (!entry || entry.startedAt + periodMs <= now) {
    store.set(key, { startedAt: now, count: 1 });
    return;
  }
  if (entry.count >= limit) {
    throw Object.assign(new Error("Trop de tentatives. Réessayez dans quelques minutes."), { status: 429 });
  }
  entry.count += 1;
}

function makeSessionToken() {
  const token = randomBytes(32).toString("hex");
  sessions.set(token, { expiresAt: Date.now() + 8 * 60 * 60 * 1000 });
  return token;
}

function allowedOrigins(request) {
  const origins = new Set([`http://${request.headers.host}`, `https://${request.headers.host}`]);
  for (const configuredOrigin of (process.env.WEB_ORIGINS || "").split(",").map((origin) => origin.trim()).filter(Boolean)) {
    let url;
    try {
      url = new URL(configuredOrigin);
    } catch {
      throw new Error("WEB_ORIGINS contient une origine invalide.");
    }
    if (!["http:", "https:"].includes(url.protocol) || url.origin !== configuredOrigin || url.pathname !== "/") {
      throw new Error("WEB_ORIGINS accepte uniquement des origines HTTPS exactes, sans chemin.");
    }
    origins.add(url.origin);
  }
  return origins;
}

function applyCors(request, response) {
  const origin = request.headers.origin;
  if (!origin) return;
  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    throw Object.assign(new Error("Origine de requête refusée."), { status: 403 });
  }
  if (!allowedOrigins(request).has(parsedOrigin.origin)) {
    throw Object.assign(new Error("Origine de requête refusée."), { status: 403 });
  }
  response.setHeader("Access-Control-Allow-Origin", parsedOrigin.origin);
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  response.setHeader("Access-Control-Max-Age", "600");
  response.setHeader("Vary", "Origin");
}

async function jsonBody(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 32_000) throw Object.assign(new Error("Requête trop volumineuse."), { status: 413 });
  }
  try {
    return JSON.parse(body || "{}");
  } catch {
    throw Object.assign(new Error("Corps JSON invalide."), { status: 400 });
  }
}

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  response.end(JSON.stringify(value));
}

function requireAdmin(request) {
  if (!isAdmin(request)) throw Object.assign(new Error("Connectez-vous au panel admin."), { status: 401 });
}

function attachDiscordHandlers(client) {
  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isButton() || interaction.customId !== "briefly:join") return;
    if (
      !quiz
      || quiz.phase !== "registration"
      || quiz.closingRegistrations
      || interaction.guildId !== quiz.config?.guildId
      || interaction.message.id !== quiz.registrationMessageId
      || quiz.players.has(interaction.user.id)
    ) {
      await interaction.reply({
        content: quiz?.players.has(interaction.user.id) ? "Vous êtes déjà inscrit·e." : "Les inscriptions sont fermées.",
        ephemeral: true,
      }).catch(() => {});
      return;
    }
    quiz.players.set(interaction.user.id, {
      id: interaction.user.id,
      name: interaction.member?.displayName || interaction.user.globalName || interaction.user.username,
      completed: false,
    });
    try {
      await persistQuiz();
      await interaction.reply({ content: "Inscription confirmée ! Gardez un œil sur vos messages privés pour recevoir votre code.", ephemeral: true });
    } catch (error) {
      quiz.players.delete(interaction.user.id);
      console.error("Échec de l’inscription Discord :", error);
      await interaction.reply({ content: "Impossible d’enregistrer votre inscription. Réessayez dans un instant.", ephemeral: true }).catch(() => {});
    }
  });
}

function requireConfigured() {
  if (!settings || !discord?.isReady()) {
    throw Object.assign(new Error("Terminez la configuration Discord dans le panel admin."), { status: 409 });
  }
  if (!settings.guildId) throw Object.assign(new Error("Sélectionnez un serveur Discord."), { status: 409 });
}

async function guildAndTextChannel(channelId, guildId = settings.guildId) {
  const guild = await discord.guilds.fetch(guildId);
  const channel = await guild.channels.fetch(channelId);
  if (!channel?.isTextBased() || !channel.send) {
    throw new Error("Un salon configuré est introuvable ou ne peut pas recevoir de messages.");
  }
  return { guild, channel };
}

async function channelOptions(guildId) {
  const guild = await discord.guilds.fetch(guildId);
  const channels = await guild.channels.fetch();
  const roles = await guild.roles.fetch();
  return {
    guild: { id: guild.id, name: guild.name },
    channels: [...channels.values()]
      .filter((channel) => channel?.isTextBased() && channel.send)
      .map((channel) => ({ id: channel.id, name: channel.name }))
      .sort((left, right) => left.name.localeCompare(right.name, "fr")),
    roles: [...roles.values()]
      .filter((role) => role && role.id !== guild.id && !role.managed)
      .map((role) => ({ id: role.id, name: role.name, position: role.position }))
      .sort((left, right) => right.position - left.position),
  };
}

async function passwordMatches(password) {
  if (typeof password !== "string" || password.length > 256) return false;
  const actual = await scrypt(password, secrets.passwordSalt, 64);
  return timingSafeEqual(actual, Buffer.from(secrets.passwordHash, "hex"));
}

async function saveConfiguration(body) {
  const { guildId, channels, roleId, baseUrl } = body;
  if (
    typeof guildId !== "string"
    || !channels
    || !["registration", "rules", "quiz", "podium"].every((key) => typeof channels[key] === "string")
    || typeof roleId !== "string"
    || typeof baseUrl !== "string"
  ) {
    throw Object.assign(new Error("Sélectionnez le serveur, les quatre salons, le rôle et l’URL du site."), { status: 400 });
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(baseUrl);
  } catch {
    throw Object.assign(new Error("Saisissez une URL publique valide."), { status: 400 });
  }
  if (
    !["https:", "http:"].includes(parsedUrl.protocol)
    || (parsedUrl.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(parsedUrl.hostname))
    || parsedUrl.username
    || parsedUrl.password
  ) {
    throw Object.assign(new Error("L’URL du site doit être HTTPS (sauf en local)."), { status: 400 });
  }
  const guild = await discord.guilds.fetch(guildId).catch(() => null);
  if (!guild) throw Object.assign(new Error("Serveur Discord introuvable pour ce bot."), { status: 400 });
  const options = await channelOptions(guildId);
  const validChannels = new Set(options.channels.map(({ id }) => id));
  if (Object.values(channels).some((channelId) => !validChannels.has(channelId))) {
    throw Object.assign(new Error("Choisissez des salons texte du serveur sélectionné."), { status: 400 });
  }
  const role = await guild.roles.fetch(roleId).catch(() => null);
  const botMember = await guild.members.fetchMe();
  if (
    !role
    || role.managed
    || !botMember.permissions.has(PermissionsBitField.Flags.ManageRoles)
    || role.position >= botMember.roles.highest.position
  ) {
    throw Object.assign(
      new Error("Le bot doit avoir la permission Gérer les rôles et un rôle supérieur au rôle de quiz."),
      { status: 400 },
    );
  }
  const updatedSettings = { guildId, channels, roleId, baseUrl: parsedUrl.href.replace(/\/$/, "") };
  await writePrivateJson(settingsPath, updatedSettings);
  settings = updatedSettings;
}

async function generateQuestions() {
  const date = yesterdayInParis();
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    signal: AbortSignal.timeout(90_000),
    headers: {
      Authorization: `Bearer ${secrets.aiApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4.1-mini",
      tools: [{ type: "web_search" }],
      input: [
        {
          role: "system",
          content: "Tu crées des quiz d'actualité factuels en français. Recherche sur le Web des événements réels, vérifiables et importants. N'invente jamais une actualité. Les questions doivent être autonomes, neutres et répondre à une seule bonne réponse. Privilégie la politique, l'international, l'économie, la société, les sciences et le sport.",
        },
        {
          role: "user",
          content: `Génère exactement 5 questions à choix multiples sur l'actualité du ${date} (veille en Europe/Paris). Utilise des sources d'actualité publiées ce jour-là. Quatre réponses concises par question, une seule correcte. Retourne uniquement l'objet JSON conforme au schéma demandé.`,
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "quiz_questions",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["questions"],
            properties: {
              questions: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["question", "choices", "answer_index"],
                  properties: {
                    question: { type: "string" },
                    choices: { type: "array", minItems: 4, maxItems: 4, items: { type: "string" } },
                    answer_index: { type: "integer", minimum: 0, maximum: 3 },
                  },
                },
              },
            },
          },
        },
      },
    }),
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error?.message || `L’API IA a répondu avec le statut ${response.status}.`);
  }
  return parseGeneratedQuestions(data);
}

function registrationComponents(disabled = false) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("briefly:join")
        .setLabel("Je m’inscris")
        .setStyle(ButtonStyle.Primary)
        .setDisabled(disabled),
    ),
  ];
}

function serializeQuiz() {
  if (!quiz) return null;
  return {
    ...quiz,
    players: [...quiz.players.entries()],
  };
}

function restoreQuiz(value) {
  if (!value) return null;
  return { ...value, players: new Map(value.players || []) };
}

function statusPayload() {
  return {
    configured: Boolean(secrets),
    loggedIn: false,
    phase: quiz?.phase || "idle",
    players: quiz?.players.size || 0,
    baseUrl: settings?.baseUrl || "",
  };
}

async function handleApi(request, response, url) {
  try {
    const method = request.method;
    const pathname = url.pathname;
    if (method === "GET" && pathname === "/api/status") {
      sendJson(response, 200, {
        ...statusPayload(),
        loggedIn: isAdmin(request),
        hasConfiguration: Boolean(settings?.guildId),
      });
      return true;
    }
    if (method === "POST" && pathname === "/api/setup") {
      if (secrets || !bootstrapCode) throw Object.assign(new Error("La configuration initiale existe déjà. Connectez-vous."), { status: 409 });
      const body = await jsonBody(request);
      const submittedCode = typeof body.setupCode === "string" ? Buffer.from(body.setupCode) : Buffer.alloc(0);
      const expectedCode = Buffer.from(bootstrapCode);
      if (submittedCode.length !== expectedCode.length || !timingSafeEqual(submittedCode, expectedCode)) {
        throw Object.assign(new Error("Code de première configuration invalide. Consultez le terminal du serveur."), { status: 403 });
      }
      if (
        typeof body.discordToken !== "string"
        || body.discordToken.length < 20
        || typeof body.aiApiKey !== "string"
        || body.aiApiKey.length < 20
        || typeof body.adminPassword !== "string"
        || body.adminPassword.length < 12
      ) {
        throw Object.assign(new Error("Renseignez un token Discord, une clé API et un mot de passe admin de 12 caractères minimum."), { status: 400 });
      }
      const newDiscord = await loadDiscord(body.discordToken).catch((error) => {
        throw Object.assign(new Error(`Connexion Discord impossible : ${error.message}`), { status: 400 });
      });
      const passwordSalt = randomBytes(16).toString("hex");
      const passwordHash = (await scrypt(body.adminPassword, passwordSalt, 64)).toString("hex");
      const newSecrets = { discordToken: body.discordToken, aiApiKey: body.aiApiKey, passwordSalt, passwordHash };
      try {
        await writePrivateJson(secretsPath, newSecrets);
      } catch (error) {
        await newDiscord.destroy();
        throw error;
      }
      discord = newDiscord;
      attachDiscordHandlers(discord);
      secrets = newSecrets;
      bootstrapCode = null;
      const token = makeSessionToken();
      sendJson(response, 200, { ok: true, token });
      return true;
    }
    if (method === "POST" && pathname === "/api/login") {
      if (!secrets) throw Object.assign(new Error("Configurez d’abord le bot dans le panneau."), { status: 409 });
      const address = request.socket.remoteAddress || "unknown";
      rateLimit(loginAttempts, address, 6, 15 * 60 * 1000);
      const { password } = await jsonBody(request);
      if (!(await passwordMatches(password))) throw Object.assign(new Error("Mot de passe incorrect."), { status: 401 });
      loginAttempts.delete(address);
      const token = makeSessionToken();
      sendJson(response, 200, { ok: true, token });
      return true;
    }
    if (method === "POST" && pathname === "/api/logout") {
      const token = request.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
      sessions.delete(token);
      sendJson(response, 200, { ok: true });
      return true;
    }
    if (pathname.startsWith("/api/admin/")) requireAdmin(request);
    if (method === "GET" && pathname === "/api/admin/guilds") {
      if (!discord?.isReady()) throw Object.assign(new Error("Bot Discord déconnecté."), { status: 503 });
      sendJson(response, 200, { guilds: [...discord.guilds.cache.values()].map(({ id, name }) => ({ id, name })) });
      return true;
    }
    if (method === "GET" && pathname === "/api/admin/config") {
      sendJson(response, 200, settings || {
        guildId: "",
        channels: { registration: "", rules: "", quiz: "", podium: "" },
        roleId: "",
        baseUrl: "",
      });
      return true;
    }
    if (method === "GET" && pathname === "/api/admin/options") {
      const guildId = url.searchParams.get("guildId");
      if (!guildId || !discord.guilds.cache.has(guildId)) throw Object.assign(new Error("Sélectionnez un serveur accessible au bot."), { status: 400 });
      sendJson(response, 200, await channelOptions(guildId));
      return true;
    }
    if (method === "POST" && pathname === "/api/admin/config") {
      await saveConfiguration(await jsonBody(request));
      sendJson(response, 200, { ok: true });
      return true;
    }
    if (method === "POST" && pathname === "/api/admin/registrations") {
      requireConfigured();
      if (
        quiz
        && quiz.phase !== "finished"
        && !(quiz.phase === "closed" && quiz.players.size === 0)
      ) {
        throw Object.assign(new Error("Un quiz est déjà en cours."), { status: 409 });
      }
      quiz = {
        id: createSessionId(),
        phase: "registration",
        players: new Map(),
        questions: [],
        config: structuredClone(settings),
        createdAt: new Date().toISOString(),
      };
      try {
        const { channel } = await guildAndTextChannel(quiz.config.channels.registration, quiz.config.guildId);
        const message = await channel.send({
          content: "🎟️ Les inscriptions au quiz Briefly sont ouvertes ! Cliquez sur le bouton pour participer.",
          components: registrationComponents(),
        });
        quiz.registrationMessageId = message.id;
        quiz.registrationChannelId = channel.id;
        await persistQuiz();
      } catch (error) {
        quiz = null;
        throw error;
      }
      sendJson(response, 200, { ok: true, phase: quiz.phase });
      return true;
    }
    if (method === "POST" && pathname === "/api/admin/close-registrations") {
      requireConfigured();
      if (quiz?.phase !== "registration") throw Object.assign(new Error("Les inscriptions ne sont pas ouvertes."), { status: 409 });
      quiz.closingRegistrations = true;
      await persistQuiz();
      const { channel } = await guildAndTextChannel(quiz.registrationChannelId, quiz.config.guildId);
      const message = await channel.messages.fetch(quiz.registrationMessageId);
      await message.edit({
        content: "🔒 Les inscriptions sont fermées. Merci à tous les participants !",
        components: registrationComponents(true),
      });
      quiz.phase = "closed";
      quiz.closingRegistrations = false;
      await persistQuiz();
      sendJson(response, 200, { ok: true, phase: quiz.phase });
      return true;
    }
    if (method === "POST" && pathname === "/api/admin/launch") {
      requireConfigured();
      if (quiz?.phase !== "closed") throw Object.assign(new Error("Fermez d’abord les inscriptions."), { status: 409 });
      if (!quiz.players.size) throw Object.assign(new Error("Aucun joueur ne s’est inscrit."), { status: 409 });
      const questions = await generateQuestions();
      const guild = await discord.guilds.fetch(quiz.config.guildId);
      const role = await guild.roles.fetch(quiz.config.roleId);
      const failedRoles = [];
      for (const player of quiz.players.values()) {
        try {
          const member = await guild.members.fetch(player.id);
          await member.roles.add(role, "Participation au quiz Briefly");
          player.code = createPlayerCode();
        } catch {
          failedRoles.push(player.name);
        }
      }
      if (failedRoles.length) {
        await persistQuiz();
        throw Object.assign(
          new Error(`Attribution du rôle impossible pour : ${failedRoles.join(", ")}. Vérifiez le rôle du bot et la présence des membres.`),
          { status: 502 },
        );
      }
      quiz.questions = questions;
      quiz.phase = "quiz";
      quiz.startedAt = new Date().toISOString();
      await persistQuiz();
      const dmFailures = [];
      for (const player of quiz.players.values()) {
        try {
          const member = await guild.members.fetch(player.id);
          await member.send(`Votre code personnel pour le quiz Briefly : **${player.code}**\n\nAccédez au quiz ici : ${quiz.config.baseUrl}/quiz.html?session=${quiz.id}\nNe partagez pas ce code.`);
        } catch {
          dmFailures.push(player.name);
        }
      }
      const registrationCount = quiz.players.size;
      await (await guildAndTextChannel(quiz.config.channels.rules, quiz.config.guildId)).channel.send({
        content: `📋 **Règles du quiz Briefly**\n• ${questions.length} questions sur l’actualité d’hier.\n• Un code personnel, reçu en message privé, est nécessaire.\n• Une seule tentative par joueur ; répondez à toutes les questions.\n• Le classement sera publié à la clôture du quiz.\n\n${registrationCount} participant${registrationCount > 1 ? "s" : ""} inscrit${registrationCount > 1 ? "s" : ""}.`,
      });
      await (await guildAndTextChannel(quiz.config.channels.quiz, quiz.config.guildId)).channel.send({
        content: `🧠 Le quiz Briefly est lancé ! Ouvrez votre lien personnel : ${quiz.config.baseUrl}/quiz.html?session=${quiz.id}`,
      });
      await persistQuiz();
      sendJson(response, 200, { ok: true, phase: quiz.phase, dmFailures });
      return true;
    }
    if (method === "POST" && pathname === "/api/admin/end") {
      requireConfigured();
      if (quiz?.phase !== "quiz" && quiz?.phase !== "finished") throw Object.assign(new Error("Aucun quiz n’est en cours."), { status: 409 });
      if (quiz.phase === "quiz") {
        quiz.phase = "finished";
        quiz.endedAt = new Date().toISOString();
        quiz.podiumSent = false;
        await persistQuiz();
      }
      if (!quiz.podiumSent) {
        const { channel } = await guildAndTextChannel(quiz.config.channels.podium, quiz.config.guildId);
        await channel.send({
          content: `🏆 Le quiz est terminé ! Découvrez le podium : ${quiz.config.baseUrl}/podium.html?session=${quiz.id}`,
        });
        quiz.podiumSent = true;
        await persistQuiz();
      }
      sendJson(response, 200, { ok: true, phase: quiz.phase });
      return true;
    }
    if (method === "GET" && pathname === "/api/admin/overview") {
      requireAdmin(request);
      sendJson(response, 200, {
        ...statusPayload(),
        registered: quiz?.players.size || 0,
        completed: [...(quiz?.players.values() || [])].filter((player) => player.completed).length,
        guildName: settings?.guildId ? discord?.guilds.cache.get(settings.guildId)?.name || "" : "",
      });
      return true;
    }
    if (method === "POST" && pathname === "/api/player/validate") {
      const { sessionId, code } = await jsonBody(request);
      rateLimit(playerAttempts, request.socket.remoteAddress || "unknown", 200, 60 * 1000);
      const player = quiz?.id === sessionId
        ? [...quiz.players.values()].find((entry) => entry.code === String(code || "").trim().toUpperCase())
        : null;
      if (!player) throw Object.assign(new Error("Code invalide ou quiz introuvable."), { status: 401 });
      if (quiz.phase !== "quiz") throw Object.assign(new Error("Le quiz n’est pas ouvert."), { status: 409 });
      if (player.completed) throw Object.assign(new Error("Votre participation a déjà été enregistrée."), { status: 409 });
      sendJson(response, 200, { name: player.name, questions: publicQuestions(quiz.questions) });
      return true;
    }
    if (method === "POST" && pathname === "/api/player/answer") {
      const { sessionId, code, answers } = await jsonBody(request);
      rateLimit(playerAttempts, request.socket.remoteAddress || "unknown", 200, 60 * 1000);
      const player = quiz?.id === sessionId
        ? [...quiz.players.values()].find((entry) => entry.code === String(code || "").trim().toUpperCase())
        : null;
      if (!player) throw Object.assign(new Error("Code invalide ou quiz introuvable."), { status: 401 });
      if (quiz.phase !== "quiz") throw Object.assign(new Error("Le quiz est clôturé."), { status: 409 });
      if (player.completed) throw Object.assign(new Error("Vos réponses ont déjà été enregistrées."), { status: 409 });
      player.score = scoreAnswers(quiz.questions, answers);
      player.completed = true;
      player.submittedAt = new Date().toISOString();
      await persistQuiz();
      sendJson(response, 200, { ok: true, score: player.score, total: quiz.questions.length });
      return true;
    }
    if (method === "GET" && pathname === "/api/podium") {
      if (quiz?.id !== url.searchParams.get("session") || quiz.phase !== "finished") {
        throw Object.assign(new Error("Le podium sera disponible à la fin du quiz."), { status: 404 });
      }
      const players = [...quiz.players.values()]
        .filter((player) => player.completed)
        .sort((left, right) => right.score - left.score || left.submittedAt.localeCompare(right.submittedAt))
        .map((player, index) => ({ rank: index + 1, name: player.name, score: player.score, total: quiz.questions.length }));
      sendJson(response, 200, { players, total: quiz.questions.length });
      return true;
    }
    if (pathname.startsWith("/api/")) {
      sendJson(response, 404, { error: "Route API introuvable." });
      return true;
    }
    return false;
  } catch (error) {
    sendJson(response, error.status || 500, { error: error.message || "Erreur interne." });
    return true;
  }
}

function contentType(file) {
  return ({
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".png": "image/png",
    ".mp4": "video/mp4",
  })[path.extname(file)] || "application/octet-stream";
}

async function serveStatic(request, response, url) {
  const pathname = url.pathname === "/" ? "/animation.html" : decodeURIComponent(url.pathname);
  const file = path.resolve(websiteRoot, `.${pathname}`);
  if (!file.startsWith(`${websiteRoot}${path.sep}`)) {
    sendJson(response, 403, { error: "Accès refusé." });
    return;
  }
  try {
    const content = await readFile(file);
    response.writeHead(200, {
      "Content-Type": contentType(file),
      "Cache-Control": file.endsWith(".html") ? "no-store" : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; media-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    });
    if (request.method === "HEAD") response.end();
    else response.end(content);
  } catch (error) {
    if (error.code === "ENOENT") sendJson(response, 404, { error: "Page introuvable." });
    else throw error;
  }
}

discord = null;
secrets = await readJson(secretsPath);
settings = await readJson(settingsPath);
quiz = restoreQuiz(await readJson(statePath));
if (!secrets) bootstrapCode = randomBytes(24).toString("base64url");
if (secrets) discord = await loadDiscord(secrets.discordToken);
if (discord) attachDiscordHandlers(discord);

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      applyCors(request, response);
      if (request.method === "OPTIONS") {
        response.writeHead(204);
        response.end();
        return;
      }
    }
    if (await handleApi(request, response, url)) return;
    if (!["GET", "HEAD"].includes(request.method)) {
      sendJson(response, 405, { error: "Méthode non autorisée." });
      return;
    }
    await serveStatic(request, response, url);
  } catch (error) {
    sendJson(response, error.status || 500, { error: error.message || "Erreur interne." });
  }
});

const port = Number(process.env.PORT || 8000);
server.listen(port, process.env.HOST || "127.0.0.1", () => {
  console.log(`Briefly ANIMATION prêt sur http://localhost:${port}`);
  if (!secrets) {
    console.log("Ouvrez le panel pour configurer le bot Discord et la clé API IA.");
    console.log(`Code de première configuration (à garder privé) : ${bootstrapCode}`);
  }
  else console.log(`Bot Discord connecté${settings?.guildId ? ` · serveur ${settings.guildId}` : ""}.`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    server.close();
    await discord?.destroy();
    process.exit(0);
  });
}
