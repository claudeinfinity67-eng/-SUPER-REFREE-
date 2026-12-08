import test from "node:test";
import assert from "node:assert/strict";
import {
  createAccount,
  loginAccount,
  requestAccountCode,
  verifyRegistrationCode,
} from "../account.mjs";

test("validates and normalizes registration details before requesting a code", async () => {
  let request;
  await requestAccountCode("https://example.test/account", {
    name: "  Alex Exemple ",
    email: "  ALEX@example.test ",
  }, async (_url, options) => {
    request = JSON.parse(options.body);
    return { ok: true, json: async () => ({ ok: true }) };
  });
  assert.equal(request.name, "Alex Exemple");
  assert.equal(request.email, "alex@example.test");
  assert.equal(request.action, "request-code");
  await assert.rejects(requestAccountCode("", { name: "A", email: "bad" }), /nom/);
  await assert.rejects(requestAccountCode("", { name: "Alex", email: "bad" }), /adresse e-mail/);
});

test("requires a configured account service and reports server failures", async () => {
  await assert.rejects(
    requestAccountCode("", { name: "Alex Exemple", email: "alex@example.test" }),
    /pas configuré/,
  );
  await assert.rejects(
    requestAccountCode("https://example.test", {
      name: "Alex Exemple",
      email: "alex@example.test",
    }, async () => ({
      ok: false,
      status: 503,
      json: async () => ({ ok: false, error: "Indisponible" }),
    })),
    /Indisponible/,
  );
});

test("verifies the one-time registration code and receives a short-lived proof", async () => {
  await assert.rejects(
    verifyRegistrationCode("https://example.test", {
      email: "alex@example.test",
      code: "123",
    }),
    /6 chiffres/,
  );
  const result = await verifyRegistrationCode("https://example.test", {
    email: "alex@example.test",
    code: " 123456 ",
  }, async (_url, options) => {
    assert.deepEqual(JSON.parse(options.body), {
      action: "verify-registration-code",
      email: "alex@example.test",
      code: "123456",
    });
    return {
      ok: true,
      json: async () => ({ ok: true, verificationToken: "signed-verification-proof" }),
    };
  });
  assert.equal(result.verificationToken, "signed-verification-proof");
});

test("validates new username and password and sends only the credential setup payload", async () => {
  await assert.rejects(
    createAccount("https://example.test", {
      verificationToken: "proof",
      username: "ab",
      password: "long-password",
      passwordConfirmation: "long-password",
    }),
    /nom d’utilisateur/,
  );
  await assert.rejects(
    createAccount("https://example.test", {
      verificationToken: "proof",
      username: "alex",
      password: "short",
      passwordConfirmation: "short",
    }),
    /10 caractères/,
  );
  await assert.rejects(
    createAccount("https://example.test", {
      verificationToken: "proof",
      username: "alex",
      password: "long-password",
      passwordConfirmation: "different-password",
    }),
    /pas identiques/,
  );

  let request;
  await createAccount("https://example.test", {
    verificationToken: "signed-proof-long-enough",
    username: "  Alex.Martin ",
    password: "correct-horse-battery",
    passwordConfirmation: "correct-horse-battery",
  }, async (_url, options) => {
    request = JSON.parse(options.body);
    return { ok: true, json: async () => ({ ok: true }) };
  });
  assert.deepEqual(request, {
    action: "create-account",
    verificationToken: "signed-proof-long-enough",
    username: "alex.martin",
    password: "correct-horse-battery",
  });
});

test("logs in with username and password only", async () => {
  await assert.rejects(
    loginAccount("https://example.test", { username: "bad name", password: "pass" }),
    /nom d’utilisateur/,
  );
  let request;
  const result = await loginAccount("https://example.test", {
    username: " Alex.Martin ",
    password: "my-secret-password",
  }, async (_url, options) => {
    request = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        ok: true,
        account: { id: "account-1", username: "alex.martin" },
      }),
    };
  });
  assert.deepEqual(request, {
    action: "login",
    username: "alex.martin",
    password: "my-secret-password",
  });
  assert.equal(result.account.username, "alex.martin");
});
