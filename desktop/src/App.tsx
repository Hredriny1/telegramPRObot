import React, { useState } from 'react';
import { MessageSquare, Database, Settings } from 'lucide-react';

export default function App() {
  const [view, setView] = useState<'nvidia' | 'dev' | 'tables'>('nvidia');

  return (
    <div className="flex h-screen bg-[#0b0c12] text-white">
      <aside className="w-16 bg-[#0f1119] border-r border-white/10 flex flex-col items-center py-4 gap-4">
        <button onClick={() => setView('nvidia')} className={`p-3 rounded-xl ${view === 'nvidia' ? 'bg-indigo-600' : 'hover:bg-white/5'}`}>
          <MessageSquare size={20} />
        </button>
        <button onClick={() => setView('dev')} className={`p-3 rounded-xl ${view === 'dev' ? 'bg-cyan-600' : 'hover:bg-white/5'}`}>
          <MessageSquare size={20} />
        </button>
        <button onClick={() => setView('tables')} className={`p-3 rounded-xl ${view === 'tables' ? 'bg-emerald-600' : 'hover:bg-white/5'}`}>
          <Database size={20} />
        </button>
        <div className="mt-auto">
          <button className="p-3 rounded-xl hover:bg-white/5">
            <Settings size={20} />
          </button>
        </div>
      </aside>

      <main className="flex-1 flex flex-col">
        <header className="h-12 border-b border-white/10 flex items-center px-6 text-sm font-medium">
          {view === 'nvidia' && 'NVIDIA AI'}
          {view === 'dev' && 'Dev AI (Supabase)'}
          {view === 'tables' && 'Supabase Tables'}
        </header>

        <div className="flex-1 p-6 overflow-auto">
          {view === 'nvidia' && <div className="text-center text-white/60 mt-20">NVIDIA AI chat (OpenRouter) — coming next</div>}
          {view === 'dev' && <div className="text-center text-white/60 mt-20">Dev AI with beautiful responses + ban/list commands</div>}
          {view === 'tables' && <div className="text-center text-white/60 mt-20">Supabase table viewer (user_start, bans)</div>}
        </div>
      </main>
    </div>
  );
}
