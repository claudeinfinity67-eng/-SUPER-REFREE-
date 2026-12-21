const sessionId = new URLSearchParams(window.location.search).get("session") || "";
const apiBaseUrl = window.BRIEFLY_ANIMATION_CONFIG?.apiBaseUrl?.replace(/\/+$/, "") || "";
let playerCode = "";
let questions = [];
let playerName = "";
const codeCard = document.querySelector("#code-card");
const questionCard = document.querySelector("#question-card");
const successCard = document.querySelector("#success-card");
const playerNotice = document.querySelector("#player-notice");
const answerNotice = document.querySelector("#answer-notice");

async function api(url, options) {
  const response = await fetch(`${apiBaseUrl}${url}`, {
    ...options,
    headers: { "Content-Type": "application/json" },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `Erreur ${response.status}`);
  return result;
}

function setNotice(element, text) {
  element.textContent = text;
  element.dataset.error = "true";
}

document.querySelector("#code-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button");
  button.disabled = true;
  playerCode = new FormData(event.currentTarget).get("code").trim().toUpperCase();
  try {
    const result = await api("/api/player/validate", {
      method: "POST",
      body: JSON.stringify({ sessionId, code: playerCode }),
    });
    questions = result.questions;
    playerName = result.name;
    document.querySelector("#player-greeting").textContent = `Bonne chance, ${playerName} !`;
    document.querySelector("#question-progress").textContent = `${questions.length} questions`;
    const list = document.querySelector("#question-list");
    list.replaceChildren();
    questions.forEach((question, index) => {
      const fieldset = document.createElement("fieldset");
      fieldset.className = "question-block";
      const legend = document.createElement("legend");
      legend.textContent = `${index + 1}. ${question.question}`;
      fieldset.append(legend);
      question.choices.forEach((choice, choiceIndex) => {
        const label = document.createElement("label");
        label.className = "answer-choice";
        const input = document.createElement("input");
        input.type = "radio";
        input.name = question.id;
        input.value = String(choiceIndex);
        input.required = true;
        const text = document.createElement("span");
        text.textContent = choice;
        label.append(input, text);
        fieldset.append(label);
      });
      list.append(fieldset);
    });
    codeCard.hidden = true;
    questionCard.hidden = false;
  } catch (error) {
    setNotice(playerNotice, error.message);
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#answer-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button");
  button.disabled = true;
  const answers = questions.map((question) => ({
    questionId: question.id,
    choiceIndex: Number(new FormData(event.currentTarget).get(question.id)),
  }));
  try {
    await api("/api/player/answer", {
      method: "POST",
      body: JSON.stringify({ sessionId, code: playerCode, answers }),
    });
    document.querySelector("#success-name").textContent = playerName;
    questionCard.hidden = true;
    successCard.hidden = false;
    const podium = document.querySelector("#podium-link");
    podium.href = `podium.html?session=${encodeURIComponent(sessionId)}`;
  } catch (error) {
    setNotice(answerNotice, error.message);
    button.disabled = false;
  }
});

if (!sessionId) setNotice(playerNotice, "Le lien du quiz est incomplet. Demandez le lien à l’animateur·rice sur Discord.");
