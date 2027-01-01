"use client";

import { useEffect, useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { comboTurnBlockAttrs } from '@/lib/articles/combo-turn';
import { createSafeInnerHTML } from '@/lib/sanitize-html';
import { COMBO_DESCRIPTION_MAX, COMBO_TITLE_MAX } from '@/lib/combos/combo-rules';

interface DeckOption { publicId: string; name: string }
interface GameOption { id: string; result: string; opponentHero?: string | null; playedAt?: string; totalTurns?: number | null }
interface TurnOption { turn: number; plays: number }

const selectClass =
  'w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 disabled:opacity-60';

const heroLabel = (id?: string | null) => (id ? id.replace(/_/g, ' ') : 'unknown hero');

async function getJson(url: string) {
  const res = await fetch(url);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'Something went wrong');
  return body;
}

/**
 * Deck → game → turn → preview → save. The browser only names the turn; the
 * server reads it from the game record (POST /api/combos).
 */
export function NewComboForm() {
  const router = useRouter();
  const uid = useId();
  const [decks, setDecks] = useState<DeckOption[] | null>(null);
  const [deckId, setDeckId] = useState('');
  const [games, setGames] = useState<GameOption[] | null>(null);
  const [resultId, setResultId] = useState('');
  const [turns, setTurns] = useState<TurnOption[] | null>(null);
  const [turn, setTurn] = useState('');
  const [snapshot, setSnapshot] = useState<any>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getJson('/api/decks')
      .then((body) => {
        const list = (body.decks ?? []) as Array<{ publicId?: string; name: string }>;
        setDecks(list.filter((d) => d.publicId).map((d) => ({ publicId: d.publicId!, name: d.name })));
      })
      .catch((e) => { setDecks([]); setError(e.message); });
  }, []);

  useEffect(() => {
    setGames(null); setResultId(''); setTurns(null); setTurn(''); setSnapshot(null);
    if (!deckId) return;
    let stale = false;
    getJson(`/api/decks/${encodeURIComponent(deckId)}/results?limit=100`)
      .then((body) => { if (!stale) setGames(body.data ?? []); })
      .catch((e) => { if (!stale) { setGames([]); setError(e.message); } });
    return () => { stale = true; };
  }, [deckId]);

  useEffect(() => {
    setTurns(null); setTurn(''); setSnapshot(null);
    if (!deckId || !resultId) return;
    let stale = false;
    setError(null);
    getJson(`/api/combos/preview?deckId=${encodeURIComponent(deckId)}&resultId=${encodeURIComponent(resultId)}`)
      .then((body) => { if (!stale) setTurns(body.data.turns); })
      .catch((e) => { if (!stale) { setTurns([]); setError(e.message); } });
    return () => { stale = true; };
  }, [deckId, resultId]);

  useEffect(() => {
    setSnapshot(null);
    if (!deckId || !resultId || !turn) return;
    let stale = false;
    setError(null);
    getJson(`/api/combos/preview?deckId=${encodeURIComponent(deckId)}&resultId=${encodeURIComponent(resultId)}&turn=${turn}`)
      .then((body) => { if (!stale) setSnapshot(body.data.snapshot); })
      .catch((e) => { if (!stale) setError(e.message); });
    return () => { stale = true; };
  }, [deckId, resultId, turn]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/combos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deckId, resultId, turn: Number(turn), title, description }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not save this combo');
      router.push(`/combos/${body.data.id}/edit`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save this combo');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="space-y-1">
        <Label htmlFor={`${uid}-deck`}>Deck</Label>
        <select id={`${uid}-deck`} className={selectClass} value={deckId} onChange={(e) => setDeckId(e.target.value)} disabled={!decks}>
          <option value="">{decks ? 'Choose a deck' : 'Loading your decks…'}</option>
          {decks?.map((d) => <option key={d.publicId} value={d.publicId}>{d.name}</option>)}
        </select>
        {decks?.length === 0 && <p className="text-sm text-gray-600 dark:text-gray-400">You have no decks yet.</p>}
      </div>

      {deckId && (
        <div className="space-y-1">
          <Label htmlFor={`${uid}-game`}>Game</Label>
          <select id={`${uid}-game`} className={selectClass} value={resultId} onChange={(e) => setResultId(e.target.value)} disabled={!games}>
            <option value="">{games ? 'Choose a game' : 'Loading games…'}</option>
            {games?.map((g) => (
              <option key={g.id} value={g.id}>
                {g.playedAt ? new Date(g.playedAt).toLocaleDateString() : 'Undated'} · {g.result === 'win' ? 'Win' : 'Loss'} vs {heroLabel(g.opponentHero)}
                {g.totalTurns ? ` · ${g.totalTurns} turns` : ''}
              </option>
            ))}
          </select>
          {games?.length === 0 && <p className="text-sm text-gray-600 dark:text-gray-400">This deck has no recorded games.</p>}
        </div>
      )}

      {resultId && (
        <div className="space-y-1">
          <Label htmlFor={`${uid}-turn`}>Turn</Label>
          <select id={`${uid}-turn`} className={selectClass} value={turn} onChange={(e) => setTurn(e.target.value)} disabled={!turns}>
            <option value="">{turns ? 'Choose a turn' : 'Reading the game…'}</option>
            {turns?.map((t) => <option key={t.turn} value={t.turn}>Turn {t.turn} · {t.plays} {t.plays === 1 ? 'play' : 'plays'}</option>)}
          </select>
        </div>
      )}

      {snapshot && (
        <>
          <div
            data-testid="new-combo-preview"
            dangerouslySetInnerHTML={createSafeInnerHTML('fab-combo-turn', comboTurnBlockAttrs({ snapshot }))}
          />
          <div className="space-y-1">
            <Label htmlFor={`${uid}-title`}>Title</Label>
            <Input id={`${uid}-title`} value={title} maxLength={COMBO_TITLE_MAX} required onChange={(e) => setTitle(e.target.value)} placeholder="Five Mechanoid swings off Hit the Gas" />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${uid}-description`}>What makes it work (optional)</Label>
            <Textarea id={`${uid}-description`} rows={3} value={description} maxLength={COMBO_DESCRIPTION_MAX} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </>
      )}

      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={!snapshot || !title.trim() || saving}>
          {saving ? 'Saving…' : 'Save combo'}
        </Button>
        <p className="text-sm text-gray-600 dark:text-gray-400">Next you can add captions and choose its key cards.</p>
      </div>
    </form>
  );
}
