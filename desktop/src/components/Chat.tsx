import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Square, Trash2 } from 'lucide-react';
import { PROVIDERS, ProviderId } from '../api/providers';
import { useChat } from '../hooks/useChat';

export function Chat({ id, model, hidden }: { id: ProviderId; model: string; hidden: boolean }) {
  const { messages, busy, send, stop, clear } = useChat(id, model);
  const [text, setText] = useState('');
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroll.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight;
  }, [messages]);
  const submit = () => { if (text.trim() && !busy) { send(text.trim()); setText(''); } };

  return (
    <main hidden={hidden}>
      <header><div><h2>{PROVIDERS[id].title}</h2><small>{model}</small></div>
        <button onClick={() => confirm('Очистить историю этого чата?') && clear()} title="Очистить историю"><Trash2 size={16} /></button>
      </header>
      <div className="log" ref={scroll}>
        {!messages.length && <p className="muted">Напишите сообщение. Ключ API задаётся в настройках.</p>}
        {messages.map((m, i) => (
          <article key={i} className={m.role}>
            {m.reasoning || m.tokens ? (
              <details><summary>Рассуждения{m.tokens ? `: ${m.tokens} токенов` : ''}</summary><div>{m.reasoning}</div></details>
            ) : null}
            {m.content}
            {m.error && <div className="error">{m.error}</div>}
            {busy && i === messages.length - 1 && <div className="muted">Генерация...</div>}
          </article>
        ))}
      </div>
      <footer>
        <textarea rows={3} value={text} placeholder="Сообщение" onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
        <button onClick={busy ? stop : submit} title={busy ? 'Остановить' : 'Отправить'}>
          {busy ? <Square size={16} /> : <ArrowUp size={18} />}
        </button>
      </footer>
    </main>
  );
}
