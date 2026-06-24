import { test } from "node:test";
import assert from "node:assert/strict";
import { isDataUrl, decodeDataUrl } from "../src/index";

test("isDataUrl detects data URLs and rejects keys", () => {
  assert.equal(isDataUrl("data:image/jpeg;base64,/9j/4AAQ"), true);
  assert.equal(isDataUrl("data:text/plain,hello"), true);
  assert.equal(isDataUrl("captures/abc.jpg"), false);
  assert.equal(isDataUrl("https://example.com/x.jpg"), false);
});

test("decodeDataUrl decodes base64 payload + content type", () => {
  // "hi" base64 = aGk=
  const { contentType, bytes } = decodeDataUrl("data:image/png;base64,aGk=");
  assert.equal(contentType, "image/png");
  assert.equal(bytes.toString("utf8"), "hi");
});

test("decodeDataUrl decodes non-base64 (url-encoded) payload", () => {
  const { contentType, bytes } = decodeDataUrl("data:text/plain,hello%20world");
  assert.equal(contentType, "text/plain");
  assert.equal(bytes.toString("utf8"), "hello world");
});

test("decodeDataUrl defaults content type when omitted", () => {
  const { contentType } = decodeDataUrl("data:;base64,aGk=");
  assert.equal(contentType, "application/octet-stream");
});

test("decodeDataUrl throws on non-data URL", () => {
  assert.throws(() => decodeDataUrl("captures/abc.jpg"));
});
