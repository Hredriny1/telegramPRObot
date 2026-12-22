// Блоки кода ``` с кнопкой копирования, остальное обычным текстом
export function Text({ value }: { value: string }) {
  return <>{value.split('```').map((part, i) => {
    if (i % 2 === 0) return <span key={i}>{part}</span>;
    const code = part.replace(/^[^\n]*\n/, '');
    return <div className="code" key={i}>
      <button onClick={() => navigator.clipboard.writeText(code)}>Копировать</button>
      <pre>{code}</pre>
    </div>;
  })}</>;
}
