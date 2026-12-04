export function nowIso(): string {
  return new Date().toISOString();
}

export function isoDay(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function hoursAgo(hours: number, from: Date = new Date()): string {
  return new Date(from.getTime() - hours * 3_600_000).toISOString();
}

export function ageHours(iso: string, from: Date = new Date()): number {
  return (from.getTime() - new Date(iso).getTime()) / 3_600_000;
}

export function recencyScore(iso: string, halfLifeHours = 24): number {
  return Math.exp(-Math.max(0, ageHours(iso)) / halfLifeHours);
}

export function isFresh(iso: string, maxAgeHours: number): boolean {
  return ageHours(iso) <= maxAgeHours;
}
