import type { Area } from './inspection';

export type Flags = { fix: number; missing: number; clarify: number; first: string };
export type Progress = Record<string, { total: number; reviewed: number }>;

export function addFlag(
  flags: Record<string, Flags>,
  area: string,
  photo: string,
  status: string,
) {
  if (status !== 'fix' && status !== 'missing' && status !== 'clarify')
    throw new Error('Invalid decision');
  const row = (flags[area] ??= { fix: 0, missing: 0, clarify: 0, first: photo });
  if (
    (status === 'fix' && !row.fix) ||
    (status === 'missing' && !row.fix && !row.missing)
  )
    row.first = photo;
  row[status]++;
}

export function totals(areas: Pick<Area, 'id'>[], progress: Progress) {
  let reviewed = 0,
    total = 0;
  for (const { id } of areas) {
    const p = progress[id];
    if (
      !p ||
      !Number.isSafeInteger(p.total) ||
      !Number.isSafeInteger(p.reviewed) ||
      p.reviewed < 0 ||
      p.total < p.reviewed
    )
      return null;
    reviewed += p.reviewed;
    total += p.total;
  }
  return { reviewed, total, remaining: total - reviewed };
}
