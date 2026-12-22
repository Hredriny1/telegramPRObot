import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Plus, Trash2, ArrowUp, Square, KeyRound } from 'lucide-react';
import { PROVIDERS, ProviderId, Message } from './api/providers';
import { Text } from './components/Text';
import './styles.css';

interface Conv { id: string; title: string; model: string; messages: Message[] }
const ids = Object.keys(PROVIDERS) as ProviderId[];
const providerOf = (m: string) => m.split('|') as [ProviderId, string];
const fresh = (model = `dev|${PROVIDERS.dev.models[0]}`): Conv => ({ id: crypto.randomUUID(), title: 'Новый чат', model, messages: [] });
const load = (): Conv[] => {
  try { const v = JSON.parse(localStorage.getItem('convs') || '[]'); return v.length ? v : [fresh()]; } catch { return [fresh()]; }
};

function Keys() {
  const [values, setValues] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<Record<string, string>>({});
  useEffect(() => { ids.forEach(p => window.api.hasKey(p).then(h => setStatus(s => ({ ...s, [p]: h ? 'сохранён' : 'не задан' })))); }, []);
  const save = async (p: ProviderId) => {
    const key = (values[p] || '').trim();
    const error = await window.api.saveKey(p, key);
    setStatus(s => ({ ...s, [p]: error || (key ? 'сохранён' : 'удалён') }));
    setValues(v => ({ ...v, [p]: '' }));
  };
  return <div className="keys">{ids.map(p => <label key={p}>{PROVIDERS[p].keyLabel}: {status[p]}
    <span><input type="password" value={values[p] || ''} onChange={e => setValues({ ...values, [p]: e.target.value })} />
      <button onClick={() => save(p)} title="Пустое поле удаляет ключ">Сохранить</button></span></label>)}</div>;
}

function App() {
  const [convs, setConvs] = useState(load);
  const [activeId, setActive] = useState(convs[0].id);
  const [busyId, setBusy] = useState('');
  const [query, setQuery] = useState('');
  const [text, setText] = useState('');
  const [keys, setKeys] = useState(false);
  const request = useRef({ id: '', conv: '' });
  const end = useRef<HTMLDivElement>(null);
  const conv = convs.find(c => c.id === activeId) || convs[0];

  useEffect(() => { try { localStorage.setItem('convs', JSON.stringify(convs)); } catch { /* переполнено */ } }, [convs]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [conv.messages.length, activeId]);

  const update = (id: string, fn: (c: Conv) => Conv) => setConvs(list => list.map(c => c.id === id ? fn(c) : c));
  const patch = (id: string, fn: (m: Message) => Message) =>
    update(id, c => ({ ...c, messages: [...c.messages.slice(0, -1), fn(c.messages[c.messages.length - 1])] }));

  useEffect(() => window.api.onChunk(ch => {
    if (ch.id !== request.current.id) return;
    patch(request.current.conv, m => ({ ...m, content: m.content + ch.text, reasoning: (m.reasoning || '') + ch.reasoning, tokens: ch.tokens ?? m.tokens }));
  }), []);

  const send = async () => {
    const value = text.trim();
    if (!value || busyId) return;
    const [provider, model] = providerOf(conv.model);
    const messages = [...conv.messages.filter(m => m.content && !m.error), { role: 'user' as const, content: value }]
      .map(({ role, content }) => ({ role, content }));
    const id = crypto.randomUUID();
    request.current = { id, conv: conv.id };
    setText(''); setBusy(conv.id);
    update(conv.id, c => ({ ...c, title: c.messages.length ? c.title : value.slice(0, 40),
      messages: [...c.messages, { role: 'user', content: value }, { role: 'assistant', content: '' }] }));
    const { error } = await window.api.send({ id, provider, model, messages });
    if (error) patch(request.current.conv, m => ({ ...m, error }));
    setBusy('');
  };
  const add = () => { const c = fresh(conv.model); setConvs([c, ...convs]); setActive(c.id); };
  const remove = (id: string) => {
    if (!confirm('Удалить этот чат?')) return;
    if (id === busyId) { window.api.stop(request.current.id); request.current.id = ''; }
    const rest = convs.filter(c => c.id !== id);
    const next = rest.length ? rest : [fresh()];
    setConvs(next);
    if (id === activeId) setActive(next[0].id);
  };

  return <div className="app">
    <aside>
      <div className="brand">Kontur</div>
      <button onClick={add}><Plus size={15} /> Новый чат</button>
      <input placeholder="Поиск по чатам" value={query} onChange={e => setQuery(e.target.value)} />
      <nav>{convs.filter(c => (c.title + c.messages.map(m => m.content).join(' ')).toLowerCase().includes(query.toLowerCase())).map(c =>
        <div key={c.id} className={c.id === conv.id ? 'item on' : 'item'}>
          <button onClick={() => setActive(c.id)}>{c.title}</button>
          <button onClick={() => remove(c.id)} title="Удалить"><Trash2 size={13} /></button>
        </div>)}</nav>
      {keys && <Keys />}
      <button onClick={() => setKeys(!keys)}><KeyRound size={15} /> Ключи API</button>
    </aside>
    <main>
      <header>{conv.title}</header>
      <section>
        {!conv.messages.length && <p className="muted">Выберите модель под полем ввода и напишите вопрос.</p>}
        {conv.messages.map((m, i) => <article key={i} className={m.role}>
          <b>{m.role === 'user' ? 'Вы' : 'Ответ'}</b>
          {(m.reasoning || m.tokens) ? <details><summary>Рассуждения {m.tokens ? `(${m.tokens} токенов)` : ''}</summary>{m.reasoning}</details> : null}
          <Text value={m.content} />
          {m.error && <div className="error">{m.error}</div>}
          {busyId === conv.id && i === conv.messages.length - 1 && <div className="muted">Генерация...</div>}
        </article>)}
        <div ref={end} />
      </section>
      <footer>
        <textarea rows={3} value={text} placeholder="Ваш вопрос" onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
        <div>
          <select value={conv.model} onChange={e => update(conv.id, c => ({ ...c, model: e.target.value }))}>
            {ids.map(p => <optgroup key={p} label={PROVIDERS[p].title}>
              {PROVIDERS[p].models.map(m => <option key={m} value={`${p}|${m}`}>{m}</option>)}</optgroup>)}
          </select>
          <button className="send" onClick={busyId ? () => window.api.stop(request.current.id) : send} title={busyId ? 'Остановить' : 'Отправить'}>
            {busyId ? <Square size={15} /> : <ArrowUp size={17} />}</button>
        </div>
      </footer>
    </main>
  </div>;
}
createRoot(document.getElementById('root')!).render(<App />);
