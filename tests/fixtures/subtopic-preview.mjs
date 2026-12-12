import { randomUUID } from "node:crypto";

// Synthetic examples for exercising setup and grading in the isolated preview.
const topics = [
  ["subject-relative", "Che come soggetto", 30, "{name} ha salutato il vicino ___ abita a {city}.", "che"],
  ["object-relative", "Che come oggetto diretto", 30, "Ti restituisco il libro ___ mi ha prestato {name} a {city}.", "che"],
  ["preposition-cui", "Preposizione e cui", 50, "Ecco la persona di ___ ti ha parlato {name} a {city}.", "cui"],
  ["reference-coherence", "Antecedenti e coerenza dei riferimenti", 15, "{name} descrive un quartiere ___ si trova vicino al centro di {city}.", "che"],
  ["variable-relative", "Il quale e le sue forme", 20, "Completa con una forma di «il quale»: ecco la sala nella ___ {name} terrà la conferenza a {city}.", "quale"],
  ["possessive-cui", "Il cui, la cui, i cui, le cui", 20, "A {city}, {name} ha conosciuto una scrittrice il ___ romanzo è appena uscito.", "cui"],
  ["place-time-relative", "Dove e in cui: luogo e tempo", 20, "Quello è il giorno ___ {name} partirà per {city}. Usa «cui» con la preposizione.", "in cui"],
  ["relative-punctuation", "Relative restrittive ed esplicative: le virgole", 15, "Completa con una virgola: Mia sorella {name} ___ che abita a {city}, arriverà domani.", ","],
];
const names = ["Anna", "Bianca", "Carla", "Daria", "Elena", "Franca", "Giulia", "Irene", "Laura", "Marta"];
const cities = ["Bari", "Bologna", "Firenze", "Palermo", "Torino"];
const slug = "anteprima-pronomi-relativi";
const title = "Pronomi relativi: che, cui e il quale";
const category = "Pronomi relativi";

export async function insertSubtopicPreview(db) {
  const quiz = randomUUID(), edition = randomUUID(), revision = randomUUID();
  const filters = [{
    key: "subtopic",
    label: "Sottoargomenti",
    values: topics.map(([value]) => value),
    labels: topics.map(([value, label]) => ({ value, label })),
  }];
  const questions = topics.flatMap(([value, , count, prompt, answer]) => Array.from({ length: count }, (_, index) => ({
    id: value + "-" + (index + 1),
    prompt: prompt.replace("{name}", names[index % names.length]).replace("{city}", cities[Math.floor(index / names.length)]),
    metadata: { category, subtopic: value },
    answer,
  })));

  await db.query("begin");
  try {
    await db.query("insert into public.quizzes(id,slug,title,primary_category) values($1,$2,$3,$4)",
      [quiz, slug, "Pronomi relativi", "grammar:" + category]);
    await db.query("insert into public.quiz_editions(id,quiz_id,number) values($1,$2,1)", [edition, quiz]);
    await db.query("insert into public.edition_revisions(id,edition_id,number,title,settings,filters) values($1,$2,1,$3,$4,$5)",
      [revision, edition, title, { shuffleQuestions: true, shuffleOptions: true, correctionMode: "after-submit" }, JSON.stringify(filters)]);
    const items = JSON.stringify(questions);
    await db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata)
      select $1, item->>'id', position-1, 'text-input', item->>'prompt', item->'metadata'
      from jsonb_array_elements($2::jsonb) with ordinality as q(item, position)`, [revision, items]);
    await db.query(`insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers)
      select $1, item->>'id', 'text-input', array[item->>'answer']
      from jsonb_array_elements($2::jsonb) as q(item)`, [revision, items]);
    await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [revision]);
    await db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revision, edition]);
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
  return "/catalogo/" + slug + "/1";
}
