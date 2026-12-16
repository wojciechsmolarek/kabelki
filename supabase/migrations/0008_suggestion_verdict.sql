-- 0008_suggestion_verdict: structured AI triage per photo so the queue can
-- surface only what needs human attention.

alter table public.photo_suggestions
  add column verdict text
    check (verdict is null or verdict in ('ok', 'warn', 'unclear'));
create index photo_suggestions_verdict_idx on public.photo_suggestions (verdict);
