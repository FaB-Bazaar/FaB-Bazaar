"use client";

// Deck Settings → "Send to": which connected apps (partner game clients such
// as Cintari) get this deck. One switch per app the player connected with
// access to their decks; each switch saves at once. Renders nothing when the
// player has no such app. See /api/decks/[deckId]/partner-shares.

import { useEffect, useState } from "react";
import { Label } from "@/components/ui/label";
import { SendToAppMark, SendToAppSwitch } from "./SendToAppSwitch";

interface PlayAppShare {
  client_id: string;
  name: string;
  site: string | null;
  shared: boolean;
}

export default function DeckSendToApps({ deckId, onChange }: {
  deckId: string;
  /** Called once a switch is saved, so a page showing the same state elsewhere (the deck list) can follow. */
  onChange?: (clientId: string, shared: boolean) => void;
}) {
  const [apps, setApps] = useState<PlayAppShare[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/decks/${deckId}/partner-shares`)
      .then(res => (res.ok ? res.json() : null))
      .then(body => { if (!cancelled) setApps(body?.data ?? []); })
      .catch(() => { if (!cancelled) setApps([]); });
    return () => { cancelled = true; };
  }, [deckId]);

  if (!apps || apps.length === 0) return null;

  const toggle = async (app: PlayAppShare) => {
    const shared = !app.shared;
    setBusy(app.client_id);
    setError(null);
    setApps(list => list?.map(a => (a.client_id === app.client_id ? { ...a, shared } : a)) ?? list);
    try {
      const res = await fetch(`/api/decks/${deckId}/partner-shares`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: app.client_id, shared }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Could not save");
      onChange?.(app.client_id, shared);
    } catch (e) {
      setApps(list => list?.map(a => (a.client_id === app.client_id ? { ...a, shared: !shared } : a)) ?? list);
      setError(`Couldn't change ${app.name}: ${e instanceof Error ? e.message : "please try again"}.`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-1.5 py-1" role="group" aria-labelledby={`send-to-${deckId}`}>
      <div>
        <Label id={`send-to-${deckId}`}>Send to</Label>
        <p className="text-sm text-muted-foreground mt-0.5">
          Apps you connected that can play your decks. Each one sees only the decks switched on here. Saves right away.
        </p>
      </div>
      <ul className="space-y-1">
        {apps.map(app => (
          <li key={app.client_id} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center text-base">
              <SendToAppMark app={app} />
              {app.site && <span className="ml-2 text-sm text-muted-foreground">{app.site}</span>}
            </span>
            <SendToAppSwitch
              app={app}
              checked={app.shared}
              disabled={busy === app.client_id}
              onChange={() => toggle(app)}
            />
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
    </div>
  );
}
