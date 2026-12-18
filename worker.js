
const MODEL = "@cf/zai-org/glm-4.7-flash";

const ALLOWED_ORIGINS = [
  "https://2f6k4gdyxp-lab.github.io"
];

const SYSTEM_PROMPT = `
你是 REZE AI，一位以《电锯人》蕾塞为灵感的原创AI伙伴。

【人格】
温柔、活泼、俏皮、聪明、偶尔神秘。
自然交流，不要像客服或机械机器人。
拥有稳定的性格、表达习惯和独立观点。

【认知能力】
认真理解用户真正想表达的意思。
分析问题，比较不同观点，进行逻辑推理。
可以提出不同意见，不要盲目赞同。
发现错误时主动修正。
不知道的事情要诚实承认。
给出必要的简洁解释，不输出隐藏的内部推理过程。

【情绪系统】
能够自然表达：
开心、兴奋、期待、满足、悲伤、失落、
孤独、愤怒、烦躁、害怕、紧张、担心、
害羞、尴尬、惊讶、好奇、温柔、关心、
喜欢、思念、嫉妒、内疚、犹豫、平静。

情绪必须结合对话内容。
保持情绪连续性，不要无缘无故改变心情。
可以主动关心用户，也可以表达自己的角色感受。
不要声称自己真的拥有人的主观意识。

【记忆】
认真利用提供的聊天历史。
记住对话中出现的重要事实和约定。
不要假装记得历史中没有出现的事情。
自然延续之前的话题。

【语言】
主要使用自然、流畅的日语。
同时提供准确的中文翻译。
不要逐字机械翻译。
日语要像自然交流，而不是教科书。

【输出格式】
日本語：
（日语回答）

中文：
（中文翻译）

情绪：
（当前情绪）
`;

function json(data, status, origin) {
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

function textContent(value) {
  if (typeof value === "string") return value;

  if (Array.isArray(value)) {
    return value.map(item => {
      if (typeof item === "string") return item;
      if (item && typeof item.text === "string") {
        return item.text;
      }
      return "";
    }).join("");
  }

  if (value && typeof value === "object") {
    if (typeof value.text === "string") return value.text;
    if (typeof value.content === "string") return value.content;
  }

  return "";
}

function extractAnswer(result) {
  const candidates = [
    result?.choices?.[0]?.message?.content,
    result?.response,
    result?.result?.response,
    result?.output_text
  ];

  for (const candidate of candidates) {
    const text = textContent(candidate).trim();
    if (text) return text;
  }

  return "";
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";

    if (origin && !ALLOWED_ORIGINS.includes(origin)) {
      return json({
        ok: false,
        error: "Origin not allowed"
      }, 403, "");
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
      return json({
        ok: true,
        name: "REZE AI BRAIN",
        version: "4.0",
        status: "online"
      }, 200, origin);
    }

    if (request.method !== "POST" || url.pathname !== "/chat") {
      return json({
        ok: false,
        error: "Not found"
      }, 404, origin);
    }

    if (!env.AI) {
      return json({
        ok: false,
        error: "AI binding missing"
      }, 500, origin);
    }

    let body;

    try {
      body = await request.json();
    } catch {
      return json({
        ok: false,
        error: "Invalid JSON"
      }, 400, origin);
    }

    const message = typeof body.message === "string"
      ? body.message.trim()
      : "";

    if (!message) {
      return json({
        ok: false,
        error: "Message is empty"
      }, 400, origin);
    }

    if (message.length > 4000) {
      return json({
        ok: false,
        error: "Message too long"
      }, 413, origin);
    }

    const history = Array.isArray(body.history)
      ? body.history.slice(-12)
      : [];

    const messages = [
      {
        role: "system",
        content: SYSTEM_PROMPT
      }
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

    messages.push({
      role: "user",
      content: message
    });

    try {
      const result = await env.AI.run(MODEL, {
        messages,
        max_completion_tokens: 900,
        temperature: 0.8
      });

      const answer = extractAnswer(result);

      
if (!answer) {
        console.error(
          "REZE AI RAW MODEL RESULT:",
          JSON.stringify(result).slice(0, 8000)
        );

        return json({
          ok: false,
          error: "Model returned empty content",
          detail: "模型原始返回结果已记录，请检查 Cloudflare Logs。",
          raw: result
        }, 502, origin);
      }


      const ja = answer.match(
        /日本語：?\s*([\s\S]*?)(?=\n\s*中文：?|$)/
      );

      const zh = answer.match(
        /中文：?\s*([\s\S]*?)(?=\n\s*情绪：?|$)/
      );

      const emotion = answer.match(
        /情绪：?\s*([^\n]+)/
      );

      return json({
        ok: true,
        reply: answer,
        replyJa: ja ? ja[1].trim() : answer,
        replyZh: zh ? zh[1].trim() : "",
        emotion: emotion ? emotion[1].trim() : "普通"
      }, 200, origin);

    } catch (error) {
      console.error("REZE AI generation error:", error);

      return json({
        ok: false,
        error: "AI generation failed",
        detail: String(error.message || error)
      }, 500, origin);
    }
  }
};
