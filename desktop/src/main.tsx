import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Settings as Gear } from 'lucide-react';
import { PROVIDERS, ProviderId } from './api/providers';
import { Chat } from './components/Chat';
import { Settings } from './components/Settings';
import './styles.css';

const ids: ProviderId[] = ['dev', 'nvidia'];
const saved = (id: ProviderId) => {
  const m = localStorage.getItem(`model:${id}`);
  return m && PROVIDERS[id].models.includes(m) ? m : PROVIDERS[id].models[0];
};

function App() {
  const [active, setActive] = useState<ProviderId>('dev');
  const [open, setOpen] = useState(false);
  const [models, setModels] = useState({ dev: saved('dev'), nvidia: saved('nvidia') });
  return (
    <div className="app">
      <aside>
        <h1>Chats</h1>
        {ids.map(id => <button key={id} className={active === id ? 'nav on' : 'nav'} onClick={() => setActive(id)}>{PROVIDERS[id].title}</button>)}
        <div className="bottom">
          {open && <Settings key={active} id={active} model={models[active]}
            onModel={m => { localStorage.setItem(`model:${active}`, m); setModels({ ...models, [active]: m }); }} />}
          <button onClick={() => setOpen(!open)} title="Настройки"><Gear size={17} /></button>
        </div>
      </aside>
      {ids.map(id => <Chat key={id} id={id} model={models[id]} hidden={active !== id} />)}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
