import { useMemo, useState } from "react";
import type { Question } from "../lib/types";
import { QUESTION_TONES } from "../lib/types";

interface Props {
  questions: Question[];
}

const TYPE_LABELS: Record<string, string> = {
  "system-design": "System design",
  leetcode: "Algorithms",
  "distributed-systems": "Distributed systems",
  behavioral: "Behavioral",
  debugging: "Debugging",
};

const DIFFICULTY_ORDER = ["easy", "medium", "hard"];

export default function PracticeDrill({ questions }: Props) {
  const [type, setType] = useState("all");
  const [difficulty, setDifficulty] = useState("all");
  const [open, setOpen] = useState<Record<string, "hint" | "rubric">>({});

  const types = useMemo(() => {
    const counts = new Map<string, number>();
    for (const question of questions) counts.set(question.type, (counts.get(question.type) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [questions]);

  const difficulties = useMemo(() => {
    const present = new Set(questions.map((question) => question.difficulty));
    return DIFFICULTY_ORDER.filter((item) => present.has(item));
  }, [questions]);

  const filtered = useMemo(
    () =>
      questions.filter((question) => {
        if (type !== "all" && question.type !== type) return false;
        if (difficulty !== "all" && question.difficulty !== difficulty) return false;
        return true;
      }),
    [questions, type, difficulty],
  );

  const revealed = Object.keys(open).length;

  return (
    <div>
      <div className="filter-bar">
        <a
          href="#"
          aria-current={type === "all" ? "true" : undefined}
          onClick={(event) => {
            event.preventDefault();
            setType("all");
          }}
        >
          All ({questions.length})
        </a>
        {types.map(([key, count]) => (
          <a
            key={key}
            href="#"
            data-tone={QUESTION_TONES[key] ?? "rose"}
            aria-current={type === key ? "true" : undefined}
            onClick={(event) => {
              event.preventDefault();
              setType(key);
            }}
          >
            {TYPE_LABELS[key] ?? key} ({count})
          </a>
        ))}
      </div>

      {difficulties.length > 1 && (
        <div className="filter-bar" style={{ marginTop: -14 }}>
          <a
            href="#"
            aria-current={difficulty === "all" ? "true" : undefined}
            onClick={(event) => {
              event.preventDefault();
              setDifficulty("all");
            }}
          >
            Any difficulty
          </a>
          {difficulties.map((item) => (
            <a
              key={item}
              href="#"
              aria-current={difficulty === item ? "true" : undefined}
              onClick={(event) => {
                event.preventDefault();
                setDifficulty(item);
              }}
            >
              {item}
            </a>
          ))}
        </div>
      )}

      <p className="mono muted" style={{ marginBottom: 18 }}>
        {filtered.length} drills · {revealed} answer{revealed === 1 ? "" : "s"} opened
      </p>

      {filtered.length === 0 ? (
        <div className="empty">
          <h3>No drills match that filter</h3>
          <p>Try another question type or difficulty.</p>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 16 }}>
          {filtered.map((question) => {
            const state = open[question.id];
            const toggle = (next: "hint" | "rubric") =>
              setOpen((current) => {
                const copy = { ...current };
                if (copy[question.id] === next) delete copy[question.id];
                else copy[question.id] = next;
                return copy;
              });

            return (
              <article className="card" key={question.id} data-tone={QUESTION_TONES[question.type] ?? "rose"}>
                <div className="tag-row" style={{ marginBottom: 12 }}>
                  <span className="tag" data-tone={QUESTION_TONES[question.type] ?? "rose"}>
                    {TYPE_LABELS[question.type] ?? question.type}
                  </span>
                  <span className={`tag impact-${question.difficulty === "hard" ? "major" : "notable"}`}>
                    {question.difficulty}
                  </span>
                  {question.companyTags.slice(0, 3).map((company) => (
                    <span className="tag" key={company}>
                      {company}
                    </span>
                  ))}
                </div>

                <h3 style={{ fontSize: 20, lineHeight: 1.35, marginBottom: 12 }}>{question.question}</h3>

                {question.conceptTags.length > 0 && (
                  <div className="tag-row" style={{ marginBottom: 12 }}>
                    {question.conceptTags.map((concept) => (
                      <a className="tag" data-tone="green" key={concept} href={`/concepts/${concept}`}>
                        {concept}
                      </a>
                    ))}
                  </div>
                )}

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="button secondary"
                    aria-expanded={state === "hint"}
                    onClick={() => toggle("hint")}
                    style={{ fontSize: 13, padding: "7px 14px" }}
                  >
                    {state === "hint" ? "Hide hint" : "Show hint"}
                  </button>
                  {question.rubric && (
                    <button
                      type="button"
                      className="button secondary"
                      aria-expanded={state === "rubric"}
                      onClick={() => toggle("rubric")}
                      style={{ fontSize: 13, padding: "7px 14px" }}
                    >
                      {state === "rubric" ? "Hide rubric" : "Show rubric"}
                    </button>
                  )}
                </div>

                {state === "hint" && question.hint && (
                  <div className="why-box" style={{ marginTop: 14 }}>
                    <strong>Hint</strong>
                    {question.hint}
                  </div>
                )}

                {state === "rubric" && question.rubric && (
                  <div className="why-box" data-tone="sky" style={{ marginTop: 14 }}>
                    <strong>What a strong answer covers</strong>
                    <span style={{ whiteSpace: "pre-line" }}>{question.rubric}</span>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
