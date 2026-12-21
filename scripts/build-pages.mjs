import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "dist-pages");
const apiUrl = process.env.QUIZ_API_URL?.trim();
if (!apiUrl) {
  throw new Error("Missing GitHub Actions repository variable QUIZ_API_URL (for example https://quiz-api.example.com).");
}

let parsedApiUrl;
try {
  parsedApiUrl = new URL(apiUrl);
} catch {
  throw new Error("QUIZ_API_URL must be a valid HTTPS origin.");
}
if (parsedApiUrl.protocol !== "https:" || parsedApiUrl.pathname !== "/" || parsedApiUrl.search || parsedApiUrl.hash) {
  throw new Error("QUIZ_API_URL must be an HTTPS origin without a path, query, or fragment.");
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

for (const file of [
  "index.html",
  "styles.css",
  "downloads.js",
  "config.js",
  "config.example.js",
  "animation.html",
  "animation.css",
  "animation.js",
  "animation-config.js",
  "quiz.html",
  "player.js",
  "podium.html",
  "podium.js",
]) {
  await cp(path.join(root, file), path.join(output, file));
}
await cp(path.join(root, "assets"), path.join(output, "assets"), { recursive: true });

const config = `window.BRIEFLY_ANIMATION_CONFIG = ${JSON.stringify({ apiBaseUrl: parsedApiUrl.origin })};\n`;
await writeFile(path.join(output, "animation-config.js"), config);

await writeFile(
  path.join(output, "404.html"),
  "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Page introuvable</title><p>Cette page n’existe pas. <a href=\"/\">Retour à l’accueil</a></p></html>\n",
);
console.log(`GitHub Pages built at ${output}.`);
