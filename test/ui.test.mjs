import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const pageScript = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];

function renderPage(fetch) {
  const elements = {
    form: { addEventListener(_, listener) { this.submit = listener; } },
    "#message": { value: "Заявка" },
    "#status": { textContent: "" },
    "#result": { hidden: true },
    "#topic": { textContent: "" },
    "#draft": { textContent: "" },
  };
  runInNewContext(pageScript, { document: { querySelector: (selector) => elements[selector] }, fetch });
  return { elements, submit: () => elements.form.submit({ preventDefault() {} }) };
}

function ready(draft) {
  return Response.json({ status: "ready", topic: "delivery", draft });
}

test("очищает предыдущий черновик и сообщает о ручной проверке", async () => {
  const responses = [ready("Предыдущий черновик"), Response.json({ status: "manual_review", topic: null, draft: null })];
  const { elements, submit } = renderPage(async () => responses.shift());

  await submit();
  assert.equal(elements["#draft"].textContent, "Предыдущий черновик");
  assert.equal(elements["#result"].hidden, false);

  await submit();
  assert.equal(elements["#result"].hidden, true);
  assert.equal(elements["#draft"].textContent, "");
  assert.match(elements["#status"].textContent, /вручную/);
});

test("оставляет свежий черновик, если более ранний запрос завершается позже", async () => {
  const pending = [];
  const { elements, submit } = renderPage(() => new Promise((resolve) => pending.push(resolve)));

  const first = submit();
  const second = submit();
  pending[1](ready("Свежий черновик"));
  await second;
  pending[0](ready("Устаревший черновик"));
  await first;

  assert.equal(elements["#topic"].textContent, "Доставка");
  assert.equal(elements["#draft"].textContent, "Свежий черновик");
  assert.equal(elements["#result"].hidden, false);
});
