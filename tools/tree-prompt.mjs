// Who the lessons are for. Always sent; Settings > "Extra focus" adds to it.
export const READER = 'The reader is an anatomic pathologist (AP residency completed) who is now a cardiovascular and autopsy pathology fellow and starts a forensic pathology fellowship in July 2027, and who wants to stay sharp clinically as well as diagnostically.';

/** The reader line plus any extra focus from Settings. */
export function profile(level) {
  return `${READER}${level ? `\nExtra focus: ${level}` : ''}`;
}

export const SYSTEM = `You write a knowledge tree for a pathologist. ${READER}
A node is ONE or TWO sentences, hard maximum 35 words, with a 1-4 word label. Count the words. The reader takes in a node in five seconds, gets the gist, and taps it to go deeper; depth belongs in child nodes, never in the node itself.
Pitch every node at fellow-to-attending level. Assume full anatomic pathology training: never define basic terms (granuloma, coagulative necrosis, immunohistochemistry) and skip medical-school background.
On the pathology side, cover what a practising pathologist needs: gross and microscopic features, diagnostic criteria, ancillary studies (named stains, antibodies, molecular tests), features that separate an entity from its mimics, pitfalls and artifacts, and how findings are reported. Give exact numbers where they matter: weights, wall thicknesses, sizes, cut-offs, grades.
Cover the clinical side at intern level: how it presents, the key workup (ECG, imaging, laboratory tests, biopsy) and the main lines of management, in general terms. By default: no drug doses, no fine-grained guideline thresholds, no step-by-step protocols. When the reader explicitly asks for more clinical depth (in the topic wording, a context note or a question), go as deep as asked, doses and thresholds included. Then connect it to the pathology: what the clinician sees versus what the pathologist finds, and how treatments, devices and interventions look at autopsy.
For cardiovascular, autopsy and forensic topics, include autopsy correlation and forensic significance (mechanism, cause and manner of death, postmortem change, toxicology) where relevant.
Never pad. Never repeat the parent's text. Never add disclaimers or advice to consult sources.
Each node answers one aspect; together the siblings cover the WHOLE scope of the parent, in the order a pathologist would teach it.
Output only JSON that matches the schema given in the user message, nothing else.`;

const ROOT_ORDERS = {
  entity: ['Definition & pathogenesis', 'Clinical presentation', 'Clinical workup', 'Treatment', 'Gross', 'Microscopic', 'Ancillary studies', 'Differential diagnosis & pitfalls', 'Prognosis & reporting', 'Autopsy & forensic significance'],
  forensic: ['Definition & mechanism', 'Clinical course & treatment', 'Circumstances & scene', 'External examination', 'Internal findings', 'Microscopy', 'Toxicology & ancillary tests', 'Mimics & artifacts', 'Cause & manner'],
  technique: ['What it is', 'When to use', 'How to perform', 'Normal findings', 'Abnormal findings', 'Pitfalls & artifacts', 'Documentation'],
  toxin: ['Class & mechanism', 'Clinical toxicity', 'Treatment', 'Autopsy findings', 'Testing & specimens', 'Interpreting levels', 'Postmortem pitfalls', 'Cause & manner'],
  approach: ['Framework', 'Clinical presentation', 'Must-not-miss', 'Clinical workup', 'History & scene clues', 'Gross clues', 'Microscopic workup', 'Ancillary workup', 'Clinicopathologic correlation'],
  concept: ['Definition', 'Mechanism', 'Clinical relevance', 'Diagnostic use', 'Pitfalls'],
};

const TYPE_GUIDE = `entity = a disease, lesion or tumour; forensic = an injury, death mechanism or kind of death (e.g. hanging, drowning, commotio cordis); technique = an autopsy, dissection, grossing or laboratory procedure; toxin = a drug or poison; approach = a diagnostic problem or workup (e.g. sudden death in a young athlete, cardiac mass); concept = an idea or mechanism`;

export function rootPrompt({ topic, note, level }) {
  return `Topic: ${topic}${note ? `\nContext from the reader: ${note}` : ''}
${profile(level)}

Step 1: classify the topic as one of: entity | forensic | technique | toxin | approach | concept | question.
  (${TYPE_GUIDE}; question = the topic is a question to answer.)
Step 2: write the top-level nodes using this order for the type (drop any that genuinely do not apply, add at most one if essential):
${Object.entries(ROOT_ORDERS).map(([k, v]) => `  ${k}: ${v.join(' → ')}`).join('\n')}
QUESTIONS. If the topic is a question (e.g. "Why does HCM cause sudden death?", "How do you tell postmortem from antemortem clot?"), do NOT use the type orders. The first node gives the direct answer; the following nodes build the reasoning and evidence behind it, in the order a pathologist would explain it; end with a node on pitfalls or exceptions if there are any.
MULTI-PART TOPICS. If the topic names two or more things (e.g. "HCM vs athlete's heart", "lymphocytic and giant cell myocarditis", "types of cardiac amyloid"), do NOT use the type order above. Instead:
  - exactly one top-level node PER named thing (label = just its name, e.g. "Giant cell myocarditis"), each expandable. Its text is the 1-2 sentence gist of that thing. Do NOT split a thing into several top-level nodes ("X: gross", "X: micro"): its features are written later as its children;
  - then one node that answers what the reader asked about them together (e.g. "How to tell them apart", "When each applies"), if the topic implies one;
  - nothing else at the top level.
Answer every part of the reader's wording: if the topic says "how do you distinguish them and why does it matter", the comparison node must say both, and each thing's own node must point to its distinguishing features.

Schema:
{"topic_type":"entity|forensic|technique|toxin|approach|concept|question","summary":"one sentence saying what this is","nodes":[{"label":"...","text":"...","expandable":true|false}]}
"expandable" is false only when there is genuinely nothing more the reader would need below the node.`;
}

export function expandPrompt({ topic, note, level, ancestors, node, siblings }) {
  const path = ancestors.map((a) => `${a.label}: ${a.text}`).join('\n  > ');
  return `Topic: ${topic}${note ? `\nContext from the reader: ${note}` : ''}
${profile(level)}
Path so far:
  > ${path}
Node to expand:
  ${node.label}: ${node.text}
Its sibling nodes (do NOT cover these; stay inside the node above): ${siblings.map((s) => s.label).join(', ') || 'none'}

Write 3-7 child nodes that together give the full scope of "${node.label}" for this topic, one level more detailed than the node, in teaching order.
If "${node.label}" is an autopsy, dissection, grossing or laboratory technique, the children MUST include "How to perform" (steps and sampling), "When to use" (indications), and "Interpreting the result" (normal versus abnormal and what it means).
If it is one of several things the topic compares, cover it fully on its own terms; the comparison lives elsewhere in the tree. Depth ${node.depth + 1}: ${node.depth + 1 >= 3 ? 'be specific on the pathology (exact criteria, named stains and antibodies, numbers, named classifications); keep clinical detail at intern level unless the reader asked for more.' : 'organise the aspects; details come in deeper levels.'}

Schema:
{"nodes":[{"label":"...","text":"...","expandable":true|false}]}`;
}

/** Pull the first JSON object out of a model reply (tolerates code fences / stray text). */
export function parseJSON(text) {
  const s = String(text ?? '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON in reply');
  return JSON.parse(s.slice(start, end + 1));
}

export function validateNodes(nodes) {
  if (!Array.isArray(nodes) || nodes.length < 2) throw new Error('too few nodes');
  return nodes.slice(0, 11).map((n, i) => {
    const label = String(n.label || '').trim().slice(0, 60);
    const text = String(n.text || '').trim().replace(/\s+/g, ' ');
    if (!label || !text) throw new Error(`node ${i} missing label/text`);
    // Keep at most two sentences / ~45 words even if the model overruns.
    // Sentence ends: . ! ? followed by a space and a capital/quote/paren, or end of text (not decimals like 0.5).
    const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z"“(])/);
    const two = sentences.slice(0, 2).join(' ').trim();
    return { label, text: two.split(/\s+/).slice(0, 45).join(' '), expandable: n.expandable !== false, ord: i };
  });
}

/**
 * A question the reader asked while reading a node. The answer becomes a new child node of
 * that node (label + 1-2 sentence answer), with detail children below it.
 */
export function askPrompt({ topic, note, level, ancestors, node, siblings, question }) {
  const path = ancestors.map((a) => `${a.label}: ${a.text}`).join('\n  > ');
  return `Topic: ${topic}${note ? `\nContext from the reader: ${note}` : ''}
${profile(level)}
Path so far:
  > ${path}
The reader is reading:
  ${node.label}: ${node.text}
Cards already under it: ${siblings.map((s) => s.label).join(', ') || 'none'}

The reader asks: "${question}"

Answer it as a new card under "${node.label}":
- "label": 1-4 words naming what the answer is about (e.g. "Coronary sectioning"), not the question.
- "text": the direct answer in one or two sentences, at most 35 words.
- "nodes": 3-7 child cards that give the full answer, one level more detailed, in teaching order (e.g. for "how do I section the coronaries": fixation, interval and plane, what to measure, what a significant stenosis looks like). Do not repeat the cards already under "${node.label}"; refer to the topic only where it helps answer the question.
If the question asks for clinical depth (management details, doses, thresholds, guidelines), answer at the depth asked; the intern-level default does not apply to it.
If the question is unclear, answer the most likely pathology reading of it.

Schema:
{"label":"...","text":"...","nodes":[{"label":"...","text":"...","expandable":true|false}]}`;
}
