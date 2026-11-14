import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { applyPromptProposals, promptProposals, proposePrompt } from "@/lib/quiz/prompt-normalization";
import { AdminImport } from "@/components/admin-import";
import { AdminPreviewQuestion } from "@/components/admin-preview-question";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const question = { id: "stable", type: "text-input", prompt: "Completa la frase: È l’amica che ___ conosco.\nNota: Conserva l’accento.\nAltra riga." };
describe("conservative prompt proposals", () => {
  it.each(["Completa: ", "Completa la frase: ", "Scegli la forma corretta: "])("proposes only a self-contained single-blank sentence: %s", prefix => {
    const q = { ...question, type: "multiple-choice", prompt: prefix + "Vedo Luca e ___ saluto." };
    expect(proposePrompt(q, 7)).toMatchObject({ path: "questions[7].prompt", status: "safe", after: "Vedo Luca e ___ saluto." });
  });
  it("preserves every other field, source objects and note bytes; output is deterministic and idempotent", () => {
    const original = { questions: [{ ...question, acceptedAnswers: ["già"], explanation: "Perché.", metadata: { category: "articoli" } }] };
    const before = structuredClone(original);
    const result = applyPromptProposals(original);
    expect(result.questions[0]).toEqual({ ...original.questions[0], prompt: question.prompt.slice("Completa la frase: ".length) });
    expect(original).toEqual(before);
    expect(applyPromptProposals(original)).toEqual(result);
    expect(applyPromptProposals(result)).toEqual(result);
    expect(promptProposals(original.questions)).toHaveLength(1);
  });
  it.each([
    "Completa al passato prossimo: Io ___ a casa.",
    "Completa la frase con la forma richiesta: Io ___ a casa.",
    "Completa: io ___ a casa.",
    "Completa: Io ___ e tu ___.",
    "Completa: ___",
    "Completa: Trasforma la frase ___!",
    "Completa: Parliamo di Roma.\n→ ___ parliamo.",
    "Completa: <script>___</script>.",
    "Scegli la frase corretta.\nNota: andare al cinema.",
    "Scegli la forma corretta: Vedo ___!",
  ])("keeps uncertain or meaningful instructions exact with a review warning: %s", prompt => {
    const q = { ...question, prompt };
    expect(proposePrompt(q, 0)).toMatchObject({ status: "review", before: prompt, after: prompt });
    expect(applyPromptProposals({ questions: [q] }).questions[0]).toEqual(q);
  });
  it.each([
    ["Completa: Io ___ a casa.", { verb: "andare", tense: "presente", person: "io" }],
    ["Scrivi l’imperativo affermativo di «andare» per «tu». Scrivi soltanto la forma verbale.", { verb: "andare", tense: "imperativo", person: "tu", polarity: "affirmative" }],
    ["Scrivi l’imperativo negativo di «andare» per «Lei» (forma di cortesia).", { verb: "andare", tense: "imperativo", person: "Lei", polarity: "negative" }],
    ["Scrivi il pronome indiretto tonico per «io».", {}],
    ["Penso ___ una soluzione. (Indizio: Marta, trovare)", {}],
    ["Parliamo di Roma.\n→ ___ parliamo.", {}],
  ] as const)("preserves grammatical context and transformations: %s", (prompt, metadata) => {
    const q = { ...question, prompt, metadata };
    expect(applyPromptProposals({ questions: [q] }).questions[0]).toEqual(q);
  });
});
it("uses specialized practice presentation in admin while retaining original numbered heading and note description", () => {
  const prompt = "Coniuga 'andare' al presente: voi\nNota: Considera il soggetto.";
  const { container } = render(<AdminPreviewQuestion position={2} question={{ id: "conj", type: "text-input", prompt, metadata: { verb: "andare", tense: "presente", person: "voi" } }} />);
  expect(container.querySelectorAll("dl dd")).toHaveLength(3);
  expect(screen.getByRole("heading", { name: `2. ${prompt}` })).toBeInTheDocument();
  expect(screen.getByRole("textbox")).toHaveAccessibleDescription(`2. ${prompt}`);
  expect(screen.queryByText("Scrivi la risposta completa, con accenti e apostrofi.")).not.toBeInTheDocument();
});
it("requires an explicit simplification choice and a new preview after that choice", async () => {
  const q = { ...question, prompt: "Completa: Vedo ___!", acceptedAnswers: ["lo"] };
  const data = { questions: [q] };
  const report = { category: "articoli", group: "Gruppo", total: 1, subtopicCount: 0, subtopics: [], converted: false };
  const fetcher = vi.fn().mockResolvedValue({ status: 200, json: async () => ({ preview: true, data, report, proposals: promptProposals([q]), simplified: false, token: "token" }) });
  vi.stubGlobal("fetch", fetcher);
  try {
    render(<AdminImport />);
    fireEvent.change(screen.getByLabelText("Operazione"), { target: { value: "draft-revision" } });
    fireEvent.change(screen.getByLabelText("Contenuto JSON"), { target: { value: "source bytes" } });
    fireEvent.click(screen.getByRole("button", { name: "Anteprima dell’importazione" }));
    await screen.findByRole("heading", { name: "Controlla l’importazione" });
    expect(fetcher.mock.calls[0][1].headers["X-Import-Prompts"]).toBe("preserve");
    expect(screen.getByText(/Originale:/)).toHaveTextContent(q.prompt);
    fireEvent.click(screen.getByLabelText("Propongo di semplificare le istruzioni ridondanti"));
    expect(screen.queryByRole("heading", { name: "Controlla l’importazione" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Anteprima dell’importazione" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(fetcher.mock.calls[1][1]).toMatchObject({ body: "source bytes", headers: { "X-Import-Prompts": "simplify" } });
  } finally { vi.unstubAllGlobals(); }
});
