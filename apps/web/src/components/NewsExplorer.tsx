import { useMemo, useState } from "react";
import type { NewsArticle } from "../lib/types";
import { DOMAIN_LABELS, DOMAIN_TONES } from "../lib/types";

interface Props {
  articles: NewsArticle[];
  initialCategory?: string;
  initialDomain?: string;
  initialQuery?: string;
}

function timeAgo(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const hours = Math.max(0, (Date.now() - date.getTime()) / 3_600_000);
  if (hours < 1) return "just now";
  if (hours < 24) return `${Math.round(hours)}h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days}d ago`;
}

export default function NewsExplorer({
  articles,
  initialCategory = "all",
  initialDomain = "all",
  initialQuery = "",
}: Props) {
  const [category, setCategory] = useState(initialCategory);
  const [domain, setDomain] = useState(initialDomain);
  const [query, setQuery] = useState(initialQuery);

  const domains = useMemo(() => {
    const counts = new Map<string, number>();
    for (const article of articles) {
      for (const item of article.domains) counts.set(item, (counts.get(item) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => key);
  }, [articles]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return articles.filter((article) => {
      if (category !== "all" && article.category !== category) return false;
      if (domain !== "all" && !article.domains.includes(domain)) return false;
      if (needle) {
        const haystack = `${article.title} ${article.summary} ${article.source.name}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
  }, [articles, category, domain, query]);

  return (
    <div>
      <div className="filter-bar">
        {[
          { key: "all", label: `All (${articles.length})` },
          { key: "ai", label: "AI" },
          { key: "engineering", label: "Engineering" },
        ].map((item) => (
          <a
            key={item.key}
            href="#"
            aria-current={category === item.key ? "true" : undefined}
            onClick={(event) => {
              event.preventDefault();
              setCategory(item.key);
            }}
          >
            {item.label}
          </a>
        ))}
        <input
          className="filter-input"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter headlines…"
          aria-label="Filter headlines"
        />
      </div>

      {domains.length > 0 && (
        <div className="filter-bar" style={{ marginTop: -14 }}>
          <a
            href="#"
            aria-current={domain === "all" ? "true" : undefined}
            onClick={(event) => {
              event.preventDefault();
              setDomain("all");
            }}
          >
            Every domain
          </a>
          {domains.map((item) => (
            <a
              key={item}
              href="#"
              data-tone={DOMAIN_TONES[item] ?? "slate"}
              aria-current={domain === item ? "true" : undefined}
              onClick={(event) => {
                event.preventDefault();
                setDomain(item);
              }}
            >
              {DOMAIN_LABELS[item] ?? item}
            </a>
          ))}
        </div>
      )}

      <p className="mono muted" style={{ marginBottom: 18 }}>
        {filtered.length} of {articles.length} stories
      </p>

      {filtered.length === 0 ? (
        <div className="empty">
          <h3>No stories match that filter</h3>
          <p>Try a broader domain or clear the headline filter.</p>
        </div>
      ) : (
        <div className="grid-2">
          {filtered.map((article) => (
            <article
              className="card"
              key={article.id}
              data-tone={DOMAIN_TONES[article.domains[0] ?? ""] ?? "slate"}
            >
              <div className="tag-row" style={{ marginBottom: 10 }}>
                {article.domains.slice(0, 2).map((item) => (
                  <span className="tag" data-tone={DOMAIN_TONES[item] ?? "slate"} key={item}>
                    {DOMAIN_LABELS[item] ?? item}
                  </span>
                ))}
                <span className={`tag impact-${article.impact}`}>{article.impact}</span>
              </div>
              <h3 style={{ marginBottom: 8 }}>
                <a
                  href={`/story/${article.id}`}
                  data-read-id={article.id}
                  data-read-title={article.title}
                  data-read-source={article.source.name}
                >
                  {article.title}
                </a>
              </h3>
              {article.summary && (
                <p className="muted" style={{ fontSize: 14 }}>
                  {article.summary}
                </p>
              )}
              <div className="story-meta">
                <span>{article.source.name}</span>
                <span>{timeAgo(article.publishedAt)}</span>
                <span>{article.readTimeMinutes} min read</span>
                <a href={article.url} target="_blank" rel="noopener noreferrer">
                  Source ↗
                </a>
                <button
                  className="save-button compact"
                  type="button"
                  data-save-id={article.id}
                  data-save-title={article.title}
                  data-save-url={article.url}
                  data-save-source={article.source.name}
                  data-save-summary={article.summary.slice(0, 400)}
                  data-save-domains={article.domains.join(",")}
                  aria-pressed="false"
                  aria-label={`Save ${article.title}`}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    aria-hidden="true"
                  >
                    <path d="M6 3.75h12a1.25 1.25 0 0 1 1.25 1.25v16L12 16.6 4.75 21V5A1.25 1.25 0 0 1 6 3.75Z" />
                  </svg>
                  <span className="save-label">Save</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
