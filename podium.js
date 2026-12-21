const sessionId = new URLSearchParams(window.location.search).get("session") || "";
const apiBaseUrl = window.BRIEFLY_ANIMATION_CONFIG?.apiBaseUrl?.replace(/\/+$/, "") || "";
const podium = document.querySelector("#podium");
const message = document.querySelector("#podium-message");
const empty = document.querySelector("#podium-empty");
const medals = ["🥇", "🥈", "🥉"];

async function loadPodium() {
  if (!sessionId) throw new Error("Lien de podium incomplet.");
  const response = await fetch(`${apiBaseUrl}/api/podium?session=${encodeURIComponent(sessionId)}`);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Le podium n’est pas encore disponible.");
  podium.replaceChildren();
  result.players.forEach((player, index) => {
    const entry = document.createElement("article");
    entry.className = "podium-entry";
    entry.dataset.rank = String(player.rank);
    entry.style.setProperty("--index", String(index));
    const medal = document.createElement("span");
    medal.className = "podium-medal";
    medal.textContent = medals[index] || `#${player.rank}`;
    const nameGroup = document.createElement("div");
    const name = document.createElement("h2");
    name.textContent = player.name;
    const rank = document.createElement("p");
    rank.textContent = `PLACE ${player.rank}`;
    nameGroup.append(name, rank);
    const score = document.createElement("strong");
    score.className = "podium-score";
    score.textContent = `${player.score} `;
    const total = document.createElement("small");
    total.textContent = `/ ${player.total}`;
    score.append(total);
    entry.append(medal, nameGroup, score);
    podium.append(entry);
  });
  empty.hidden = result.players.length > 0;
  message.textContent = `${result.players.length} joueur${result.players.length > 1 ? "s" : ""} ont terminé le quiz.`;
}

loadPodium().catch((error) => {
  message.textContent = error.message;
  empty.hidden = true;
});
