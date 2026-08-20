export const runtime = 'nodejs';

export async function POST(req) {
  const { message, conversation_id } = await req.json();
  const apiKey = process.env.DIFY_API_KEY;
  const apiUrl = process.env.DIFY_API_URL || 'http://localhost/v1/chat-messages';

  if (!apiKey) {
    return new Response('DIFY_API_KEY 未配置', { status: 500 });
  }

  const body = {
    inputs: {},
    query: message,
    response_mode: 'streaming',
    user: 'phase2-web-user', // Dify 要求的用户标识，任意固定字符串
    ...(conversation_id ? { conversation_id } : {}),
  };

  // 跨 chunk 过滤 DeepSeek 的 <think>…</think> 推理标签
let inThink = false;
let pending = '';
function cleanDelta(raw) {
  let s = pending + raw;
  pending = '';
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (!inThink) {
      const open = s.indexOf('<think>', i);
      if (open !== -1) {
        out += s.slice(i, open);
        inThink = true;
        i = open + '<think>'.length;
        continue;
      }
      const lastLt = s.lastIndexOf('<');
      if (lastLt > i && s.length - lastLt <= 7) {
        pending = s.slice(lastLt);
        out += s.slice(i, lastLt);
      } else {
        out += s.slice(i);
      }
      break;
    } else {
      const close = s.indexOf('</think>', i);
      if (close !== -1) {
        inThink = false;
        i = close + '</think>'.length;
        continue;
      }
      const lastLt = s.lastIndexOf('<');
      if (lastLt > i && s.length - lastLt <= 8) {
        pending = s.slice(lastLt);
      }
      break; // 思考块内容全部丢弃
    }
  }
  return out;
}

  const upstream = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!upstream.ok || !upstream.body) {
    return new Response('Dify 上游错误: ' + upstream.status, { status: 502 });
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let convId = conversation_id || '';
  let sources = [];

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event, data) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n\n')) !== -1) {
          const chunk = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const dataLine = chunk.split('\n').find((l) => l.startsWith('data:'));
          if (!dataLine) continue;
          const jsonStr = dataLine.slice(5).trim();
          if (!jsonStr || jsonStr === '[DONE]') continue;
          let data;
          try { data = JSON.parse(jsonStr); } catch { continue; }
          if (data.conversation_id) convId = data.conversation_id;
          if (data.retriever_resources && data.retriever_resources.length) {
            sources = data.retriever_resources;
          }
          if (data.answer) {
            const clean = cleanDelta(data.answer);
            if (clean) send('delta', { answer: clean });
          }
        }
      }
      send('meta', { conversation_id: convId, sources });
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
}
