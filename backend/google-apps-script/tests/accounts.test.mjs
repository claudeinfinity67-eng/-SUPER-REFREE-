import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const source = (await readFile(new URL("../Code.gs", import.meta.url), "utf8"))
  .replace(
    'const SPREADSHEET_ID = "REMPLACER_PAR_ID_DU_GOOGLE_SHEET";',
    'const SPREADSHEET_ID = "test-sheet";',
  );

function createHarness() {
  const properties = new Map();
  const cache = new Map();
  const sentEmails = [];
  const sheetRows = [];
  const sheet = {
    appendRow(row) {
      sheetRows.push(row.slice());
    },
    getDataRange() {
      return { getValues: () => sheetRows.map((row) => row.slice()) };
    },
    getLastRow() {
      return sheetRows.length;
    },
    getRange(row, column, rowCount = 1, columnCount = 1) {
      return {
        setValues(values) {
          for (let rowOffset = 0; rowOffset < rowCount; rowOffset += 1) {
            const existing = sheetRows[row + rowOffset - 1] || [];
            for (let columnOffset = 0; columnOffset < columnCount; columnOffset += 1) {
              existing[column + columnOffset - 1] = values[rowOffset][columnOffset];
            }
            sheetRows[row + rowOffset - 1] = existing;
          }
        },
        setNumberFormat() {},
      };
    },
  };
  const contentService = {
    MimeType: { JSON: "application/json" },
    createTextOutput(text) {
      return { text, setMimeType() { return this; } };
    },
  };
  const context = {
    console: { error() {} },
    Date,
    JSON,
    Math,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => properties.get(key) || null,
        setProperty: (key, value) => properties.set(key, String(value)),
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (key) => cache.get(key) || null,
        put: (key, value) => cache.set(key, String(value)),
        remove: (key) => cache.delete(key),
        removeAll: (keys) => keys.forEach((key) => cache.delete(key)),
      }),
    },
    LockService: {
      getScriptLock: () => ({ waitLock() {}, releaseLock() {} }),
    },
    MailApp: {
      sendEmail: (message) => sentEmails.push(message),
    },
    SpreadsheetApp: {
      openById: () => ({
        getSheetByName: () => sheet,
        insertSheet: () => sheet,
      }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: "sha256" },
      getUuid: randomUUID,
      computeDigest: (algorithm, value) => [
        ...createHash(algorithm).update(value).digest(),
      ],
      computeHmacSha256Signature: (value, key) => {
        if (typeof value !== "string" || typeof key !== "string") {
          throw new TypeError("HMAC input and key must be strings");
        }
        return [...createHmac("sha256", key).update(value).digest()];
      },
      base64EncodeWebSafe: (value) => Buffer.from(value).toString("base64url"),
      base64DecodeWebSafe: (value) => [...Buffer.from(value, "base64url")],
      newBlob: (value) => ({
        getBytes: () => [...Buffer.from(value)],
        getDataAsString: () => Buffer.from(value).toString("utf8"),
      }),
      formatDate: (date) => date.toISOString().slice(0, 10).replace(/-/g, ""),
    },
    ContentService: contentService,
    UrlFetchApp: {
      fetch: () => ({
        getResponseCode: () => 200,
        getContentText: () => JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Réponse test." }] } }],
        }),
      }),
    },
  };

  runInNewContext(source, context);

  function post(body) {
    return JSON.parse(
      context.doPost({ postData: { contents: JSON.stringify(body) } }).text,
    );
  }

  return { context, post, properties, sentEmails, sheetRows };
}

function iterativeHmacPasswordHash(password, salt) {
  let block = createHmac("sha256", password)
    .update(`Briefly password v1:${salt}`)
    .digest();
  for (let round = 1; round < 20000; round += 1) {
    block = createHmac("sha256", password)
      .update(block.toString("base64url"))
      .digest();
  }
  return block.toString("base64url");
}

test("registers after email verification and logs in with username/password", () => {
  const { post, sentEmails, sheetRows } = createHarness();

  assert.deepEqual(post({
    action: "request-code",
    name: "Camille Martin",
    email: "CAMILLE@example.test",
  }), { ok: true });

  const code = sentEmails[0].body.match(/\b\d{6}\b/)[0];
  const verified = post({
    action: "verify-registration-code",
    email: "camille@example.test",
    code,
  });
  assert.equal(verified.ok, true);
  assert.equal(typeof verified.verificationToken, "string");

  const created = post({
    action: "create-account",
    verificationToken: verified.verificationToken,
    username: "camille.martin",
    password: "correct-horse-battery",
  });
  assert.equal(created.ok, true, JSON.stringify(created));
  assert.equal(created.account.username, "camille.martin");
  assert.equal(typeof created.account.sessionToken, "string");
  assert.equal(sheetRows[1][2], "camille@example.test");
  assert.equal(sheetRows[1][4], "camille.martin");
  assert.notEqual(sheetRows[1][6], "correct-horse-battery");
  assert.equal(
    sheetRows[1][6],
    iterativeHmacPasswordHash("correct-horse-battery", sheetRows[1][5]),
  );

  const loggedIn = post({
    action: "login",
    username: "CAMILLE.MARTIN",
    password: "correct-horse-battery",
  });
  assert.equal(loggedIn.ok, true, JSON.stringify(loggedIn));
  assert.equal(loggedIn.account.email, "camille@example.test");
  assert.equal(typeof loggedIn.account.sessionToken, "string");
});

test("rejects incorrect credentials and prevents reuse of registration proof", () => {
  const { post, sentEmails } = createHarness();
  post({
    action: "request-code",
    name: "Camille Martin",
    email: "camille@example.test",
  });
  const code = sentEmails[0].body.match(/\b\d{6}\b/)[0];
  const verificationToken = post({
    action: "verify-registration-code",
    email: "camille@example.test",
    code,
  }).verificationToken;
  const registration = {
    action: "create-account",
    verificationToken,
    username: "camille",
    password: "correct-horse-battery",
  };
  const registered = post(registration);
  assert.equal(registered.ok, true, JSON.stringify(registered));
  assert.match(post(registration).error, /utilisée ou a expiré/);

  const badLogin = post({
    action: "login",
    username: "camille",
    password: "wrong-password",
  });
  assert.equal(badLogin.ok, false);
  assert.match(badLogin.error, /Nom d’utilisateur ou mot de passe incorrect/);
});

test("keeps the previous email verification action working for older app builds", () => {
  const { post, sentEmails } = createHarness();
  assert.equal(post({
    action: "request-code",
    name: "Alex Exemple",
    email: "alex@example.test",
  }).ok, true);
  const code = sentEmails[0].body.match(/\b\d{6}\b/)[0];
  const response = post({
    action: "verify-code",
    email: "alex@example.test",
    code,
  });
  assert.equal(response.ok, true);
  assert.equal(response.account.email, "alex@example.test");
  assert.equal(typeof response.account.sessionToken, "string");
});
