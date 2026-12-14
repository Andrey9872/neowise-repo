import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";

let server;
let endpoint;

before(async () => {
  process.env.PORT = "0";
  ({ server } = await import("../server.mjs"));
  if (!server.listening) await once(server, "listening");
  endpoint = `http://127.0.0.1:${server.address().port}/api/triage`;
});

after(() => new Promise((resolve) => server.close(resolve)));

async function post(body) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  return { status: response.status, body: await response.json() };
}

const manualReview = {
  status: 200,
  body: { status: "manual_review", topic: null, draft: null },
};

test("задаёт тему и возвращает черновик для корректной заявки", async () => {
  for (const [text, topic] of [
    ["  Когда будет доставка?  ", "delivery"],
    ["Какая стоимость заказа?", "pricing"],
    ["Хочу связаться с менеджером", "other"],
  ]) {
    assert.deepEqual(await post(JSON.stringify({ text })), {
      status: 200,
      body: { status: "ready", topic, draft: "Спасибо за обращение. Уточним детали заявки." },
    });
  }
});

test("возвращает 400 при невалидном вводе", async () => {
  const invalidBodies = ["", "{", "null", "{}", '{"text":5}', '{"text":""}', '{"text":" \\t"}'];
  for (const body of invalidBodies) {
    assert.deepEqual(await post(body), {
      status: 400,
      body: { status: "invalid_input" },
    }, body);
  }
});

for (const marker of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]", "[bad-topic] [empty-draft]"]) {
  test(`отправляет заявку на ручную проверку при ${marker}`, async () => {
    assert.deepEqual(await post(JSON.stringify({ text: marker })), manualReview);
  });
}

test("возвращает результат ручной проверки, пока медленная модель ещё не ответила", async () => {
  const started = performance.now();
  assert.deepEqual(await post(JSON.stringify({ text: "[timeout]" })), manualReview);
  assert.ok(performance.now() - started < 1_000, "ответ должен прийти раньше ответа имитатора (1200 мс)");
});
