import { useEffect, useState } from 'react';
import { PROVIDERS, ProviderId } from '../api/providers';

export function Settings({ id, model, onModel }: { id: ProviderId; model: string; onModel: (m: string) => void }) {
  const [key, setKey] = useState('');
  const [status, setStatus] = useState('');
  useEffect(() => { window.api.hasKey(id).then(h => setStatus(h ? 'Ключ сохранён' : 'Ключ не задан')); }, [id]);
  const save = async (value: string) => {
    setStatus('Проверка...');
    const error = await window.api.saveKey(id, value);
    setStatus(error || (value ? 'Ключ сохранён' : 'Ключ удалён'));
    setKey('');
  };
  const p = PROVIDERS[id];
  return (
    <div className="settings">
      <label>Модель<select value={model} onChange={e => onModel(e.target.value)}>
        {p.models.map(m => <option key={m}>{m}</option>)}
      </select></label>
      <label>{p.keyLabel}<input type="password" value={key} onChange={e => setKey(e.target.value)} /></label>
      <div className="row">
        <button onClick={() => key.trim() && save(key.trim())}>Сохранить</button>
        <button onClick={() => save('')}>Удалить</button>
      </div>
      <small>{status}</small>
    </div>
  );
}
