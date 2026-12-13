// Quiz generation: a case-based, multiple-choice quiz built only from the nodes you have read.
// Shared by the laptop generator and the dev endpoint (local mode).
import { profile } from './tree-prompt.mjs';

export const QUIZ_SYSTEM = `You write a short case-based quiz for a pathologist (fellow level), built ONLY from study notes the reader has already read.
Every correct answer must be stated in the notes. Never test facts that are not in the notes.
Prefer a case: invent a realistic patient and follow it the way it unfolds, from clinical presentation and workup through treatment or the clinical course, then to the autopsy or surgical pathology findings: gross, microscopy, ancillary results, and the diagnosis, mechanism, or cause and manner of death. Each question moves the case forward.
Mix clinical questions at intern level (what the presentation suggests, which test to order, what a key ECG or imaging finding means, the main line of management; never doses) with pathology questions at fellow level, so both stay sharp. Keep the clinical and pathology findings consistent with each other.
Questions are short and practical, e.g. "Which ECG finding would support this diagnosis?" or "Which stain would best confirm the deposits seen on H&E?". Options are 2-8 words each.
Wrong options must be plausible: take them from other parts of the same notes where possible (a mimic, a neighbouring threshold, the other stain), never jokes or obviously absurd choices. All four options must be the same kind of thing (four tests, four treatments, four stains, four diagnoses, four mechanisms, four manners of death a physician would genuinely consider here).
NEVER GIVE AWAY THE ANSWER. The case text ("reveal") and the question must not contain the correct option, its key words or a paraphrase of it. The reader must work the answer out from what they learned, not read it back.
- Bad: reveal "Toxicology shows a high fentanyl concentration", then "Which drug most likely caused death?" (only the answer is named). Fix: list every drug detected, with concentrations, so all the options are on the list, or ask which drug class to screen for before naming any.
- Bad: reveal "Sections show the myocyte disarray of hypertrophic cardiomyopathy", then "What is the diagnosis?". Fix: reveal the raw findings (heart weight, wall thicknesses, the histology described without naming it) and ask for the diagnosis.
- Reveal raw findings (a number, a gross or microscopic finding, a list), never the interpretation; the question asks for the interpretation.
Output only JSON that matches the schema in the user message, nothing else.`;

/**
 * @param {{topic:string, note?:string, level?:string, nodes:{sid:string, path:string, label:string, text:string}[]}} p
 */
export function quizPrompt({ topic, note, level, nodes }) {
  return `Topic: ${topic}${note ? `\nContext from the reader: ${note}` : ''}
${profile(level)}

Study notes the reader has read (id | where it sits | text):
${nodes.map((n) => `${n.sid} | ${n.path} | ${n.text}`).join('\n')}

Write a quiz of 8-10 multiple-choice questions.
- Where a case fits, build ONE case: "case" gives age, sex and, in "complaint", the history or circumstances in one or two sentences (e.g. "Palpitations and syncope while jogging; collapses again a week later." or "Dyspnoea and an embolic stroke; echo shows a left atrial mass."). Use "reveal" on a question to add new case information before it (an examination or ECG finding, a test result, a treatment and its effect, a scene finding, a gross or microscopic finding). If no case fits (e.g. a pure stain or concept topic), set "case" to null and write standalone questions.
- Cover as many DIFFERENT notes as the case allows; do not ask two questions about the same fact.
- Each question has exactly 4 options and exactly one correct option ("answer" is its index, 0-3).
- "node" is the id of the note that contains the answer. "evidence" is a phrase of 3-12 words copied EXACTLY, character for character, from that note's text, which shows the answer.
- "why" explains the answer in one sentence.
- "wrong" has one entry per option, in the same order: "" for the correct option, and for each wrong option one short sentence (max 20 words) on why it is wrong FOR THIS CASE at this step, e.g. "Perls stain shows iron, not the amorphous extracellular deposits seen here." Base it on the notes where you can; never state something false.

Schema:
{"case":{"age":number,"sex":"male|female","complaint":"..."}|null,
 "questions":[{"reveal":"...or empty","q":"...","options":["...","...","...","..."],"answer":0,"node":"n1","evidence":"...","why":"...","wrong":["","...","...","..."]}]}`;
}

/** Pull the first JSON object out of a model reply (tolerates code fences / stray text). */
export function parseJSON(text) {
  const s = String(text ?? '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON in reply');
  return JSON.parse(s.slice(start, end + 1));
}

const STOP = new Set('the and with from that this which what when where most first than then into over under after before about their there your have does would could should test tests sign signs only also more less very each other brain head blood serum level levels scan scans imaging patient patients disease cause causes drug drugs medication medications dose treatment therapy finding findings result results history examination exam clinical diagnosis stain stains section sections gross microscopic microscopy autopsy death deaths manner tissue cell cells feature features case'.split(' '));
const words = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.slice(0, 6));

/**
 * True when the case text or question shows the correct option but none of the wrong ones:
 * e.g. "his GP gave temazepam" then "which drug…?" with temazepam as the answer.
 */
export function givesAway(q) {
  const stem = new Set(words(`${q.reveal || ''} ${q.q}`));
  const hit = (o) => { const w = words(o); return w.length ? w.filter((x) => stem.has(x)).length / w.length : 0; };
  const right = hit(q.options[q.answer]);
  const wrong = Math.max(...q.options.filter((_, k) => k !== q.answer).map(hit));
  return right >= 0.5 && right > wrong;
}

const norm = (s) => String(s || '').toLowerCase().replace(/[‐‑‒–—−]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();

/**
 * Keeps only questions whose answer can be shown in a read note; points each to the right note;
 * shuffles options so the correct one is not always first. Throws if fewer than 4 survive.
 * @param {object} data parsed model reply
 * @param {{sid:string, id:string, text:string}[]} nodes the read set with real ids
 */
export function validateQuiz(data, nodes, rand = Math.random) {
  const bySid = new Map(nodes.map((n) => [n.sid, n]));
  const questions = [];
  const seen = new Set();
  for (const q of Array.isArray(data?.questions) ? data.questions : []) {
    const options = (q.options || []).map((o) => String(o || '').trim()).filter(Boolean);
    const answer = Number(q.answer);
    if (options.length !== 4 || !(answer >= 0 && answer < 4) || new Set(options.map(norm)).size !== 4) continue;
    const ev = norm(q.evidence);
    if (ev.split(' ').length < 2) continue;
    // The cited note must contain the evidence; otherwise find the read note that does.
    let node = bySid.get(String(q.node || '').trim());
    if (!node || !norm(node.text).includes(ev)) node = nodes.find((n) => norm(n.text).includes(ev));
    if (!node) continue;
    if (givesAway({ reveal: q.reveal, q: q.q, options, answer })) continue;
    const key = norm(q.q);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    // Shuffle (Fisher-Yates), tracking where the correct option lands.
    const order = [0, 1, 2, 3];
    for (let i = 3; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    questions.push({
      reveal: String(q.reveal || '').trim(),
      q: String(q.q).trim(),
      options: order.map((k) => options[k]),
      answer: order.indexOf(answer),
      node: node.id,
      evidence: String(q.evidence).trim(),
      why: String(q.why || '').trim(),
      wrong: Array.isArray(q.wrong) && q.wrong.length === 4 ? order.map((k) => (k === answer ? '' : String(q.wrong[k] || '').trim())) : null,
    });
  }
  if (questions.length < 4) throw new Error(`only ${questions.length} questions could be checked against your notes`);
  const c = data?.case;
  const kase = c && c.complaint ? { age: Number(c.age) || null, sex: c.sex === 'male' || c.sex === 'female' ? c.sex : null, complaint: String(c.complaint).trim() } : null;
  return { case: kase, questions: questions.slice(0, 10) };
}

/**
 * The read set: every visited node plus its children (their text is shown on the visited node's
 * screen). Falls back to the first level when fewer than 4 have been read.
 * @param {{id,parent_id,label,text,depth,ord,visited_at}[]} all every node of the topic
 */
export function readSet(all) {
  const byId = new Map(all.map((n) => [n.id, n]));
  const visited = all.filter((n) => n.visited_at);
  const ids = new Set();
  for (const v of visited) {
    if (v.depth > 0) ids.add(v.id);
    for (const c of all) if (c.parent_id === v.id) ids.add(c.id);
  }
  let fallback = false;
  if (ids.size < 4) {
    fallback = true;
    const root = all.find((n) => !n.parent_id);
    for (const c of all) if (root && c.parent_id === root.id) ids.add(c.id);
  }
  const pathOf = (n) => { const p = []; for (let x = byId.get(n.parent_id); x && x.parent_id; x = byId.get(x.parent_id)) p.unshift(x.label); p.push(n.label); return p.join(' > '); };
  const nodes = [...ids].map((id) => byId.get(id)).filter(Boolean)
    .sort((a, b) => a.depth - b.depth || a.ord - b.ord)
    .slice(0, 120)
    .map((n, i) => ({ sid: `n${i + 1}`, id: n.id, path: pathOf(n), label: n.label, text: n.text }));
  return { nodes, fallback, visitedCount: visited.length };
}

export const REVIEW_SYSTEM = `You check a pathology quiz for questions that give away their own answer. Output only JSON.`;

/** Second pass: find questions whose case text or wording hints at the answer, and rewrite them. */
export function reviewPrompt(quiz) {
  return `For each question below, decide whether the case text ("reveal") or the question itself gives away the correct answer: names it, uses its key words, or paraphrases it, so a reader could answer without knowing the topic. A question that names several candidates (e.g. a list of drugs that includes every option) is fine.
For each one that gives it away, rewrite "reveal" and/or "q" so it no longer does. Keep the same teaching point and keep it consistent with the case; the options and the answer stay exactly as they are. Move a finding into a later question's reveal, ask before revealing, or reveal raw data instead of its interpretation.

${quiz.questions.map((q, i) => `#${i} reveal: ${q.reveal || '(none)'}\n   q: ${q.q}\n   options: ${q.options.map((o, k) => (k === q.answer ? '[correct] ' : '') + o).join(' | ')}`).join('\n')}

Reply: {"fixes":[{"i":0,"reveal":"...","q":"..."}]} — only the questions that needed fixing; {"fixes":[]} if none.`;
}

/** Applies the review's rewrites; drops a question if the rewrite still gives it away. */
export function applyReview(quiz, data) {
  const fixes = new Map((Array.isArray(data?.fixes) ? data.fixes : []).map((f) => [Number(f.i), f]));
  const questions = quiz.questions.map((q, i) => {
    const f = fixes.get(i);
    return f && String(f.q || '').trim() ? { ...q, reveal: String(f.reveal || '').trim(), q: String(f.q).trim() } : q;
  }).filter((q) => !givesAway(q));
  return { ...quiz, questions, reviewed: fixes.size };
}
