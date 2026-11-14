import { normalizeAnswer } from "@/lib/quiz/normalization";
import { PromptText } from "@/components/prompt-text";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
import type { AttemptResult } from "@/lib/attempts/result";
import { practiceIt as t } from "@/lib/strings/practice-it";
/** Shared read-only corrections for trusted completed results and saved history. */
export function Corrections({ questions, result }: { questions: PublicAttempt["questions"]; result: AttemptResult }) {
  const items = questions.map(question => ({ question, item: result.items.find(item => item.questionId === question.id) }));
  return (    <>
      <h3 className="mt-8 text-xl font-semibold">{t.corrections}</h3>
      <ol className="mt-4 grid min-w-0 gap-5">{items.map(({ question, item }, index) => {
        if (!item) return null;
        const unanswered = normalizeAnswer(item.answer) === "";
        const display = (answer: string) => question.type === "multiple-choice" ? question.options.find((option) => option.id === answer)!.text : answer;
        return <li key={question.id} className="min-w-0 rounded-xl border border-stone-300 p-4">
          <h4 className="font-semibold">{t.question(index + 1, result.total)}</h4>
          <PromptText prompt={question.prompt} />
          <p className={`mt-3 font-semibold ${item.correct ? "text-emerald-900" : "text-red-800"}`}><span aria-hidden="true">{item.correct ? "✓" : "✗"} </span>{unanswered ? t.unansweredItem : item.correct ? t.correct : t.incorrect}</p>
          <dl className="mt-3 space-y-2">
            <div><dt className="font-semibold">{t.answer}</dt><dd className="whitespace-pre-wrap">{unanswered ? t.noAnswer : display(item.answer)}</dd></div>
            <div><dt className="font-semibold">{item.correctAnswers.length > 1 ? t.accepted : t.correctAnswer}</dt><dd><ul className="list-inside list-disc">{item.correctAnswers.map((answer, position) => <li className="whitespace-pre-wrap" key={position}>{display(answer)}</li>)}</ul></dd></div>
            {item.explanation && <div><dt className="font-semibold">{t.explanation}</dt><dd className="whitespace-pre-wrap">{item.explanation}</dd></div>}
          </dl>
        </li>;
      })}</ol>
    </>);
}
