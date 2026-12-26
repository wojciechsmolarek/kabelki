import { isDecision, type Decision } from './inspection';

export const STORAGE_KEY = 'kabelki.demo.v1';

export function loadStoredDecisions(): Record<string, Decision> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const out: Record<string, Decision> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (isDecision(value)) out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}
