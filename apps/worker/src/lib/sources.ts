/**
 * Sources whose items are repositories rather than articles. They are curated
 * on their own surface (/repos) and kept out of the daily edition so repo names
 * never compete with news headlines.
 */
export const REPO_SOURCE_IDS = ["github-trending"];

export function isRepoSource(sourceId: string | null | undefined): boolean {
  return Boolean(sourceId && REPO_SOURCE_IDS.includes(sourceId));
}
