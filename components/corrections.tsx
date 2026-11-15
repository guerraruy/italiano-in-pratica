"use client";

import { useState } from "react";
import { normalizeAnswer } from "@/lib/quiz/normalization";
import { correctionAnswers, correctionBlank } from "@/lib/quiz/correction-presentation";
import { splitQuestionPrompt } from "@/lib/quiz/prompt-presentation";
import { PromptNote } from "@/components/prompt-text";
import { ExplanationToggle } from "@/components/explanation-toggle";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
import type { AttemptResult } from "@/lib/attempts/result";
import { practiceIt as t } from "@/lib/strings/practice-it";

type Filter = "all" | "incorrect" | "unanswered";

/** Shared read-only corrections for trusted completed results and saved history. */
export function Corrections({ questions, result }: { questions: PublicAttempt["questions"]; result: AttemptResult }) {
  const [filter, setFilter] = useState<Filter>("all");
  const items = questions.map((question, index) => ({ question, index, item: result.items.find(item => item.questionId === question.id) }))
    .filter(({ item }) => item && (filter === "all" || (filter === "unanswered" ? normalizeAnswer(item.answer) === "" : !item.correct && normalizeAnswer(item.answer) !== "")));
  return <section className="mt-6 min-w-0" aria-label={t.corrections}>
    <h3 className="text-xl font-semibold">{t.corrections}</h3>
    <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label={t.correctionFilter}>
      {([["all", t.allCorrections], ["incorrect", t.onlyIncorrect], ["unanswered", t.onlyUnanswered]] as const).map(([value, label]) =>
        <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}
          className={`min-h-11 min-w-11 rounded-lg px-2 text-sm font-semibold ${filter === value ? "bg-stone-800 text-white" : "text-stone-700 hover:bg-stone-100"}`}>{label}</button>)}
    </div>
    <p className="sr-only" role="status">{t.shownCorrections(items.length)}</p>
    {items.length === 0 ? <p className="mt-3 text-stone-600">{t.noCorrections}</p> :
      <ol className="mt-3 grid min-w-0 gap-3">{items.map(({ question, item, index }) => {
        if (!item) return null;
        const unanswered = normalizeAnswer(item.answer) === "";
        const display = (answer: string) => question.type === "multiple-choice" ? question.options.find(option => option.id === answer)?.text ?? t.unavailableAnswer : answer;
        const answers = item.correctAnswers.map(display);
        const { main, note } = splitQuestionPrompt(question.prompt);
        const blank = correctionBlank(main, answers);
        const { primary, alternatives } = correctionAnswers(answers, display(item.answer), item.correct);
        const status = unanswered ? t.badgeUnanswered : item.correct ? t.badgeCorrect : t.badgeIncorrect;
        const statusClass = unanswered ? "bg-stone-200 text-stone-800" : item.correct ? "bg-emerald-700 text-white" : "bg-red-700 text-white";
        const answerClass = `rounded px-1.5 py-0.5 font-bold align-baseline box-decoration-clone ${item.correct && !unanswered ? "bg-emerald-50 text-emerald-900" : "bg-stone-100 text-stone-950"}`;
        return <li key={question.id} value={index + 1} className="min-w-0 rounded-xl border border-stone-200 p-3 [overflow-wrap:anywhere] sm:px-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2">
            <h4 className="text-sm font-semibold text-stone-600">{t.question(index + 1, result.total)}</h4>
            <span className={`rounded-md px-2 py-1 text-xs font-bold ${statusClass}`}>{status}</span>
            <div className="col-span-3 row-start-2 mt-1">
              <p className="whitespace-pre-wrap text-lg leading-relaxed">{blank ? <>{blank.before}<strong className={answerClass}>{primary}</strong>{blank.after}</> : main}</p>
              {note !== null && <PromptNote compact note={note} />}
              {!blank && <p className="mt-1 whitespace-pre-wrap text-base leading-relaxed"><span className="sr-only">{answers.length > 1 ? t.accepted : t.compactAnswer}: </span>{answers.map((answer, position) => <span key={position}>{position > 0 && " / "}<strong className={answerClass}>{answer}</strong></span>)}</p>}
              {blank && alternatives.length > 0 && <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-stone-600">{t.otherAccepted}: {alternatives.join(" / ")}</p>}
              {!unanswered && !item.correct && <p className="mt-1 whitespace-pre-wrap text-base text-red-800"><span aria-hidden="true">✗ </span><span className="sr-only">{t.wrongSubmitted}: </span>{display(item.answer)}</p>}
            </div>
            {item.explanation && <ExplanationToggle explanation={item.explanation} />}
          </div>
        </li>;
      })}</ol>}
  </section>;
}
