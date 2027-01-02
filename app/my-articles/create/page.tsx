// app/my-articles/create/page.tsx
// Quick-write flow: title + one markdown box. Creates a draft and drops the
// writer into the full editor (/my-articles/[publicId]) where sections,
// autosave and publish-time metadata live.
"use client";

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { Loader2, ArrowLeft, PenLine, Plus, X, Link2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { articlesClient } from '@/lib/client';
import { MdxEditor } from '@/components/MdxEditor';
import {
  ARTICLE_TEMPLATES,
  buildTemplateArticle,
  DEFAULT_ROUNDS,
  resizeMatches,
  runningRecords,
  type ArticleTemplateKey,
  type MatchResult,
  type TemplateMatch,
} from '@/lib/articles/templates';
import { matchReportHeroNames } from '@/lib/articles/match-report-heroes';
import { LinkedCards } from '@/components/articles/LinkedCards';
import { CardTextarea } from '@/components/articles/CardTextarea';

const RESULT_BUTTONS: { value: MatchResult; label: string; active: string }[] = [
  { value: 'W', label: 'Win', active: 'border-green-600 bg-green-600 text-white' },
  { value: 'L', label: 'Loss', active: 'border-red-600 bg-red-600 text-white' },
  { value: 'D', label: 'Draw', active: 'border-yellow-600 bg-yellow-600 text-white' },
];

const matchHasInput = (m: TemplateMatch) => Boolean(m.hero || m.result || m.notes);

// Unsaved quick-write drafts survive refresh/accidental close via localStorage.
const DRAFT_STORAGE_KEY = 'fab-quickwrite-draft';

export default function CreateArticlePage() {
  const { user, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const router = useRouter();

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [template, setTemplate] = useState<ArticleTemplateKey>('blank');
  const [matches, setMatches] = useState<TemplateMatch[]>(() => resizeMatches([], DEFAULT_ROUNDS));
  const heroNames = useMemo(() => matchReportHeroNames(), []);
  const [saving, setSaving] = useState(false);
  const [linking, setLinking] = useState(false);
  const [restored, setRestored] = useState(false);
  const hydrated = useRef(false);

  // Restore an unsaved draft once on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const draft = JSON.parse(raw);
        const draftMatches: TemplateMatch[] | null = Array.isArray(draft.matches) ? draft.matches : null;
        if (draft.title || draft.content || draftMatches?.some(matchHasInput)) {
          setTitle(draft.title || '');
          setContent(draft.content || '');
          if (ARTICLE_TEMPLATES.some(t => t.key === draft.template)) {
            setTemplate(draft.template);
          }
          if (draftMatches?.length) {
            setMatches(resizeMatches(draftMatches, draftMatches.length));
          } else if (Number.isFinite(draft.rounds)) {
            // Draft saved before rounds could be filled in here
            setMatches(resizeMatches([], draft.rounds));
          }
          setRestored(true);
        }
      }
    } catch {
      // Corrupt draft — ignore and start fresh
    }
    hydrated.current = true;
  }, []);

  // Persist as the user types (skip until restore has run)
  useEffect(() => {
    if (!hydrated.current) return;
    try {
      if (title || content || matches.some(matchHasInput)) {
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ title, content, template, matches }));
      } else {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      }
    } catch {
      // Storage full/unavailable — quick-write still works without recovery
    }
  }, [title, content, template, matches]);

  const updateMatch = (index: number, updates: Partial<TemplateMatch>) => {
    setMatches((prev) => prev.map((m, i) => (i === index ? { ...m, ...updates } : m)));
  };

  const records = runningRecords(matches);
  const finalRecord = matches.some((m) => m.result) ? records[records.length - 1] : '';

  // Rounds only count when the tournament template is showing them.
  const roundNotes = template === 'tournament' ? matches.map((m) => m.notes ?? '') : [];
  const hasTextToLink = Boolean(content.trim()) || roundNotes.some((n) => n.trim());

  // Finds the card names in the writeup and the round notes (matched against
  // the card list — no AI) and turns them into card links, in place. Nothing
  // is saved.
  const handleLinkCards = async () => {
    setLinking(true);
    try {
      const result = await articlesClient.linkCardsInTexts([content, ...roundNotes]);
      if (!result.success) throw new Error(result.error);
      const [newContent, ...newNotes] = result.data.texts;
      setContent(newContent);
      if (newNotes.length) {
        setMatches((prev) => prev.map((m, i) => (newNotes[i] !== undefined && m.notes ? { ...m, notes: newNotes[i] } : m)));
      }
      toast(
        result.data.linked > 0
          ? { title: `Linked ${result.data.linked} card ${result.data.linked === 1 ? 'name' : 'names'}`, description: 'Check the pitch and printing under each box.' }
          : { title: 'No cards to link', description: 'No new card names found. Write a card\'s full name to link it.' }
      );
    } catch (error: any) {
      toast({ title: 'Could not link cards', description: error.message || 'Try again', variant: 'destructive' });
    } finally {
      setLinking(false);
    }
  };

  const handleCreate = async () => {
    if (!title.trim()) {
      toast({
        title: 'Missing title',
        description: 'Please give your article a title',
        variant: 'destructive',
      });
      return;
    }

    setSaving(true);
    try {
      const { contentType, sections } = buildTemplateArticle(template, content, { matches });
      const result = await articlesClient.createArticle({
        title: title.trim(),
        contentType,
        sections,
      });

      if (result.success) {
        try {
          localStorage.removeItem(DRAFT_STORAGE_KEY);
        } catch {}
        toast({
          title: 'Draft created',
          description: 'Keep writing — your changes now save automatically.',
        });
        router.push(`/my-articles/${result.data.publicId}`);
      } else {
        throw new Error(result.error);
      }
    } catch (error: any) {
      console.error('Error creating article:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to create article',
        variant: 'destructive',
      });
      setSaving(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  // Render a prompt instead of redirecting: `user` populates one render after
  // authLoading clears (AuthContext race), and a render-time push lands on a
  // nonexistent /auth route.
  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4">
        <p className="text-muted-foreground">Sign in to write articles</p>
        <Button onClick={() => router.push('/auth/login')}>Sign In</Button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-8">
      {/* Header */}
      <div className="mb-8">
        <Button
          variant="ghost"
          onClick={() => router.push('/my-articles')}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to My Articles
        </Button>
        <h1 className="text-3xl font-bold mb-2">Write an Article</h1>
        <p className="text-muted-foreground">
          Just a title and your words. Cards, decklists and article details can be
          added later in the editor — everything saves as a draft until you publish.
        </p>
      </div>

      {restored && (
        <p className="mb-4 text-sm text-muted-foreground">
          Restored your unsaved draft from last time.
        </p>
      )}

      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Quick Write</CardTitle>
          <CardDescription>Markdown supported — headings, lists, links</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label>Start from</Label>
            <div role="radiogroup" aria-label="Article template" className="grid gap-3 sm:grid-cols-3 mt-2">
              {ARTICLE_TEMPLATES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="radio"
                  aria-checked={template === t.key}
                  onClick={() => setTemplate(t.key)}
                  className={`rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    template === t.key
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:border-primary/50'
                  }`}
                >
                  <span className="block font-medium">{t.label}</span>
                  <span className="block text-xs text-muted-foreground mt-1">{t.description}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <Label htmlFor="title">Title *</Label>
            <Input
              id="title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Taking Enigma to a 5-1 finish at Road to Nationals"
            />
          </div>

          {template === 'tournament' && (
            <div>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <Label htmlFor="rounds">Number of rounds</Label>
                  <Input
                    id="rounds"
                    type="number"
                    min={1}
                    max={30}
                    value={matches.length}
                    onChange={(e) => setMatches((prev) => resizeMatches(prev, Number(e.target.value)))}
                    className="mt-1 w-32"
                  />
                </div>
                {finalRecord && (
                  <p className="text-sm text-muted-foreground" data-testid="final-record">
                    Record: <span className="font-semibold text-foreground">{finalRecord}</span>
                  </p>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Pick each opponent&apos;s hero, how it went, and a line or two about the game. Leave
                anything blank — you can finish it in the editor.
              </p>

              <datalist id="match-hero-names">
                {heroNames.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>

              <ol className="mt-3 space-y-3">
                {matches.map((match, i) => (
                  <li key={i} className="rounded-lg border p-3" data-testid={`round-${i + 1}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-20 shrink-0 text-sm font-medium">Round {i + 1}</span>
                      <Input
                        aria-label={`Round ${i + 1} opponent's hero`}
                        list="match-hero-names"
                        value={match.hero ?? ''}
                        onChange={(e) => updateMatch(i, { hero: e.target.value })}
                        placeholder="Opponent's hero"
                        autoComplete="off"
                        className="min-w-[12rem] flex-1"
                      />
                      <div role="radiogroup" aria-label={`Round ${i + 1} result`} className="flex gap-1">
                        {RESULT_BUTTONS.map((r) => (
                          <button
                            key={r.value}
                            type="button"
                            role="radio"
                            aria-checked={match.result === r.value}
                            onClick={() => updateMatch(i, { result: match.result === r.value ? '' : r.value })}
                            className={`h-10 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              match.result === r.value ? r.active : 'border-border hover:border-primary/50'
                            }`}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                      {records[i] && (
                        <span className="text-sm tabular-nums text-muted-foreground">{records[i]}</span>
                      )}
                      {matches.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove round ${i + 1}`}
                          onClick={() => setMatches((prev) => prev.filter((_, j) => j !== i))}
                          className="ml-auto"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                    <CardTextarea
                      aria-label={`Round ${i + 1} notes`}
                      value={match.notes ?? ''}
                      onChange={(notes) => updateMatch(i, { notes })}
                      placeholder="What happened? (optional)"
                      rows={2}
                      className="mt-2"
                    />
                    <LinkedCards
                      value={match.notes ?? ''}
                      onChange={(notes) => updateMatch(i, { notes })}
                      className="mt-2"
                    />
                  </li>
                ))}
              </ol>

              {matches.length < 30 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => setMatches((prev) => resizeMatches(prev, prev.length + 1))}
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Add round
                </Button>
              )}
            </div>
          )}

          <div>
            <Label>{template === 'tournament' ? 'Short writeup' : 'Your article'}</Label>
            <div className="mt-2">
              <MdxEditor value={content} onChange={setContent} />
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="mb-4">
        <Button
          type="button"
          variant="outline"
          onClick={handleLinkCards}
          disabled={linking || saving || !hasTextToLink}
          className="w-full"
        >
          {linking ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <Link2 className="h-4 w-4 mr-2" />
          )}
          {linking ? 'Finding cards…' : 'Link the cards'}
        </Button>
        <p className="text-xs text-muted-foreground mt-1 text-center">
          Finds card names in your writeup{template === 'tournament' ? ' and round notes' : ''} and turns them
          into card links readers can hover. Your wording stays as you wrote it.
        </p>
      </div>

      <Button onClick={handleCreate} disabled={saving || linking} className="w-full" size="lg">
        {saving ? (
          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
        ) : (
          <PenLine className="h-4 w-4 mr-2" />
        )}
        Create Draft & Continue
      </Button>
    </div>
  );
}
