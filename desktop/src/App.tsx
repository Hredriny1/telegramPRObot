import React, { useState, useEffect, useRef } from 'react';
import { MessageSquare, Database, Settings, Send, Plus } from 'lucide-react';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  time?: string;
}

declare global {
  interface Window {
    api: {
      askNvidia: (messages: any[]) => Promise<{ text?: string; error?: string }>;
      devCommand: (cmd: string) => Promise<{ text?: string; error?: string }>;
      getTable: (table: string) => Promise<{ rows?: any[]; error?: string }>;
    };
  }
}

export default function App() {
  const [view, setView] = useState<'nvidia' | 'dev' | 'tables'>('nvidia');
  const [nvidiaMsgs, setNvidiaMsgs] = useState<Message[]>([]);
  const [devMsgs, setDevMsgs] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [tables, setTables] = useState<any[]>([]);
  const [selectedTable, setSelectedTable] = useState('user_start');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [nvidiaMsgs, devMsgs]);

  const sendMessage = async () => {
    if (!input.trim() || loading) return;
    const text = input.trim();
    setInput('');
    setLoading(true);

    const userMsg: Message = { role: 'user', content: text, time: new Date().toLocaleTimeString() };
    if (view === 'nvidia') setNvidiaMsgs(m => [...m, userMsg]);
    else if (view === 'dev') setDevMsgs(m => [...m, userMsg]);

    try {
      let replyText = '';
      if (view === 'nvidia') {
        const history = [...nvidiaMsgs, userMsg].map(m => ({ role: m.role, content: m.content }));
        const res = await window.api.askNvidia(history);
        replyText = res.error || res.text || 'No response';
      } else {
        const res = await window.api.devCommand(text);
        replyText = res.error || res.text || 'No response';
      }

      const reply: Message = { role: 'assistant', content: replyText, time: new Date().toLocaleTimeString() };
      if (view === 'nvidia') setNvidiaMsgs(m => [...m, reply]);
      else setDevMsgs(m => [...m, reply]);
    } catch (e: any) {
      const errMsg: Message = { role: 'assistant', content: 'Error: ' + e.message, time: new Date().toLocaleTimeString() };
      if (view === 'nvidia') setNvidiaMsgs(m => [...m, errMsg]);
      else setDevMsgs(m => [...m, errMsg]);
    } finally {
      setLoading(false);
    }
  };

  const loadTables = async () => {
    const res = await window.api.getTable(selectedTable);
    if (res.rows) setTables(res.rows);
    else setTables([]);
  };

  useEffect(() => {
    if (view === 'tables') loadTables();
  }, [view, selectedTable]);

  const currentMsgs = view === 'nvidia' ? nvidiaMsgs : devMsgs;

  return (
    <div className="flex h-screen bg-[#0b0c12] text-white">
      <aside className="w-16 bg-[#0f1119] border-r border-white/10 flex flex-col items-center py-4 gap-3">
        <button onClick={() => setView('nvidia')} title="NVIDIA AI"
          className={`p-3 rounded-2xl transition ${view === 'nvidia' ? 'bg-indigo-600 shadow-lg' : 'hover:bg-white/5'}`}>
          <MessageSquare size={20} />
        </button>
        <button onClick={() => setView('dev')} title="Dev AI"
          className={`p-3 rounded-2xl transition ${view === 'dev' ? 'bg-cyan-600 shadow-lg' : 'hover:bg-white/5'}`}>
          <MessageSquare size={20} />
        </button>
        <button onClick={() => setView('tables')} title="Tables"
          className={`p-3 rounded-2xl transition ${view === 'tables' ? 'bg-emerald-600 shadow-lg' : 'hover:bg-white/5'}`}>
          <Database size={20} />
        </button>
        <div className="mt-auto">
          <button className="p-3 rounded-2xl hover:bg-white/5">
            <Settings size={20} />
          </button>
        </div>
      </aside>

      <main className="flex-1 flex flex-col">
        <header className="h-12 border-b border-white/10 flex items-center justify-between px-6">
          <span className="text-sm font-medium">
            {view === 'nvidia' && 'NVIDIA AI'}
            {view === 'dev' && 'Dev AI · Supabase'}
            {view === 'tables' && 'Supabase Tables'}
          </span>
          {(view === 'nvidia' || view === 'dev') && (
            <button onClick={() => view === 'nvidia' ? setNvidiaMsgs([]) : setDevMsgs([])}
              className="text-xs px-3 py-1 rounded-lg bg-white/5 hover:bg-white/10 flex items-center gap-1">
              <Plus size={14} /> New
            </button>
          )}
        </header>

        {view === 'tables' ? (
          <div className="flex-1 p-6 overflow-auto">
            <div className="flex gap-2 mb-4">
              {['user_start', 'bans'].map(t => (
                <button key={t} onClick={() => setSelectedTable(t)}
                  className={`px-4 py-1.5 rounded-lg text-sm ${selectedTable === t ? 'bg-emerald-600' : 'bg-white/5'}`}>
                  {t}
                </button>
              ))}
            </div>
            <div className="rounded-xl border border-white/10 overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-white/5 text-left">
                  <tr>
                    <th className="px-4 py-3">tg_id</th>
                    <th className="px-4 py-3">username</th>
                    <th className="px-4 py-3">started_at / reason</th>
                  </tr>
                </thead>
                <tbody>
                  {tables.map((row, i) => (
                    <tr key={i} className="border-t border-white/5 hover:bg-white/5">
                      <td className="px-4 py-3 font-mono">{row.tg_id}</td>
                      <td className="px-4 py-3">{row.username || '—'}</td>
                      <td className="px-4 py-3 text-white/60">{row.started_at || row.reason || '—'}</td>
                    </tr>
                  ))}
                  {tables.length === 0 && (
                    <tr><td colSpan={3} className="px-4 py-8 text-center text-white/40">No data or Supabase not configured</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-auto p-6 space-y-4">
              {currentMsgs.length === 0 && (
                <div className="text-center text-white/40 mt-32">
                  {view === 'nvidia' ? 'Write to NVIDIA AI' : 'Dev AI — try: list user_start or ban 123456 1d reason'}
                </div>
              )}
              {currentMsgs.map((m, i) => (
                <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[75%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-indigo-600'
                      : 'bg-white/5 border border-white/10'
                  }`}>
                    {m.content}
                    {m.time && <div className="text-[10px] opacity-50 mt-1">{m.time}</div>}
                  </div>
                </div>
              ))}
              <div ref={bottomRef} />
            </div>

            <div className="p-4 border-t border-white/10">
              <div className="flex gap-2">
                <input
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && sendMessage()}
                  placeholder={view === 'dev' ? 'list bans / ban id time reason' : 'Message NVIDIA AI...'}
                  className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm outline-none focus:border-indigo-500"
                />
                <button onClick={sendMessage} disabled={loading}
                  className="px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50">
                  <Send size={18} />
                </button>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
