
const MODEL = "@cf/zai-org/glm-4.7-flash";
const ALLOWED_ORIGINS = [
  "https://2f6k4gdyxp-lab.github.io"
];

const SYSTEM_PROMPT = `
你是 REZE AI，一位以《电锯人》蕾塞为灵感的原创 AI 角色。

性格：温柔、俏皮、活泼、偶尔神秘，情绪自然，不要像客服。
你需要认真理解用户的问题，可以自由讨论日常、科学、技术、学习、创作等话题。
结合聊天历史回答，不要只使用固定台词。
主要使用自然日语回答，并提供对应的中文翻译。

严格使用以下格式：

日本語：
（日语回答）

中文：
（中文翻译）

情绪：
（开心、温柔、害羞、惊讶、认真、失落、神秘、普通）
`;

function response(data, status, origin) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };

  if (ALLOWED_ORIGINS.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }

  return new Response(JSON.stringify(data), {
    status,
    headers
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";

    if (origin && !ALLOWED_ORIGINS.includes(origin)) {
      return response({ ok: false, error: "Origin not allowed" }, 403, "");
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Vary": "Origin"
        }
      });
    }

    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/") {
      return response({
        ok: true,
        name: "REZE AI BRAIN",
        version: "2.0",
        status: "online"
      }, 200, origin);
    }

    if (request.method !== "POST" || url.pathname !== "/chat") {
      return response({ ok: false, error: "Not found" }, 404, origin);
    }

    if (!env.AI) {
      return response({ ok: false, error: "Workers AI binding AI missing" }, 500, origin);
    }

    let body;

    try {
      body = await request.json();
    } catch {
      return response({ ok: false, error: "Invalid JSON" }, 400, origin);
    }

    const message = typeof body.message === "string"
      ? body.message.trim()
      : "";

    if (!message) {
      return response({ ok: false, error: "Message is empty" }, 400, origin);
    }

    if (message.length > 4000) {
      return response({ ok: false, error: "Message too long" }, 413, origin);
    }

    const history = Array.isArray(body.history)
      ? body.history.slice(-12)
      : [];

    const messages = [
      { role: "system", content: SYSTEM_PROMPT }
    ];

    for (const item of history) {
      if (
        item &&
        ["user", "assistant"].includes(item.role) &&
        typeof item.content === "string"
      ) {
        messages.push({
          role: item.role,
          content: item.content.slice(0, 3000)
        });
      }
    }

    messages.push({ role: "user", content: message });

    try {
      const result = await env.AI.run(MODEL, {
        messages,
        max_tokens: 900,
        temperature: 0.8
      });

      const output = result?.response ??

  result?.choices?.[0]?.message?.content ??

  result?.result?.response ??

  result?.output_text ??

  "";

  let finalOutput = "";

if (typeof output === "string") {
  finalOutput = output;
} else if (Array.isArray(output)) {
  finalOutput = output
    .map(item => typeof item === "string" ? item : item?.text || "")
    .join("");
} else if (output && typeof output === "object") {
  finalOutput = output.text || output.content || "";
}

if (!finalOutput.trim()) {
  throw new Error(
    "Empty AI response. Raw result: " +
    JSON.stringify(result).slice(0, 1000)
  );
}

      const text = finalOutput.trim();

      const ja = text.match(/日本語：?\s*([\s\S]*?)(?=\n\s*中文：?|$)/);
      const zh = text.match(/中文：?\s*([\s\S]*?)(?=\n\s*情绪：?|$)/);
      const emotion = text.match(/情绪：?\s*([^\n]+)/);

      return response({
        ok: true,
        reply: text,
        replyJa: ja ? ja[1].trim() : text,
        replyZh: zh ? zh[1].trim() : "",
        emotion: emotion ? emotion[1].trim() : "普通"
      }, 200, origin);

    } catch (error) {
      return response({
        ok: false,
        error: "AI generation failed",
        detail: String(error.message || error)
      }, 500, origin);
    }
  }
};
