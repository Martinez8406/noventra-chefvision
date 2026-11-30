import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

type HelpQuestion = {
  id: string;
  q: string;
  a: string;
};

type Bubble = {
  key: string;
  role: 'user' | 'assistant';
  text: string;
};

function readQuestions(value: unknown): HelpQuestion[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is HelpQuestion =>
      !!item &&
      typeof item === 'object' &&
      typeof (item as HelpQuestion).id === 'string' &&
      typeof (item as HelpQuestion).q === 'string' &&
      typeof (item as HelpQuestion).a === 'string',
  );
}

export const HelpGuide: React.FC = () => {
  const { t } = useTranslation('help');
  const questions = readQuestions(t('questions', { returnObjects: true }));
  const [search, setSearch] = useState('');
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const threadRef = useRef<HTMLDivElement>(null);

  const query = search.trim().toLowerCase();
  const visible = questions.filter((item) => {
    if (!query) return true;
    return item.q.toLowerCase().includes(query) || item.a.toLowerCase().includes(query);
  });

  const ask = (item: HelpQuestion) => {
    setBubbles((prev) => [
      ...prev,
      { key: `${item.id}-q-${prev.length}`, role: 'user', text: item.q },
      { key: `${item.id}-a-${prev.length}`, role: 'assistant', text: item.a },
    ]);
    window.setTimeout(() => {
      threadRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 0);
  };

  return (
    <div className="bg-white rounded-[32px] border border-slate-100 shadow-sm p-6 sm:p-8 space-y-6">
      <p className="text-sm text-slate-500">{t('intro')}</p>

      {bubbles.length > 0 ? (
        <div ref={threadRef} className="space-y-3 max-h-[28rem] overflow-y-auto pr-1">
          {bubbles.map((bubble) => (
            <div
              key={bubble.key}
              className={`flex ${bubble.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[40rem] rounded-3xl px-4 py-3 text-sm leading-relaxed ${
                  bubble.role === 'user'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-50 text-slate-700 border border-slate-100'
                }`}
              >
                {bubble.role === 'assistant' ? (
                  <p className="mb-1 text-[10px] font-black uppercase tracking-widest text-slate-400">
                    {t('assistantName')}
                  </p>
                ) : null}
                <p>{bubble.text}</p>
              </div>
            </div>
          ))}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setBubbles([])}
              className="text-xs font-bold text-slate-400 hover:text-slate-700"
            >
              {t('clear')}
            </button>
          </div>
        </div>
      ) : null}

      <div>
        <label htmlFor="help-search" className="sr-only">
          {t('searchLabel')}
        </label>
        <input
          id="help-search"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t('searchPlaceholder')}
          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300"
        />
      </div>

      <div className="flex flex-wrap gap-2" role="list" aria-label={t('questionsLabel')}>
        {visible.length === 0 ? (
          <p className="text-sm text-slate-500">{t('emptySearch')}</p>
        ) : (
          visible.map((item) => (
            <button
              key={item.id}
              type="button"
              role="listitem"
              onClick={() => ask(item)}
              className="rounded-full border border-slate-200 bg-white px-4 py-2 text-left text-sm font-semibold text-slate-700 hover:border-slate-400 hover:bg-slate-50"
            >
              {item.q}
            </button>
          ))
        )}
      </div>
    </div>
  );
};
