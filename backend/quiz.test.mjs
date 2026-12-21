import test from "node:test";
import assert from "node:assert/strict";
import {
  createPlayerCode,
  createSessionId,
  parseGeneratedQuestions,
  publicQuestions,
  scoreAnswers,
  yesterdayInParis,
} from "./quiz.mjs";

const generatedQuestions = {
  questions: [
    { question: "Quel pays a annoncé cette nouvelle hier ?", choices: ["A", "B", "C", "D"], answer_index: 2 },
    { question: "Quelle organisation a publié ce rapport ?", choices: ["A", "B", "C", "D"], answer_index: 0 },
    { question: "Quel événement s'est déroulé dans la capitale ?", choices: ["A", "B", "C", "D"], answer_index: 3 },
    { question: "Quelle institution a pris cette décision ?", choices: ["A", "B", "C", "D"], answer_index: 1 },
    { question: "Quel secteur est concerné par cette mesure ?", choices: ["A", "B", "C", "D"], answer_index: 2 },
  ],
};

function responseFor(value) {
  return { output: [{ content: [{ type: "output_text", text: JSON.stringify(value) }] }] };
}

test("generates unique, URL-safe session IDs and private player codes", () => {
  const sessionId = createSessionId();
  const code = createPlayerCode();
  assert.match(sessionId, /^[A-Za-z0-9_-]{16}$/);
  assert.match(code, /^[A-F0-9]{12}$/);
  assert.notEqual(createSessionId(), sessionId);
  assert.notEqual(createPlayerCode(), code);
});

test("uses yesterday in the Europe/Paris calendar", () => {
  assert.equal(yesterdayInParis(new Date("2026-12-21T00:30:00.000Z")), "2026-12-20");
  assert.equal(yesterdayInParis(new Date("2026-12-21T23:30:00.000Z")), "2026-12-21");
});

test("parses generated questions and hides answer keys from players", () => {
  const questions = parseGeneratedQuestions(responseFor(generatedQuestions));
  assert.equal(questions.length, 5);
  assert.deepEqual(questions.map(({ id }) => id), ["q1", "q2", "q3", "q4", "q5"]);
  assert.deepEqual(Object.keys(publicQuestions(questions)[0]), ["id", "question", "choices"]);
});

test("rejects malformed or out-of-range AI output", () => {
  assert.throws(() => parseGeneratedQuestions({}), /ne contient pas de questions/);
  assert.throws(() => parseGeneratedQuestions(responseFor({ questions: [] })), /exactement 5/);
  const invalid = structuredClone(generatedQuestions);
  invalid.questions[0].answer_index = 4;
  assert.throws(() => parseGeneratedQuestions(responseFor(invalid)), /incomplète/);
});

test("scores complete answers regardless of their order", () => {
  const questions = parseGeneratedQuestions(responseFor(generatedQuestions));
  assert.equal(scoreAnswers(questions, [
    { questionId: "q3", choiceIndex: 3 },
    { questionId: "q1", choiceIndex: 2 },
    { questionId: "q2", choiceIndex: 1 },
    { questionId: "q4", choiceIndex: 1 },
    { questionId: "q5", choiceIndex: 0 },
  ]), 3);
});

test("rejects missing, duplicate, foreign, or invalid player answers", () => {
  const questions = parseGeneratedQuestions(responseFor(generatedQuestions));
  assert.throws(() => scoreAnswers(questions, []), /toutes les questions/);
  assert.throws(() => scoreAnswers(questions, [
    { questionId: "q1", choiceIndex: 0 },
    { questionId: "q1", choiceIndex: 1 },
    { questionId: "q2", choiceIndex: 0 },
    { questionId: "q3", choiceIndex: 0 },
    { questionId: "q4", choiceIndex: 0 },
  ]), /ne sont pas valides/);
  assert.throws(() => scoreAnswers(questions, [
    { questionId: "q1", choiceIndex: 0 },
    { questionId: "q2", choiceIndex: 0 },
    { questionId: "q3", choiceIndex: 0 },
    { questionId: "q4", choiceIndex: 0 },
    { questionId: "q6", choiceIndex: 0 },
  ]), /ne sont pas valides/);
  assert.throws(() => scoreAnswers(questions, [
    { questionId: "q1", choiceIndex: 4 },
    { questionId: "q2", choiceIndex: 0 },
    { questionId: "q3", choiceIndex: 0 },
    { questionId: "q4", choiceIndex: 0 },
    { questionId: "q5", choiceIndex: 0 },
  ]), /ne sont pas valides/);
});
