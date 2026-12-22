export type ProviderId = 'dev' | 'nvidia';
export const PROVIDERS = {
  dev: { title: 'Developer AI', keyLabel: 'Ключ OpenRouter',
    models: ['nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3.5-super-vl'] },
  nvidia: { title: 'NVIDIA AI', keyLabel: 'Ключ NVIDIA',
    models: ['nvidia/nemotron-3-super-120b-a12b', 'nvidia/nemotron-3.5-super-vl-120b-a12b'] },
};
export interface Message { role: 'user' | 'assistant'; content: string; reasoning?: string; tokens?: number; error?: string }
export interface Chunk { id: string; text: string; reasoning: string; tokens?: number }
declare global {
  interface Window { api: {
    hasKey(p: ProviderId): Promise<boolean>;
    saveKey(p: ProviderId, key: string): Promise<string>;
    send(r: { id: string; provider: ProviderId; model: string; messages: { role: string; content: string }[] }): Promise<{ error?: string }>;
    stop(id: string): void;
    onChunk(cb: (c: Chunk) => void): () => void;
  } }
}
