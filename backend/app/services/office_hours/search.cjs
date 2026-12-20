// Local scoring only. stdin supplies data, never JavaScript.
const { readFileSync, existsSync } = require("node:fs");
const makeRetriever = require("./retrieve.cjs");
const makeRecall = require("./memory.cjs");
const { lib, q, focus, prior, pin, selected } = JSON.parse(
  readFileSync(0, "utf8"),
);
const path = process.argv[2];
const glossary = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
const { run, record } = makeRetriever(lib, glossary);
const recall = makeRecall(lib, run);
const rows = prior.map((v) => ({
  course: lib.course,
  user: v.question,
  sent: { excerpts: v.refs, topics: v.topics },
  answer: { paragraphs: [{ sources: v.cited }] },
}));
const result = recall.resolve(q, rows, pin);
let { keys, topics, mode } = result;
if (focus) {
  // Follow a selected step even if it was several turns back. Keep searching for new context.
  const related = run(focus + " " + q);
  const eligible = (k) => record(k) && !record(k).local;
  keys = [...new Set([pin, ...selected, ...related.keys, ...keys])]
    .filter((k) => k && eligible(k))
    .slice(0, 10);
  topics = [
    ...new Set([
      ...topics,
      ...related.topics,
      ...prior.flatMap((v) => v.topics),
    ]),
  ]
    .filter((t) => lib.nodes[t]?.refs.some((k) => keys.includes(k)))
    .slice(0, 4);
  mode = prior.length ? "same" : "standalone";
}
if (!keys.length && !rows.length) {
  const words = q
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(
      (w) =>
        w.length >= 3 &&
        !/^(the|and|was|for|with|are|how|what|why|which|where|does|this|that|can|you|explain|course|class|about)$/.test(
          w,
        ),
    );
  keys = Object.values(lib.spans)
    .filter(
      (s) =>
        !s.local &&
        !s.lesson &&
        words.some((w) => s.text.toLowerCase().includes(w)),
    )
    .slice(0, 4)
    .map((s) => s.k);
}
process.stdout.write(JSON.stringify({ keys, topics, mode }));
