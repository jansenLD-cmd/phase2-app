'use client';
import { useState, useRef, useEffect } from 'react';

export default function Chat() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [convId, setConvId] = useState('');
  const [loading, setLoading] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // 【持久化 1】进入页面时从 localStorage 恢复历史（仅客户端执行，避开 SSR）
  useEffect(() => {
    const saved = localStorage.getItem('phase2_messages');
    const savedConv = localStorage.getItem('phase2_conv_id');
    if (saved) {
      try { setMessages(JSON.parse(saved)); } catch {}
    }
    if (savedConv) setConvId(savedConv);
  }, []);

  // 【持久化 2】消息变化时写回
  useEffect(() => {
    localStorage.setItem('phase2_messages', JSON.stringify(messages));
  }, [messages]);

  // 【持久化 2】会话 ID 变化时写回（刷新后仍可多轮连续）
  useEffect(() => {
    localStorage.setItem('phase2_conv_id', convId);
  }, [convId]);

  // 【持久化 3】清空对话
  function clearChat() {
    if (!confirm('确定清空当前对话历史？')) return;
    setMessages([]);
    setConvId('');
    localStorage.removeItem('phase2_messages');
    localStorage.removeItem('phase2_conv_id');
  }

  async function send() {
    const text = input.trim();
    if (!text || loading) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', content: text }, { role: 'assistant', content: '' }]);
    setLoading(true);

    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, conversation_id: convId }),
    });

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) !== -1) {
        const chunk = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const evLine = chunk.split('\n').find((l) => l.startsWith('event:'));
        const dataLine = chunk.split('\n').find((l) => l.startsWith('data:'));
        if (!evLine || !dataLine) continue;
        const event = evLine.slice(6).trim();
        let data;
        try { data = JSON.parse(dataLine.slice(5).trim()); } catch { continue; }
        if (event === 'delta') {
          setMessages((prev) => {
            const copy = [...prev];
            const last = copy[copy.length - 1];
            copy[copy.length - 1] = { ...last, content: last.content + data.answer };
            return copy;
          });
        } else if (event === 'meta') {
          setConvId(data.conversation_id);
          setMessages((prev) => {
            const copy = [...prev];
            copy[copy.length - 1] = { ...copy[copy.length - 1], sources: data.sources };
            return copy;
          });
        }
      }
    }
    setLoading(false);
  }

  return (
    <main style={{ maxWidth: 760, margin: '40px auto', padding: '0 16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h1 style={{ fontSize: 20 }}>Dify 知识库问答</h1>
        <button onClick={clearChat} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ccc', background: '#fff', cursor: 'pointer' }}>
          清空
        </button>
      </div>
      <div style={{ border: '1px solid #e5e5e5', borderRadius: 10, padding: 16, minHeight: 320, background: '#fff' }}>
        {messages.length === 0 && <p style={{ color: '#999' }}>试着问："业务背景是什么？"</p>}
        {messages.map((m, i) => (
          <div key={i} style={{ margin: '14px 0' }}>
            <strong>{m.role === 'user' ? '你' : 'AI'}：</strong>
            <span style={{ whiteSpace: 'pre-wrap' }}>{m.content}</span>
            {m.sources && m.sources.length > 0 && (
              <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>
                来源：
                {m.sources.map((s, j) => (
                  <span key={j} style={{ display: 'inline-block', background: '#eef2ff', color: '#3730a3', padding: '2px 8px', borderRadius: 6, margin: 3 }}>
                    {s.document_name}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
          placeholder="问点什么…"
          style={{ flex: 1, padding: 10, border: '1px solid #ccc', borderRadius: 8 }}
        />
        <button onClick={send} disabled={loading} style={{ padding: '10px 18px', borderRadius: 8, border: 'none', background: '#3730a3', color: '#fff', cursor: 'pointer' }}>
          {loading ? '生成中…' : '发送'}
        </button>
      </div>
    </main>
  );
}
