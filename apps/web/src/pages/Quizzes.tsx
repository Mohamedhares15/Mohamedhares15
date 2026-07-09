import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { QuizAnswer, StudentQuestion } from "@eui/shared";
import { api, ApiError } from "../api";
import { useI18n, type MessageKey } from "../i18n";

interface QuizListItem {
  id: string;
  title: string;
  description: string;
  opensAt: string | null;
  closesAt: string;
  timeLimitMinutes: number | null;
  published: boolean;
  myAttempt: {
    id: string;
    startedAt: string;
    submittedAt: string | null;
    score: string | null;
    maxScore: string | null;
  } | null;
}

interface AttemptRow {
  id: string;
  studentName: string;
  submittedAt: string | null;
  score: string | null;
  maxScore: string | null;
}

interface IntegrityResult {
  analyzedAttempts: number;
  flagged: SimilarityPair[];
  pairs: SimilarityPair[];
}

interface SimilarityPair {
  studentA: string;
  studentB: string;
  commonQuestions: number;
  identicalAnswers: number;
  identicalWrongAnswers: number;
  similarityPct: number;
  flagged: boolean;
}

const KIND_LABELS: Record<string, MessageKey> = {
  mcq: "kindMcq",
  multi: "kindMulti",
  true_false: "kindTrueFalse",
  short_answer: "kindShortAnswer",
};

export function QuizzesTab({ courseId, isStaff }: { courseId: string; isStaff: boolean }) {
  const { t } = useI18n();
  const [items, setItems] = useState<QuizListItem[] | null>(null);
  const [taking, setTaking] = useState<QuizListItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const data = await api<{ quizzes: QuizListItem[] }>(`/api/courses/${courseId}/quizzes`);
    setItems(data.quizzes);
  }, [courseId]);

  useEffect(() => {
    refresh().catch(() => setError(t("errorGeneric")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  if (items === null) return <p>{t("loading")}</p>;

  if (taking) {
    return (
      <TakeQuiz
        quiz={taking}
        onDone={async () => {
          setTaking(null);
          await refresh();
        }}
      />
    );
  }

  return (
    <>
      {error && <p className="error">{error}</p>}
      {isStaff && <QuizBuilder courseId={courseId} onCreated={refresh} />}
      {items.length === 0 && <p className="muted">{t("noQuizzes")}</p>}
      {items.map((quiz) => (
        <QuizCard key={quiz.id} quiz={quiz} isStaff={isStaff} onStart={() => setTaking(quiz)} />
      ))}
    </>
  );
}

function QuizCard({
  quiz,
  isStaff,
  onStart,
}: {
  quiz: QuizListItem;
  isStaff: boolean;
  onStart: () => void;
}) {
  const { t, locale } = useI18n();
  const [attempts, setAttempts] = useState<AttemptRow[] | null>(null);
  const [integrity, setIntegrity] = useState<IntegrityResult | null>(null);
  const closed = new Date(quiz.closesAt) < new Date();
  const attempt = quiz.myAttempt;

  async function toggleAttempts() {
    if (attempts) return setAttempts(null);
    const data = await api<{ attempts: AttemptRow[] }>(`/api/quizzes/${quiz.id}/attempts`);
    setAttempts(data.attempts);
  }

  async function toggleIntegrity() {
    if (integrity) return setIntegrity(null);
    const data = await api<IntegrityResult>(`/api/quizzes/${quiz.id}/integrity`);
    setIntegrity(data);
  }

  return (
    <div className="card">
      <div className="row">
        <h3>{quiz.title}</h3>
        <span className="muted">
          {t("closes")}: {new Date(quiz.closesAt).toLocaleString(locale)}
          {quiz.timeLimitMinutes ? ` · ${quiz.timeLimitMinutes} ${t("timeLimitMinutes")}` : ""}
        </span>
      </div>
      {quiz.description && <p>{quiz.description}</p>}
      {!isStaff &&
        (attempt?.submittedAt ? (
          <p>
            <span className="badge ok">
              {t("score")}: {attempt.score}/{attempt.maxScore}
            </span>
          </p>
        ) : closed ? (
          <p>
            <span className="badge warn">{t("closed")}</span>
          </p>
        ) : (
          <p>
            <span className="badge warn">{t("notTakenYet")}</span>{" "}
            <button type="button" onClick={onStart}>
              {t("startQuiz")}
            </button>
          </p>
        ))}
      {isStaff && (
        <>
          <span className="row" style={{ justifyContent: "flex-start" }}>
            <button type="button" onClick={() => void toggleAttempts()}>
              {t("attempts")}
            </button>
            <button type="button" onClick={() => void toggleIntegrity()}>
              {t("integrityAnalysis")}
            </button>
          </span>
          {attempts &&
            (attempts.length === 0 ? (
              <p className="muted">—</p>
            ) : (
              attempts.map((row) => (
                <div key={row.id} className="list-item row">
                  <span>{row.studentName}</span>
                  <span className="muted">
                    {row.submittedAt ? `${row.score}/${row.maxScore}` : t("pending")}
                  </span>
                </div>
              ))
            ))}
          {integrity && (
            <div style={{ marginTop: "0.6rem" }}>
              <p className="muted">
                {integrity.analyzedAttempts} {t("analyzedAttempts")}
              </p>
              {integrity.flagged.length === 0 ? (
                <p>
                  <span className="badge ok">{t("noSuspicion")}</span>
                </p>
              ) : (
                integrity.flagged.map((pair, index) => (
                  <div key={index} className="list-item">
                    <span className="badge warn">{t("flaggedForReview")}</span>{" "}
                    <strong>
                      {pair.studentA} + {pair.studentB}
                    </strong>
                    <span className="muted">
                      {" "}
                      — {pair.similarityPct}% {t("identicalAnswersLabel")} ·{" "}
                      {pair.identicalWrongAnswers} {t("identicalWrongLabel")} (
                      {pair.commonQuestions} {t("questionPrompt")})
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Taking a quiz: fetch questions, count down, auto-submit at zero.
// ---------------------------------------------------------------------------

function TakeQuiz({ quiz, onDone }: { quiz: QuizListItem; onDone: () => Promise<void> }) {
  const { t } = useI18n();
  const [questions, setQuestions] = useState<StudentQuestion[] | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [deadline, setDeadline] = useState<Date | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<string, QuizAnswer>>({});
  const [result, setResult] = useState<{
    score: number;
    maxScore: number;
    perQuestion: { questionId: string; correct: boolean }[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{
      attempt: { id: string };
      deadline: string;
      questions: StudentQuestion[];
    }>(`/api/quizzes/${quiz.id}/attempts`, { method: "POST" })
      .then((data) => {
        setAttemptId(data.attempt.id);
        setQuestions(data.questions);
        setDeadline(new Date(data.deadline));
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : t("errorGeneric")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiz.id]);

  const submit = useCallback(async () => {
    if (!attemptId || busy) return;
    setBusy(true);
    try {
      const data = await api<{
        score: number;
        maxScore: number;
        perQuestion: { questionId: string; correct: boolean }[];
      }>(`/api/attempts/${attemptId}/submit`, { method: "POST", body: { answers } });
      setResult(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId, answers, busy]);

  useEffect(() => {
    if (!deadline || result) return;
    const tick = () => {
      const ms = deadline.getTime() - Date.now();
      setRemaining(Math.max(0, Math.floor(ms / 1000)));
      if (ms <= 0) void submit();
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadline, result, submit]);

  if (error) {
    return (
      <div className="card">
        <p className="error">{error}</p>
        <button type="button" onClick={() => void onDone()}>
          ←
        </button>
      </div>
    );
  }
  if (!questions) return <p>{t("loading")}</p>;

  if (result) {
    const verdictByQuestion = new Map(result.perQuestion.map((q) => [q.questionId, q.correct]));
    return (
      <div className="card">
        <h3>
          {t("yourScore")}: {result.score}/{result.maxScore}
        </h3>
        {questions.map((q, index) => (
          <div key={q.id} className="list-item row">
            <span>
              {index + 1}. {q.prompt}
            </span>
            <span className={`badge ${verdictByQuestion.get(q.id) ? "ok" : "warn"}`}>
              {verdictByQuestion.get(q.id) ? t("correct") : t("wrong")}
            </span>
          </div>
        ))}
        <button type="button" onClick={() => void onDone()}>
          ←
        </button>
      </div>
    );
  }

  const minutes = remaining !== null ? Math.floor(remaining / 60) : null;
  const seconds = remaining !== null ? remaining % 60 : null;
  // A countdown reading "11445:12" is noise; only tick when time is a factor.
  const showTimer =
    remaining !== null && (quiz.timeLimitMinutes !== null || remaining < 24 * 3600);

  return (
    <div className="card">
      <div className="row">
        <h3>{quiz.title}</h3>
        {showTimer && (
          <span className={`badge ${remaining < 60 ? "warn" : ""}`}>
            {t("timeRemaining")}: {minutes}:{String(seconds).padStart(2, "0")}
          </span>
        )}
      </div>
      {questions.map((q, index) => (
        <QuestionInput
          key={q.id}
          index={index}
          question={q}
          value={answers[q.id]}
          onChange={(value) => setAnswers((prev) => ({ ...prev, [q.id]: value }))}
        />
      ))}
      <button type="button" disabled={busy} onClick={() => void submit()}>
        {t("submitQuiz")}
      </button>
    </div>
  );
}

function QuestionInput({
  index,
  question,
  value,
  onChange,
}: {
  index: number;
  question: StudentQuestion;
  value: QuizAnswer | undefined;
  onChange: (value: QuizAnswer) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="list-item">
      <p>
        <strong>
          {index + 1}. {question.prompt}
        </strong>{" "}
        <span className="muted">
          ({question.points} {t("points")})
        </span>
      </p>
      {question.kind === "mcq" &&
        question.options?.map((option, i) => (
          <label key={i} style={{ display: "block", color: "inherit" }}>
            <input
              type="radio"
              style={{ width: "auto", marginInlineEnd: "0.5rem" }}
              name={question.id}
              checked={value === i}
              onChange={() => onChange(i)}
            />
            {option}
          </label>
        ))}
      {question.kind === "multi" &&
        question.options?.map((option, i) => {
          const selected = Array.isArray(value) ? value : [];
          return (
            <label key={i} style={{ display: "block", color: "inherit" }}>
              <input
                type="checkbox"
                style={{ width: "auto", marginInlineEnd: "0.5rem" }}
                checked={selected.includes(i)}
                onChange={(e) =>
                  onChange(
                    e.target.checked ? [...selected, i] : selected.filter((v) => v !== i),
                  )
                }
              />
              {option}
            </label>
          );
        })}
      {question.kind === "true_false" && (
        <>
          {[true, false].map((bool) => (
            <label key={String(bool)} style={{ display: "block", color: "inherit" }}>
              <input
                type="radio"
                style={{ width: "auto", marginInlineEnd: "0.5rem" }}
                name={question.id}
                checked={value === bool}
                onChange={() => onChange(bool)}
              />
              {bool ? t("trueLabel") : t("falseLabel")}
            </label>
          ))}
        </>
      )}
      {question.kind === "short_answer" && (
        <input
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Staff quiz builder
// ---------------------------------------------------------------------------

interface DraftQuestion {
  kind: "mcq" | "multi" | "true_false" | "short_answer";
  prompt: string;
  optionsText: string;
  correctIndex: number;
  correctIndices: number[];
  correctAnswer: boolean;
  acceptedText: string;
  points: number;
}

function emptyQuestion(): DraftQuestion {
  return {
    kind: "mcq",
    prompt: "",
    optionsText: "",
    correctIndex: 0,
    correctIndices: [],
    correctAnswer: true,
    acceptedText: "",
    points: 1,
  };
}

function toPayload(draft: DraftQuestion) {
  const options = draft.optionsText
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  switch (draft.kind) {
    case "mcq":
      return { kind: "mcq", prompt: draft.prompt, options, correctIndex: draft.correctIndex, points: draft.points };
    case "multi":
      return { kind: "multi", prompt: draft.prompt, options, correctIndices: draft.correctIndices, points: draft.points };
    case "true_false":
      return { kind: "true_false", prompt: draft.prompt, correctAnswer: draft.correctAnswer, points: draft.points };
    case "short_answer":
      return {
        kind: "short_answer",
        prompt: draft.prompt,
        acceptedAnswers: draft.acceptedText.split("\n").map((s) => s.trim()).filter(Boolean),
        points: draft.points,
      };
  }
}

function QuizBuilder({ courseId, onCreated }: { courseId: string; onCreated: () => Promise<void> }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [closesAt, setClosesAt] = useState("");
  const [timeLimit, setTimeLimit] = useState<string>("");
  const [outcomeCodes, setOutcomeCodes] = useState("");
  const [questionsPerAttempt, setQuestionsPerAttempt] = useState("");
  const [drafts, setDrafts] = useState<DraftQuestion[]>([emptyQuestion()]);
  const [error, setError] = useState<string | null>(null);

  function update(index: number, patch: Partial<DraftQuestion>) {
    setDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api(`/api/courses/${courseId}/quizzes`, {
        method: "POST",
        body: {
          title,
          closesAt: new Date(closesAt).toISOString(),
          timeLimitMinutes: timeLimit ? Number(timeLimit) : null,
          questionsPerAttempt: questionsPerAttempt ? Number(questionsPerAttempt) : null,
          questions: drafts.map(toPayload),
          outcomeCodes: outcomeCodes
            .split(",")
            .map((code) => code.trim().toUpperCase())
            .filter(Boolean),
        },
      });
      setTitle("");
      setClosesAt("");
      setTimeLimit("");
      setOutcomeCodes("");
      setDrafts([emptyQuestion()]);
      setOpen(false);
      await onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    }
  }

  if (!open) {
    return (
      <p>
        <button type="button" onClick={() => setOpen(true)}>
          {t("newQuiz")}
        </button>
      </p>
    );
  }

  return (
    <div className="card">
      <h3>{t("newQuiz")}</h3>
      <form onSubmit={onSubmit}>
        <label>{t("title")}</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} required />
        <label>{t("closes")}</label>
        <input
          type="datetime-local"
          value={closesAt}
          onChange={(e) => setClosesAt(e.target.value)}
          required
        />
        <label>{t("timeLimitMinutes")}</label>
        <input
          type="number"
          min={1}
          max={600}
          value={timeLimit}
          onChange={(e) => setTimeLimit(e.target.value)}
          placeholder={t("noTimeLimit")}
        />
        <label>{t("outcomeCodesLabel")}</label>
        <input
          placeholder="LO1, LO2"
          value={outcomeCodes}
          onChange={(e) => setOutcomeCodes(e.target.value)}
        />
        <label>{t("questionsPerAttempt")}</label>
        <input
          type="number"
          min={1}
          max={200}
          value={questionsPerAttempt}
          onChange={(e) => setQuestionsPerAttempt(e.target.value)}
          placeholder={t("allQuestions")}
        />

        {drafts.map((draft, index) => {
          const options = draft.optionsText.split("\n").map((s) => s.trim()).filter(Boolean);
          return (
            <div key={index} className="card">
              <div className="row">
                <strong>
                  {t("questionPrompt")} {index + 1}
                </strong>
                {drafts.length > 1 && (
                  <button
                    type="button"
                    className="ghost"
                    style={{ color: "inherit", borderColor: "var(--border)" }}
                    onClick={() => setDrafts((prev) => prev.filter((_, i) => i !== index))}
                  >
                    {t("remove")}
                  </button>
                )}
              </div>
              <label>{t("questionKind")}</label>
              <select
                value={draft.kind}
                onChange={(e) => update(index, { kind: e.target.value as DraftQuestion["kind"] })}
              >
                <option value="mcq">{t("kindMcq")}</option>
                <option value="multi">{t("kindMulti")}</option>
                <option value="true_false">{t("kindTrueFalse")}</option>
                <option value="short_answer">{t("kindShortAnswer")}</option>
              </select>
              <label>{t("questionPrompt")}</label>
              <input
                value={draft.prompt}
                onChange={(e) => update(index, { prompt: e.target.value })}
                required
              />
              {(draft.kind === "mcq" || draft.kind === "multi") && (
                <>
                  <label>{t("optionsOnePerLine")}</label>
                  <textarea
                    value={draft.optionsText}
                    onChange={(e) => update(index, { optionsText: e.target.value })}
                    required
                  />
                </>
              )}
              {draft.kind === "mcq" && options.length > 0 && (
                <>
                  <label>{t("correctOption")}</label>
                  <select
                    value={draft.correctIndex}
                    onChange={(e) => update(index, { correctIndex: Number(e.target.value) })}
                  >
                    {options.map((option, i) => (
                      <option key={i} value={i}>
                        {option}
                      </option>
                    ))}
                  </select>
                </>
              )}
              {draft.kind === "multi" && options.length > 0 && (
                <>
                  <label>{t("correctOptions")}</label>
                  {options.map((option, i) => (
                    <label key={i} style={{ display: "block", color: "inherit" }}>
                      <input
                        type="checkbox"
                        style={{ width: "auto", marginInlineEnd: "0.5rem" }}
                        checked={draft.correctIndices.includes(i)}
                        onChange={(e) =>
                          update(index, {
                            correctIndices: e.target.checked
                              ? [...draft.correctIndices, i]
                              : draft.correctIndices.filter((v) => v !== i),
                          })
                        }
                      />
                      {option}
                    </label>
                  ))}
                </>
              )}
              {draft.kind === "true_false" && (
                <>
                  <label>{t("correctOption")}</label>
                  <select
                    value={String(draft.correctAnswer)}
                    onChange={(e) => update(index, { correctAnswer: e.target.value === "true" })}
                  >
                    <option value="true">{t("trueLabel")}</option>
                    <option value="false">{t("falseLabel")}</option>
                  </select>
                </>
              )}
              {draft.kind === "short_answer" && (
                <>
                  <label>{t("acceptedAnswersOnePerLine")}</label>
                  <textarea
                    value={draft.acceptedText}
                    onChange={(e) => update(index, { acceptedText: e.target.value })}
                    required
                  />
                </>
              )}
              <label>{t("pointsLabel")}</label>
              <input
                type="number"
                min={1}
                max={100}
                value={draft.points}
                onChange={(e) => update(index, { points: Number(e.target.value) })}
              />
            </div>
          );
        })}

        <div className="row" style={{ marginTop: "0.5rem" }}>
          <button type="button" onClick={() => setDrafts((prev) => [...prev, emptyQuestion()])}>
            {t("addQuestion")}
          </button>
          <button type="submit">{t("create")}</button>
        </div>
        {error && <p className="error">{error}</p>}
      </form>
    </div>
  );
}
