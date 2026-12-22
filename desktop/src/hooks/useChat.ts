import { useEffect, useRef, useState } from 'react';
import type { Message, ProviderId } from '../api/providers';

const load = (k: string): Message[] => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; } };

export function useChat(provider: ProviderId, model: string) {
  const storeKey = `history:${provider}`;
  const [messages, setMessages] = useState(() => load(storeKey));
  const [busy, setBusy] = useState(false);
  const current = useRef('');

  useEffect(() => { try { localStorage.setItem(storeKey, JSON.stringify(messages)); } catch { /* переполнено */ } }, [messages, storeKey]);

  const patch = (fn: (m: Message) => Message) =>
    setMessages(list => list.length ? [...list.slice(0, -1), fn(list[list.length - 1])] : list);

  useEffect(() => window.api.onChunk(c => {
    if (c.id !== current.current) return;
    patch(m => ({ ...m, content: m.content + c.text, reasoning: (m.reasoning || '') + c.reasoning, tokens: c.tokens ?? m.tokens }));
  }), []);

  const send = async (text: string) => {
    if (busy) return;
    const context = [...messages.filter(m => m.content && !m.error), { role: 'user' as const, content: text }]
      .map(({ role, content }) => ({ role, content }));
    const id = crypto.randomUUID();
    current.current = id;
    setBusy(true);
    setMessages(list => [...list, { role: 'user', content: text }, { role: 'assistant', content: '' }]);
    const { error } = await window.api.send({ id, provider, model, messages: context });
    if (error && current.current === id) patch(m => ({ ...m, error }));
    setBusy(false);
  };
  const stop = () => window.api.stop(current.current);
  const clear = () => { stop(); current.current = ''; setMessages([]); };
  return { messages, busy, send, stop, clear };
}
