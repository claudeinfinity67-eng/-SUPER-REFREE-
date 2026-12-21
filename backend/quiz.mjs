import { randomBytes } from "node:crypto";

export function createSessionId() {
  return randomBytes(12).toString("base64url");
}

export function createPlayerCode() {
  return randomBytes(6).toString("hex").toUpperCase();
}

export function yesterdayInParis(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const yesterday = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day) - 1));
  return yesterday.toISOString().slice(0, 10);
}

export function parseGeneratedQuestions(response) {
  const text = response?.output
    ?.flatMap((item) => item.content || [])
    .find((item) => item.type === "output_text")?.text;
  if (!text) throw new Error("La réponse de l’IA ne contient pas de questions.");

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("L’IA a renvoyé un format de questions invalide.");
  }
  if (!Array.isArray(parsed.questions) || parsed.questions.length !== 5) {
    throw new Error("L’IA doit générer exactement 5 questions.");
  }

  return parsed.questions.map((question, index) => {
    if (
      typeof question.question !== "string"
      || question.question.trim().length < 10
      || !Array.isArray(question.choices)
      || question.choices.length !== 4
      || question.choices.some((choice) => typeof choice !== "string" || !choice.trim())
      || !Number.isInteger(question.answer_index)
      || question.answer_index < 0
      || question.answer_index > 3
    ) {
      throw new Error(`La question ${index + 1} générée est incomplète.`);
    }
    return {
      id: `q${index + 1}`,
      question: question.question.trim(),
      choices: question.choices.map((choice) => choice.trim()),
      answerIndex: question.answer_index,
    };
  });
}

export function publicQuestions(questions) {
  return questions.map(({ id, question, choices }) => ({ id, question, choices }));
}

export function scoreAnswers(questions, answers) {
  if (!Array.isArray(answers) || answers.length !== questions.length) {
    throw new Error("Répondez à toutes les questions avant de valider.");
  }
  const expectedIds = new Set(questions.map(({ id }) => id));
  const receivedIds = new Set();
  for (const answer of answers) {
    if (
      !answer
      || !expectedIds.has(answer.questionId)
      || receivedIds.has(answer.questionId)
      || !Number.isInteger(answer.choiceIndex)
      || answer.choiceIndex < 0
      || answer.choiceIndex > 3
    ) {
      throw new Error("Les réponses envoyées ne sont pas valides.");
    }
    receivedIds.add(answer.questionId);
  }
  return questions.reduce(
    (score, question) => score + Number(answers.find((answer) => answer.questionId === question.id).choiceIndex === question.answerIndex),
    0,
  );
}
