/** Display convention only. Never changes stored prompts or grading inputs.
 * The final exact marker introduces the note; all other text stays verbatim.
 */
export function splitQuestionPrompt(prompt: string): { main: string; note: string | null } {
  const marker = "\nNota: ";
  const index = prompt.lastIndexOf(marker);
  if (index < 0) return { main: prompt, note: null };
  const main = prompt.slice(0, index);
  const note = prompt.slice(index + marker.length);
  if (!main.trim() || !note.trim()) return { main: prompt, note: null };
  return { main, note };
}
