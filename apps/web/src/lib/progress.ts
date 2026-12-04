/**
 * Client-side progress store: saved stories, reading history, streak, and
 * follow interests. Anonymous-first — everything lives in localStorage, so the
 * personalised layer works without an account. A future sync can mirror this
 * shape into D1 without changing callers.
 */

export type FollowKind = "companies" | "domains" | "sources" | "concepts";

export interface SavedStory {
  id: string;
  title: string;
  url: string;
  source: string;
  summary: string;
  savedAt: string;
  companySlug?: string;
  domains?: string[];
}

export interface ReadEntry {
  id: string;
  title: string;
  url: string;
  source: string;
  at: string;
}

export interface ProgressState {
  version: 2;
  /** UTC days (YYYY-MM-DD) on which the reader opened at least one story. */
  dayKeys: string[];
  readIds: string[];
  readLog: ReadEntry[];
  saved: SavedStory[];
  follows: Record<FollowKind, string[]>;
}

export const PROGRESS_EVENT = "ed:progress";

const STORAGE_KEY = "ed:progress.v2";
const MAX_SAVED = 300;
const MAX_READ_LOG = 200;
const MAX_DAY_KEYS = 400;

export function emptyState(): ProgressState {
  return {
    version: 2,
    dayKeys: [],
    readIds: [],
    readLog: [],
    saved: [],
    follows: { companies: [], domains: [], sources: [], concepts: [] },
  };
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function normalise(raw: unknown): ProgressState {
  const base = emptyState();
  if (!raw || typeof raw !== "object") return base;
  const input = raw as Partial<ProgressState>;
  const follows = (input.follows ?? {}) as Partial<Record<FollowKind, unknown>>;
  return {
    version: 2,
    dayKeys: isStringArray(input.dayKeys) ? input.dayKeys.slice(-MAX_DAY_KEYS) : [],
    readIds: isStringArray(input.readIds) ? input.readIds.slice(-500) : [],
    readLog: Array.isArray(input.readLog) ? (input.readLog.slice(-MAX_READ_LOG) as ReadEntry[]) : [],
    saved: Array.isArray(input.saved) ? (input.saved.slice(-MAX_SAVED) as SavedStory[]) : [],
    follows: {
      companies: isStringArray(follows.companies) ? follows.companies : [],
      domains: isStringArray(follows.domains) ? follows.domains : [],
      sources: isStringArray(follows.sources) ? follows.sources : [],
      concepts: isStringArray(follows.concepts) ? follows.concepts : [],
    },
  };
}

export function getState(): ProgressState {
  if (typeof window === "undefined") return emptyState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    return normalise(JSON.parse(raw));
  } catch {
    return emptyState();
  }
}

function persist(state: ProgressState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked — the session still works in memory.
  }
  window.dispatchEvent(new CustomEvent(PROGRESS_EVENT, { detail: state }));
}

/** Mutate the state and notify listeners. */
export function update(mutate: (state: ProgressState) => void): ProgressState {
  const state = getState();
  mutate(state);
  persist(state);
  return state;
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

// ── Saved stories ──────────────────────────────────────────────────────────

export function isSaved(id: string): boolean {
  return getState().saved.some((story) => story.id === id);
}

export function saveStory(story: Omit<SavedStory, "savedAt">): void {
  update((state) => {
    const existing = state.saved.findIndex((item) => item.id === story.id);
    if (existing >= 0) state.saved.splice(existing, 1);
    state.saved.push({ ...story, savedAt: new Date().toISOString() });
    if (state.saved.length > MAX_SAVED) state.saved.splice(0, state.saved.length - MAX_SAVED);
  });
}

export function removeSaved(id: string): void {
  update((state) => {
    const index = state.saved.findIndex((item) => item.id === id);
    if (index >= 0) state.saved.splice(index, 1);
  });
}

export function toggleSaved(story: Omit<SavedStory, "savedAt">): boolean {
  const already = isSaved(story.id);
  if (already) removeSaved(story.id);
  else saveStory(story);
  return !already;
}

// ── Reading history and streak ─────────────────────────────────────────────

export function markRead(entry: Omit<ReadEntry, "at">): void {
  update((state) => {
    state.readIds.push(entry.id);
    if (state.readIds.length > 500) state.readIds.splice(0, state.readIds.length - 500);
    state.readLog.push({ ...entry, at: new Date().toISOString() });
    if (state.readLog.length > MAX_READ_LOG) {
      state.readLog.splice(0, state.readLog.length - MAX_READ_LOG);
    }
    const day = todayKey();
    if (!state.dayKeys.includes(day)) {
      state.dayKeys.push(day);
      if (state.dayKeys.length > MAX_DAY_KEYS) {
        state.dayKeys.splice(0, state.dayKeys.length - MAX_DAY_KEYS);
      }
    }
  });
}

export function hasRead(id: string): boolean {
  return getState().readIds.includes(id);
}

/**
 * Consecutive reading days ending today (or yesterday, so the streak survives
 * until the end of the day you are reading in).
 */
export function computeStreak(dayKeys: string[]): number {
  if (dayKeys.length === 0) return 0;
  const days = new Set(dayKeys);
  const cursor = new Date();
  const key = (date: Date) => date.toISOString().slice(0, 10);

  if (!days.has(key(cursor))) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    if (!days.has(key(cursor))) return 0;
  }

  let streak = 0;
  while (days.has(key(cursor))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

export function streak(): number {
  return computeStreak(getState().dayKeys);
}

// ── Interests ──────────────────────────────────────────────────────────────

export function isFollowing(kind: FollowKind, id: string): boolean {
  return getState().follows[kind]?.includes(id) ?? false;
}

export function toggleFollow(kind: FollowKind, id: string): boolean {
  let following = false;
  update((state) => {
    const list = state.follows[kind] ?? (state.follows[kind] = []);
    const index = list.indexOf(id);
    if (index >= 0) {
      list.splice(index, 1);
      following = false;
    } else {
      list.push(id);
      following = true;
    }
  });
  return following;
}

export function followCount(): number {
  const { follows } = getState();
  return Object.values(follows).reduce((total, list) => total + list.length, 0);
}

export function subscribe(listener: (state: ProgressState) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => listener(getState());
  window.addEventListener(PROGRESS_EVENT, handler);
  return () => window.removeEventListener(PROGRESS_EVENT, handler);
}

// ── Formatting helpers shared by personalisation surfaces ──────────────────

export function formatSavedDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}
