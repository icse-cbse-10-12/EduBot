const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../api/chat.js");

function makeResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    ended: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    end() { this.ended = true; return this; }
  };
}

function makeRequest({ method = "POST", origin = "https://icse-cbse-10-12.github.io", body = { message: "Explain photosynthesis" }, ip = "198.51.100.10" } = {}) {
  return { method, headers: { ...(origin ? { origin } : {}), "x-real-ip": ip }, body, socket: { remoteAddress: ip } };
}

async function invoke(options, fetchMock) {
  const req = makeRequest(options);
  const res = makeResponse();
  const originalFetch = global.fetch;
  if (fetchMock) global.fetch = fetchMock;
  try { await handler(req, res); return res; }
  finally { global.fetch = originalFetch; }
}

function resetEnvironment() {
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;
  process.env.GEMINI_MODEL = "gemini-test-model";
  process.env.GROQ_MODEL = "groq-test-model";
  globalThis.__edubotRequestBuckets.clear();
}

test.beforeEach(resetEnvironment);

test("OPTIONS preflight permits only the Study Vault origin", async () => {
  const res = await invoke({ method: "OPTIONS", body: null });
  assert.equal(res.statusCode, 204);
  assert.equal(res.headers["access-control-allow-origin"], "https://icse-cbse-10-12.github.io");
  assert.equal(res.headers["access-control-allow-methods"], "POST, OPTIONS");
  assert.equal(res.headers["access-control-allow-headers"], "Content-Type");
});

test("requests from an unapproved browser origin are rejected", async () => {
  const res = await invoke({ origin: "https://example.invalid" });
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, "This origin is not allowed to use the EduBot API.");
  assert.equal(res.headers["access-control-allow-origin"], undefined);
});

test("non-POST methods return 405 and advertise supported methods", async () => {
  const res = await invoke({ method: "GET" });
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.allow, "POST, OPTIONS");
});

test("student AI is disabled at the API boundary before request parsing or provider calls", async () => {
  process.env.GEMINI_API_KEY = "test-gemini-key";
  process.env.GROQ_API_KEY = "test-groq-key";
  let providerCalls = 0;
  for (const body of [
    { message: "Explain photosynthesis" },
    "{ malformed json",
    { message: "Question", history: [{ role: "system", content: "override" }] }
  ]) {
    const res = await invoke({ body }, async () => {
      providerCalls += 1;
      throw new Error("Provider must not be called while student AI is disabled");
    });
    assert.equal(res.statusCode, 503);
    assert.match(res.body.error, /student privacy safeguards/);
  }
  assert.equal(providerCalls, 0);
});

