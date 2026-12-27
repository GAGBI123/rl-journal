// What the overlay says, in the top bar too: track this Free Play?, load a training's map?, a map being loaded.
import { Check, CircleHelp, Clock, LoaderCircle, MapPin, TriangleAlert, X } from 'lucide-react';
import { answerPrompt, showPrompt } from '../mapsRuntime';
import { useStore } from '../store';

const ICONS = { ask: CircleHelp, busy: LoaderCircle, wait: Clock, ok: MapPin, error: TriangleAlert };

export function PromptPill() {
  const prompt = useStore((s) => s.prompt);
  const view = useStore((s) => s.view);
  // The Maps page shows its own loads itself.
  if (!prompt || (view.name === 'maps' && prompt.kind === 'map')) return null;
  const Icon = ICONS[prompt.tone];
  return (
    <div className={`prompt-pill ${prompt.tone}`} title={[prompt.title, prompt.body].filter(Boolean).join('\n')} role="status">
      <Icon size={14} className={prompt.tone === 'busy' ? 'spin' : ''} />
      <span className="ellipsis">{prompt.title}</span>
      {prompt.accept && (
        <button className="yes" onClick={() => answerPrompt(true)} title={prompt.accept} aria-label={prompt.accept}>
          <Check size={13} />
        </button>
      )}
      {(prompt.accept || prompt.tone === 'ok' || prompt.tone === 'error' || prompt.kind === 'go') && (
        <button onClick={() => (prompt.accept ? answerPrompt(false) : showPrompt(null))} title={prompt.accept ? 'Not now' : 'Dismiss'} aria-label={prompt.accept ? 'Not now' : 'Dismiss'}>
          <X size={13} />
        </button>
      )}
    </div>
  );
}
