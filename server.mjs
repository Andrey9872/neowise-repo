import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { classify } from "./mock-ai.mjs";

const html = await readFile(new URL("./index.html", import.meta.url));
const topics = new Set(["delivery", "pricing", "other"]);
const modelTimeoutMs = 300;
const manualReview = { status: "manual_review", topic: null, draft: null };

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readText(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);

  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return typeof body?.text === "string" ? body.text.trim() : "";
  } catch {
    return "";
  }
}

async function triage(text) {
  const controller = new AbortController();
  let timer;

  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("Model timed out"));
      }, modelTimeoutMs);
    });
    const output = await Promise.race([classify(text, { signal: controller.signal }), timeout]);
    const result = JSON.parse(output);
    const draft = typeof result?.draft === "string" ? result.draft.trim() : "";

    if (!topics.has(result?.topic) || !draft) return manualReview;
    return { status: "ready", topic: result.topic, draft };
  } catch {
    return manualReview;
  } finally {
    clearTimeout(timer);
  }
}

export const server = createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/") {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(html);
    return;
  }
  if (request.method !== "POST" || request.url !== "/api/triage") {
    return json(response, 404, { status: "not_found" });
  }
  try {
    const text = await readText(request);
    if (!text) return json(response, 400, { status: "invalid_input" });
    return json(response, 200, await triage(text));
  } catch {
    json(response, 500, { status: "server_error" });
  }
}).listen(Number(process.env.PORT || 3000), "127.0.0.1");
