import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { detectPlatform, getDownloadUrl } from "../downloads.js";

test("configures the current published Briefly Android APK", async () => {
  const config = await readFile(new URL("../config.js", import.meta.url), "utf8");
  const apkUrl = config.match(/androidApkUrl:\s*"([^"]+)"/)?.[1];

  assert.match(
    getDownloadUrl("android", { androidApkUrl: apkUrl }),
    /^https:\/\/github\.com\/claudeinfinity67-eng\/briefly\/releases\/download\/briefly-v[\d.]+\/briefly\.apk$/,
  );
});

test("resolves an HTTPS APK URL", () => {
  assert.equal(
    getDownloadUrl("android", { androidApkUrl: "https://example.test/briefly.apk" }),
    "https://example.test/briefly.apk",
  );
});

test("resolves an HTTPS TestFlight or App Store URL", () => {
  assert.equal(
    getDownloadUrl("ios", { iosStoreUrl: "https://testflight.apple.com/join/example" }),
    "https://testflight.apple.com/join/example",
  );
});

test("returns no link when a platform URL is missing", () => {
  assert.equal(getDownloadUrl("android", {}), null);
  assert.equal(getDownloadUrl("ios", { iosStoreUrl: " " }), null);
});

test("rejects malformed, non-HTTPS and placeholder links", () => {
  assert.equal(getDownloadUrl("android", { androidApkUrl: "not a url" }), null);
  assert.equal(getDownloadUrl("ios", { iosStoreUrl: "http://example.test/app" }), null);
  assert.equal(
    getDownloadUrl("android", { androidApkUrl: "https://github.com/OWNER/REPOSITORY/releases/download/v1/briefly.apk" }),
    "https://github.com/OWNER/REPOSITORY/releases/download/v1/briefly.apk",
  );
});

test("detects Android and iOS while leaving desktop for manual choice", () => {
  assert.equal(detectPlatform("Mozilla/5.0 (Linux; Android 15)"), "android");
  assert.equal(detectPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)"), "ios");
  assert.equal(detectPlatform("Mozilla/5.0 (Windows NT 10.0)", "Win32", 0), null);
});

test("recognizes touch-enabled iPads that identify as Mac", () => {
  assert.equal(detectPlatform("Mozilla/5.0", "MacIntel", 5), "ios");
  assert.equal(detectPlatform("Mozilla/5.0", "MacIntel", 0), null);
});
