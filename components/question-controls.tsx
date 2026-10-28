import type { PublicQuestion } from "@/lib/quiz/public-question";
import { practiceIt as t } from "@/lib/strings/practice-it";

export function QuestionControls({ question, answer, onChange, disabled = false }: {
  question: PublicQuestion; answer: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  if (question.type === "multiple-choice") return <fieldset disabled={disabled} className="mt-5 min-w-0">
    <legend className="text-stone-600">{t.choice}</legend>
    <div className="mt-3 grid gap-3">{question.options.map((option) => <label key={option.id}
      className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border-2 p-4 ${answer === option.id ? "border-emerald-800 bg-emerald-50" : "border-stone-300 bg-white"}`}>
      <input className="mt-1 h-5 w-5 shrink-0 accent-emerald-800" type="radio" name={question.id}
        value={option.id} checked={answer === option.id} onChange={() => onChange(option.id)} />
      <span className="min-w-0 break-words">{option.text}</span>
    </label>)}</div>
  </fieldset>;
  return <div className="mt-5">
    <label htmlFor={`answer-${question.id}`} className="block font-semibold">{t.answer}</label>
    <p id={`hint-${question.id}`} className="mt-2 text-stone-600">{t.typed}</p>
    <input id={`answer-${question.id}`} aria-describedby={`hint-${question.id}`} type="text"
      className="mt-3 min-h-12 w-full min-w-0 rounded-lg border border-stone-500 bg-white px-3 py-3"
      value={answer} onChange={(event) => onChange(event.target.value)} maxLength={10000} disabled={disabled}
      autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
      onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
  </div>;
}
