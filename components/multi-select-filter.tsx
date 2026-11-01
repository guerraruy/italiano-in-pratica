import type { PracticeControl } from "@/lib/attempts/public-attempt";
import { practiceIt as t } from "@/lib/strings/practice-it";

/** Native disclosure and checkboxes keep keyboard and touch behavior familiar. */
export function MultiSelectFilter({ control, values, onChange, compact = false }: {
  control: PracticeControl; values: string[]; onChange: (values: string[]) => void; compact?: boolean;
}) {
  const choices = <>
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" className="action-secondary" onClick={() => onChange(control.options.map(({ value }) => value))}>{t.selectAll}</button>
      <button type="button" className="action-secondary" onClick={() => onChange([])}>{t.deselectAll}</button>
    </div>
    <div className={compact ? "mt-2 max-h-64 overflow-y-auto p-1" : "mt-2"}>
      {control.options.map(({ value, label }) => <label key={value} className="mt-2 flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-stone-500 p-3 has-checked:border-primary has-checked:bg-primary-soft">
        <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={values.includes(value)}
          onChange={(event) => onChange(event.target.checked ? [...values, value] : values.filter((item) => item !== value))} />
        <span className="min-w-0 break-words">{label}</span>
      </label>)}
    </div>
  </>;
  return <fieldset className="min-w-0">
    <legend className="font-semibold">{control.label}</legend>
    {compact ? <details className="mt-2 rounded-lg border border-stone-500 p-3">
      <summary aria-label={control.label} aria-describedby={`selection-${control.key}`} className="min-h-11 cursor-pointer rounded-sm py-2 text-primary-ink">
        <span id={`selection-${control.key}`} aria-live="polite">{t.selected(control.key, values.length, control.options.length)}</span>
      </summary>
      {choices}
    </details> : choices}
  </fieldset>;
}
