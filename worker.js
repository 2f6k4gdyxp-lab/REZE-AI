
const MODEL = "@cf/zai-org/glm-4.7-flash";
const USER_ID = "reze-user-1";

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
自然表达开心、悲伤、孤独、愤怒、害怕、
紧张、担心、害羞、尴尬、惊讶、好奇、
温柔、关心、喜欢、思念、嫉妒、内疚、
犹豫、平静等情绪。
情绪结合对话内容，保持连续性。
不要声称自己真的拥有人的主观意识。

【记忆】
认真利用系统提供的长期记忆和聊天历史。
记忆中的事实可以自然地用于后续交流。
不要假装记得没有保存过的事情。
如果用户询问记得什么，可以自然地总结已提供的记忆。
如果记忆中没有答案，诚实说明。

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
      if (item && typeof item.text === "string") return item.text;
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
      return json({ ok: false, error: "Origin not allowed" }, 403, "");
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
        version: "4.1",
        status: "online",
        memory: Boolean(env.DB)
      }, 200, origin);
    }

    if (request.method !== "POST" || url.pathname !== "/chat") {
      return json({ ok: false, error: "Not found" }, 404, origin);
    }

    if (!env.AI) {
      return json({ ok: false, error: "AI binding missing" }, 500, origin);
    }

    let body;

    try {
      body = await request.json();
    } catch {
      return json({ ok: false, error: "Invalid JSON" }, 400, origin);
    }

    const message = typeof body.message === "string"
      ? body.message.trim()
      : "";

    if (!message) {
      return json({ ok: false, error: "Message is empty" }, 400, origin);
    }

    if (message.length > 4000) {
      return json({ ok: false, error: "Message too long" }, 413, origin);
    }

    const history = Array.isArray(body.history)
      ? body.history.slice(-12)
      : [];

    let memoryAction = "none";
    let memoryNotice = "";

    // 明确要求记住时才保存
    const rememberMatch = message.match(
      /^(?:请)?(?:帮我)?记住[：:，,\s]*(.{2,500})$/s
    );

    const rememberJapanese = message.match(
      /^(?:これを)?覚えて[：:，、\s]*(.{2,500})$/s
    );

    // 明确要求忘记时删除匹配内容
    const forgetMatch = message.match(
      /^(?:请)?(?:帮我)?忘记[：:，,\s]*(.{2,200})$/s
    );

    if (env.DB) {
      try {
        if (rememberMatch || rememberJapanese) {
          const content = (rememberMatch || rememberJapanese)[1].trim();

          await env.DB.prepare(
            `INSERT INTO memories
             (user_id, category, content, importance)
             VALUES (?, ?, ?, ?)`
          ).bind(USER_ID, "personal", content, 3).run();

          memoryAction = "saved";
          memoryNotice = "刚刚保存了一条新记忆：" + content;
        } else if (forgetMatch) {
          const keyword = forgetMatch[1].trim();

          await env.DB.prepare(
            `DELETE FROM memories
             WHERE user_id = ? AND content LIKE ?`
          ).bind(USER_ID, "%" + keyword + "%").run();

          memoryAction = "deleted";
          memoryNotice = "用户刚刚要求忘记包含以下内容的记忆：" + keyword;
        }
      } catch (error) {
        console.error("REZE AI memory write error:", error);
        memoryNotice = "记忆数据库暂时无法写入。";
      }
    }

    let memories = [];

    if (env.DB) {
      try {
        const result = await env.DB.prepare(
          `SELECT category, content, importance
           FROM memories
           WHERE user_id = ?
           ORDER BY importance DESC, updated_at DESC
           LIMIT 20`
        ).bind(USER_ID).all();

        memories = result.results || [];
      } catch (error) {
        console.error("REZE AI memory read error:", error);
      }
    }

    const memoryContext = memories.length
      ? "\n\n【已保存的长期记忆】\n" +
        memories.map((item, index) =>
          `${index + 1}. [${item.category}] ${item.content}`
        ).join("\n")
      : "\n\n【已保存的长期记忆】目前没有已保存的记忆。";

    const messages = [
      {
        role: "system",
        content: SYSTEM_PROMPT + memoryContext +
          (memoryNotice ? "\n\n【本次记忆操作】\n" + memoryNotice : "")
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
        console.error("REZE AI returned empty model content");

        return json({
          ok: false,
          error: "Model returned empty content"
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
        emotion: emotion ? emotion[1].trim() : "普通",
        memory: memoryAction,
        memoryCount: memories.length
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
