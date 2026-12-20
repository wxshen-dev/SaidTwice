// The retrieval engine knows the schema, not the course, authors, dates, topics or source IDs.
function makeRetriever(lib, glossary) {
  const { docs, refs, nodes, spans, course } = lib,
    all = Object.values(docs),
    ideas = Object.values(nodes);
  if (
    all.some((d) => d.course !== course) ||
    Object.values(spans).some((s) => !docs[s.doc]?.keys.includes(s.k)) ||
    Object.values(refs).some((r) => !spans[r.origin] || spans[r.origin].local)
  )
    throw Error("course scope");
  const record = (k) => refs[k] || spans[k],
    unique = (a) => [...new Set(a)];
  const norm = (s) =>
    String(s || "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/([a-z])-\s*\n([a-z])/g, "$1")
      .replace(/[’']/g, "")
      .replace(/[_\s-]+/g, " ")
      .trim();
  const stop = new Set(
    "to for by if as in or be their is it am an so on of do at do its use en zh by all no but can than such our new other another they were has most there have one people system example using only example about way by general know two as case which this these those that you your about what when why who which can does have how where from with but for was and into the those not what would could tell using tell did are want like explain will her his said just use also through our they them question remember need still most like help make something because even paper article class lecture professor understand class course really please talk give more some one example another study studies information research abstract introduction title pdf reading".split(
      " ",
    ),
  );
  const stem = (w) =>
    w.length > 5 ? w.replace(/ies$/, "y").replace(/(ing|ed|es|s)$/, "") : w;
  function words(raw) {
    const v = norm(raw);
    const en = (v.match(/[a-z0-9]{2,}/g) || [])
      .filter((w) => !stop.has(w) && !/^\d+$/.test(w))
      .map(stem);
    const zh = (
      v
        .replace(
          /为什么|怎么|如何|课堂|老师|上课|哪个|一下|提问|问题|意思|理解|需要|哪些|这篇|比较|例子|怎么回事|没有|讲了|讲过|之前|那个|一个|这个|什么|什么样|哪里|我想|能不能|讲讲|文章|材料|到底|解释一下|看到|如果|能不|他们|说的|就是|是不是|老师说|如何|里面|能说|不懂|怎样|我们|有关|关于|还是|还有|例子|原文|简单|案例|没听懂|那些|讲的|新的|换个|换一|听不懂|之间|区别|论文|为什么|而且|同学|情况|可以|知识点/g,
          " ",
        )
        .match(/[\u3400-\u9fff]{2,}/g) || []
    ).flatMap((s) =>
      Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2)),
    );
    return [...en, ...zh].filter(
      (w) => !["研究", "知识", "是什", "才算", "时候", "就是"].includes(w),
    );
  }
  const text = {},
    dist = {},
    post = new Map(),
    sizes = {},
    labels = {},
    cterms = {},
    support = {},
    termsByConcept = {},
    pairs = {};
  const chapters = Object.values(spans).filter((r) => !r.lesson);
  const rows = [...chapters, ...Object.values(refs)];
  for (const r of rows) {
    const k = r.k,
      body = (text[k] = norm(r.text)),
      counts = new Map();
    const ts = words(body);
    sizes[k] = ts.length;
    for (const t of ts) counts.set(t, (counts.get(t) || 0) + 1);
    for (const [w, n] of counts) {
      if (!post.has(w)) post.set(w, []);
      post.get(w).push([k, n]);
    }
  }
  const idf = (w) =>
    Math.log(1 + (rows.length + 1) / (1 + (post.get(w)?.length || 0)));
  for (const d of all) labels[d.id] = norm(d.name + " " + d.title);
  for (const n of ideas) {
    const k = n.id;
    pairs[k] = (n.pairs || []).map(([a, b]) => [
      new Set(words(a + " " + b)),
      words(a + " " + b),
    ]);
    const illustration = (n.pairs || [])
      .filter(([a]) => a === n.example)
      .map((a) => a[1]);
    const fields = [
      n.name.join(" "),
      [n.example, ...illustration].join(" "),
      n.note,
      n.parts,
      ...(n.pairs || []).flat(),
    ];
    const weights = (cterms[k] = new Map());
    fields.forEach((s, i) => {
      for (const w of words(s))
        weights.set(
          w,
          Math.max(weights.get(w) || 0, [3, 2.55, 1.3, 0.78][i] || 0.55),
        );
    });
    for (const w of weights.keys()) dist[w] = (dist[w] || 0) + 1;
    for (const r of n.refs)
      if (record(r) && !record(r).local) (support[r] ??= []).push(k);
    termsByConcept[k] = unique(
      words(n.name[0] + " " + n.example + " " + n.note).filter(
        (w) => /^[a-z]/.test(w) && post.has(w),
      ),
    );
  }
  const byScore = (bag) =>
    Object.keys(bag)
      .filter((k) => bag[k] > 0)
      .sort(
        (a, b) =>
          bag[b] - bag[a] || a.localeCompare(b, undefined, { numeric: true }),
      );
  // The dictionary proposes spellings, never evidence. Require an adjacent pair in a
  // course term or a rare word in BOTH an example and the corresponding class excerpt.
  const phrasesInCourse = new Map(),
    classTerms = new Map();
  const forms = (w) =>
    unique([
      w,
      w.replace(/s$/, ""),
      w.replace(/s$/, "").replace(/(?:ic|ant|ent|er|or|ed|ing|al)$/, ""),
    ]).filter((x) => x.length >= 4 || (x === w && x.length >= 2));
  for (const title of [
    ...ideas.map((n) => norm(n.name[0])),
    ...all.filter((d) => d.type === "reading").map((d) => labels[d.id]),
  ]) {
    const parts = title.split(/[^a-z]+/).filter(Boolean);
    for (let i = 1; i < parts.length; i++)
      for (const a of forms(parts[i - 1]))
        for (const z of forms(parts[i])) {
          const pair = a + " " + z;
          if (
            pair.length >= 7 &&
            !stop.has(a) &&
            !stop.has(z) &&
            !phrasesInCourse.has(pair)
          )
            phrasesInCourse.set(pair, parts[i - 1] + " " + parts[i]);
        }
  }
  for (const n of ideas) {
    const ex = norm(n.example).match(/[a-z]{6,}/g) || [];
    for (const w of ex) {
      if (
        stop.has(w) ||
        !n.refs.some((k) => refs[k] && text[k].split(/[^a-z]+/).includes(w)) ||
        (post.get(stem(w)) || []).length > rows.length * 0.012
      )
        continue;
      for (const base of forms(w))
        if (base.length >= 5) classTerms.set(base, w);
    }
  }
  function bilingualHint(v) {
    if (typeof glossary === "undefined" || v.length > 260 || !/[一-龥]/.test(v))
      return;
    const chunks = [];
    for (const match of v.matchAll(/[一-龥]{2,}/g)) {
      const s = match[0];
      for (let i = 0; i < s.length; i++)
        for (let n = Math.min(7, s.length - i); n >= 2; n--) {
          const word = s.slice(i, i + n),
            dict = glossary[word];
          if (dict)
            chunks.push({
              start: match.index + i,
              end: match.index + i + n,
              choices: dict.split("|"),
            });
        }
    }
    const titles = new Set(),
      examples = new Set();
    for (const c of chunks) {
      for (const x of c.choices) {
        if (classTerms.has(x)) examples.add(classTerms.get(x));
        if (phrasesInCourse.has(x)) titles.add(phrasesInCourse.get(x));
        for (const z of chunks)
          if (c.end === z.start)
            for (const y of z.choices)
              if (phrasesInCourse.has(x + " " + y))
                titles.add(phrasesInCourse.get(x + " " + y));
      }
    }
    if (titles.size === 1) return [...titles][0];
    if (!titles.size && examples.size === 1) return [...examples][0];
  }
  function run(query, previous = [], pin = null, browse = false) {
    const v = norm(query),
      tokens = unique(words(v)),
      last = previous.at(-1);
    const concepts = {},
      direct = {},
      grade = {},
      docsScore = {},
      expansion = new Map(),
      links = {},
      reasons = {};
    const groups = (v.match(/[a-z]+(?: [a-z]+)+/g) || []).flatMap((s) => {
      const words = s.split(" ");
      return words
        .slice(0, -1)
        .map((w, i) => [w, words[i + 1]])
        .filter(
          ([a, b]) => !stop.has(a) && !stop.has(b) && a.length + b.length >= 8,
        )
        .map((xs) => xs.join(" "));
    });
    const prior = last?.topics?.filter((k) => nodes[k]) || [];
    const cue =
      /^(那|这个|如果|前面|怎样|所以|为什么|再|能不能|怎么|比如|具体|换|简单|还是|你说|刚才|这样|也就是说|可是|但|它|我还是|what if|why|then|how about|and |if |but |can you|could you|another|explain that)/.test(
        v,
      );
    const comparison =
      /对比|区分|区别|异同|不同|比较|\b(?:difference between|compare|contrast|vs)\b/.test(
        v,
      );
    const weekNum = [
      "",
      "一",
      "二",
      "三",
      "四",
      "五",
      "六",
      "七",
      "八",
      "九",
      "十",
      "十一",
      "十二",
      "十三",
      "十四",
      "十五",
      "十六",
    ];
    const week = v.match(
      /(?:week\s*|第\s*)([一二三四五六七八九十\d]+)\s*(?:周)?/i,
    )?.[1];
    const weekId =
      week && (/^\d+$/.test(week) ? Number(week) : weekNum.indexOf(week));
    const page = Number(
      v.match(/(?:pdf(?:\s*page)?\s*|第\s*|page\s*)(\d+)\s*(?:页)?/i)?.[1],
    );
    const includeList = weekId && /读|看|阅读|文章|reading|assign/.test(v);
    const isAdmin =
      /课程大纲|教学大纲|作业要求|期中考试|考试规则|提交要求|办公室时间|办公时间|syllabus|office hours|midterm (?:exam|date|rules)|\b(?:assignment|homework|project)\b.{0,35}\b(?:due|deadline|submit|instructions?|guidelines?|requirements?|rubric|worth)\b|\b(?:due date|submit|turn in|deadline|instructions?|rubric)\b.{0,35}\b(?:assignment|project|homework)\b/.test(
        v,
      );
    const typed = record(pin);
    const add = (bag, k, val) => {
      bag[k] = (bag[k] || 0) + val;
    };
    const boost = (w, n) => {
      if (post.has(w)) expansion.set(w, Math.max(expansion.get(w) || 0, n));
    };
    const addWord = (w, weight, bag) => {
      for (const [key, tf] of post.get(w) || []) {
        const klen = refs[key] ? 18 : 108;
        const bm =
          (2.2 * tf) / (tf + 1.2 * (0.55 + (0.45 * sizes[key]) / klen));
        add(bag, key, bm * idf(w) * weight);
      }
    };
    for (const w of tokens) addWord(w, 1, direct);
    for (const n of ideas) {
      const fields = cterms[n.id],
        title = n.name.map(norm);
      let score = 0;
      if (title.some((t) => t.length > 1 && v.includes(t))) score += 16;
      for (const w of tokens)
        if (fields.has(w)) {
          score +=
            fields.get(w) *
            Math.log(1 + ideas.length / (1 + dist[w])) *
            (dist[w] > ideas.length * 0.28 ? 0.16 : 1);
        }
      if (n.refs.includes(pin)) score += 22;
      if (score >= 2.6) concepts[n.id] = score;
    }
    if (
      !typed &&
      !last &&
      /^[\u3400-\u9fff]{4,6}$/.test(v) &&
      tokens.length >= 3
    ) {
      for (const id of Object.keys(concepts))
        if (
          tokens.filter((w) => cterms[id].has(w)).length < 2 &&
          !nodes[id].name.some((x) => v.includes(norm(x)))
        )
          delete concepts[id];
    }
    if (
      !typed &&
      !isAdmin &&
      !comparison &&
      !includeList &&
      !/[0-9]/.test(v) &&
      !tokens.some((t) => /^[a-z]/.test(t)) &&
      !ideas.some((n) =>
        n.name.some((a) => a.length >= 2 && v.includes(norm(a))),
      )
    ) {
      const hint = bilingualHint(v);
      const covered =
        hint &&
        ideas.some(
          (n) =>
            norm(n.example).includes(hint) &&
            n.pairs?.some(
              ([en, zh]) =>
                en === n.example &&
                words(zh).some(
                  (w) => tokens.includes(w) && dist[w] < ideas.length * 0.08,
                ),
            ),
        );
      const sameHint =
        last &&
        prior.some((id) =>
          norm(nodes[id].example + " " + nodes[id].name[0]).includes(hint),
        );
      if (hint && !covered && !sameHint) {
        const result = run(hint, [], null, browse);
        if (result.keys.length) {
          const matches = (k) =>
            text[k].includes(hint) ||
            support[k]?.some(
              (id) =>
                norm(nodes[id].name[0]).includes(hint) ||
                norm(nodes[id].example).includes(hint),
            );
          if (hint.includes(" ")) {
            result.keys = result.keys.filter((k) => !refs[k] || matches(k));
            result.lessons = result.lessons.filter(matches);
            result.topics = result.topics.filter((id) =>
              nodes[id].refs.some((k) => result.keys.includes(k)),
            );
          }
          if (result.keys.some(matches)) return result;
        }
      }
    }
    const sorted = byScore(concepts),
      prevNames = prior.map((id) => norm(nodes[id].name[0]));
    const fresh =
      sorted[0] &&
      concepts[sorted[0]] >= 10 &&
      !prevNames.includes(norm(nodes[sorted[0]].name[0]));
    const carry = !!(
      last &&
      !typed &&
      !isAdmin &&
      !includeList &&
      ((comparison && cue) ||
        (!fresh && (cue || !sorted.length || prior.includes(sorted[0]))))
    );
    if (carry)
      for (const id of prior.slice(0, 3))
        add(concepts, id, comparison ? 12 : 20);
    const exactNodes = ideas.filter((n) =>
      n.name.some((x) => x.length >= 3 && v.includes(norm(x))),
    );
    if (
      exactNodes.length &&
      (!comparison ||
        unique(exactNodes.map((n) => norm(n.name[0]))).length >= 2) &&
      !carry &&
      !pin
    ) {
      for (const n of exactNodes) concepts[n.id] = (concepts[n.id] || 0) + 40;
    }
    const ids = byScore(concepts);
    const short = ids
      .filter(
        (k) =>
          concepts[k] >=
          Math.max(3, (concepts[ids[0]] || 0) * (comparison ? 0.23 : 0.4)),
      )
      .slice(0, 5);
    // Join independent classroom and document annotations via their normalized concept labels.
    for (const n of ideas)
      if (
        !short.includes(n.id) &&
        short.some((k) => norm(nodes[k].name[0]) === norm(n.name[0]))
      ) {
        concepts[n.id] = Math.max(concepts[n.id] || 0, concepts[ids[0]] * 0.65);
        short.push(n.id);
      }
    const phrases = [],
      salient = new Map(),
      caseWords = new Set();
    const conceptTitle = short
      .map((k) => nodes[k].name)
      .find((a) => a.some((s) => norm(s).length >= 3 && v.includes(norm(s))));
    const literalTopic = conceptTitle && norm(conceptTitle[0]);
    const useful = (w) =>
      post.has(w) && post.get(w).length < rows.length * 0.045;
    const tag = (w) => {
      if (useful(w) && w.length >= 4) salient.set(w, 1);
    };
    for (const id of short) {
      const n = nodes[id],
        factor = Math.min(1, concepts[id] / Math.max(6, concepts[ids[0]]));
      const title = norm(n.name[0]);
      if (title.length > 3)
        !phrases.some(([p]) => p === title) && phrases.push([title, factor]);
      const nameTerms = words(n.name[0]);
      for (const w of nameTerms) boost(w, 0.88 * factor);
      const rawNode = norm(n.name[0]);
      for (const w of words(n.example)) {
        if (
          w.length > 3 &&
          (post.get(w)?.length || Infinity) < rows.length * 0.02 &&
          post.get(w).some(([k]) => refs[k] && n.refs.includes(k))
        )
          caseWords.add(w);
      }
      if (v.includes(rawNode) || v.includes(norm(n.name[1])))
        for (const w of nameTerms) tag(w);
      for (const [a, z] of n.pairs || [])
        if (
          a === n.example &&
          words(z).some((w) => tokens.includes(w) && dist[w] <= 6)
        ) {
          for (const w of words(a)) tag(w);
        }
      for (const [set, translation] of pairs[id])
        if (tokens.some((w) => set.has(w) && dist[w] < ideas.length * 0.2)) {
          for (const w of translation)
            if (/^[a-z]/.test(w)) boost(w, 0.31 * factor);
        }
      for (const w of termsByConcept[id]) boost(w, 0.1 * factor);
      for (const k of n.refs) {
        if (!record(k) || record(k).local) continue;
        const origin = refs[k] ? null : docs[spans[k].doc];
        add(
          links,
          k,
          (refs[k] ? 8 : origin?.type === "reading" ? 3 : 2) * factor,
        );
      }
    }
    for (const w of tokens) if (/^[a-z]/.test(w)) tag(w);
    if (typed)
      for (const w of unique(words(typed.text))
        .sort((a, b) => idf(b) - idf(a))
        .slice(0, 8))
        boost(w, 0.34);
    if (carry)
      for (const key of last.cited || []) if (record(key)) add(links, key, 4);
    if (!short.length && Object.keys(direct).length) {
      for (const k of byScore(direct)
        .filter((k) => refs[k])
        .slice(0, 2)) {
        for (const w of unique(words(refs[k].text)))
          if (idf(w) > 3) boost(w, 0.24);
      }
    }
    const classDate = v.match(/(\d{1,2})\s*(?:月|\/)\s*(\d{1,2})/);
    const day =
      classDate &&
      classDate[1].padStart(2, "0") + "-" + classDate[2].padStart(2, "0");
    const cues = {},
      caseScores = {};
    for (const word of caseWords)
      for (const [key] of post.get(word))
        caseScores[key] = Math.max(caseScores[key] || 0, idf(word) * 2.4);
    for (const w of salient.keys())
      for (const [k] of post.get(w) || [])
        add(cues, k, Math.min(7, idf(w)) * 2);
    const expansionScore = {};
    for (const [w, n] of expansion) addWord(w, n, expansionScore);
    const extras = [
      [/期中/, "midterm"],
      [/期末/, "final"],
      [/大纲/, "syllabus"],
      [/作业/, "assignment"],
      [/办公室时间|办公时间/, "office hours"],
    ];
    for (const d of all) {
      const label = labels[d.id],
        dname = norm(d.name);
      let bonus = 0;
      if (
        (v.length >= 2 && label.includes(v)) ||
        (dname.length >= 3 && v.includes(dname))
      )
        bonus = 38;
      const authors = words(dname).filter(
        (w) =>
          w.length >= 4 &&
          ![
            "with",
            "from",
            "syllabus",
            "course",
            "proposal",
            "exercise",
          ].includes(w),
      );
      if (authors.some((w) => tokens.includes(w))) bonus += 10;
      if (d.type === "list" && d.week === weekId && weekId) bonus += 45;
      if (d.id === typed?.doc) bonus += 28;
      if (
        v.match(/(?:exercise|练习)\s*(\d+)/)?.[1] &&
        dname.endsWith(" " + v.match(/(?:exercise|练习)\s*(\d+)/)[1])
      )
        bonus += 30;
      for (const [re, phrase] of extras)
        if (re.test(v) && label.includes(phrase)) bonus += 30;
      docsScore[d.id] = bonus;
    }
    for (const r of rows) {
      const k = r.k,
        t = text[k],
        d = r.doc ? docs[r.doc] : null;
      if (r.local && !browse) continue;
      let n =
        (direct[k] || 0) +
        (links[k] || 0) +
        (cues[k] || 0) +
        Math.min(13, expansionScore[k] || 0);
      if (v.length > 1 && t.includes(v)) n += 25;
      if (groups.some((g) => t.includes(g))) n += 16;
      if (d) {
        n += docsScore[d.id];
        if (d.pdf && page && page === r.page && (docsScore[d.id] || links[k]))
          n += 28;
        for (const [re, phrase] of extras)
          if (re.test(v) && t.includes(phrase)) n += 16;
        if (d.type === "reading" && n > 0) {
          for (const [p, f] of phrases)
            if (t.includes(p))
              n += Math.min(14, 4 + (p.includes(" ") ? 7 : 0)) * f;
          if (
            /\b(?:definition of|defined as)\b/.test(t) &&
            phrases.some(([p]) => t.includes(p))
          )
            n += 12;
          if (/\bfigure[. :\d]/.test(t) && phrases.some(([p]) => t.includes(p)))
            n += 19;
          if (
            /\b(definition of|is defined as|is defined by|we define|defined here|can be viewed as|refers to|we distinguish|is characterized by)\b/.test(
              t,
            )
          )
            n *= 1.35;
          if (
            /\b(figure|phases|stages|framework|process|dimensions|cycle|steps|findings)\b/.test(
              t,
            ) &&
            /\b(figure|phase|diagram|table|findings|step|stage|process)\b/.test(
              t,
            )
          )
            n *= 1.15;
          if (
            /\b(bibliography|references)\b/.test(t) &&
            (t.match(/\b(?:19|20)\d\d\b/g) || []).length > 5
          )
            n *= 0.35;
        }
      } else {
        if (
          n &&
          links[k] &&
          /\b(?:these|those) (?:are|things)\b/.test(t) &&
          !cues[k]
        )
          n *= 0.75;
        if (links[k] && caseScores[k]) n += caseScores[k];
        if (v.includes(r.time) && (!day || r.day === day)) n += 90;
        if (day && r.day === day && n) n *= 1.5;
        if (
          (links[k] || 0) &&
          /\b(example|imagine|suppose|consider|lets say|think of|what if|for instance)\b/.test(
            t,
          )
        )
          n += 3;
      }
      if (k === pin) n += 140;
      if (n > 0) grade[k] = n;
    }
    const order = byScore(grade);
    const books = {},
      docsRanked = order.filter((k) => spans[k]);
    for (const k of docsRanked) {
      const r = spans[k],
        d = docs[r.doc];
      if (d.type !== "reading") continue;
      if (!books[d.id]) books[d.id] = [];
      books[d.id].push(k);
    }
    const bookScore = {};
    for (const [id, ks] of Object.entries(books)) {
      const top = ks[0],
        title = labels[id];
      const front = docs[id].keys
        .filter((k) => spans[k].page <= 2)
        .map((k) => text[k])
        .join(" ");
      const starts = phrases.some(([p]) => front.includes(p));
      const titleScore = phrases.some(([p]) => title.includes(p)) ? 25 : 0;

      const strongWord = ks.some((k) => (cues[k] || 0) >= 8 && direct[k] > 3);
      const caseHit = ks.some((k) => caseScores[k] >= 11);
      const phraseHit = ks.some((k) =>
        phrases.some(([p]) => p.includes(" ") && text[k].includes(p)),
      );
      const phraseInQuery = unique([
        v,
        ...(v.match(/[a-z]+ [a-z]+/g) || []),
      ]).filter((p) => p.includes(" ") && p.length > 8);
      const exact =
        groups.some((g) => ks.some((k) => text[k].includes(g))) ||
        phraseInQuery.some((p) => ks.some((k) => text[k].includes(p)));
      const evidence = ks.some((k) => (cues[k] || 0) >= 10);
      const anchored = ks.some((k) => links[k] && grade[k] >= 9);
      const hasTopic =
        literalTopic && ks.some((k) => text[k].includes(literalTopic));
      const density = !tokens.length
        ? 0
        : ks.filter((k) => direct[k] && direct[k] >= 3).length /
          Math.max(1, docs[id].keys.length);
      if (
        literalTopic &&
        !hasTopic &&
        !anchored &&
        !titleScore &&
        !exact &&
        docsScore[id] < 10
      )
        continue;
      if (
        docsScore[id] >= 10 ||
        anchored ||
        exact ||
        caseHit ||
        ((phraseHit || strongWord) && grade[top] >= 12) ||
        (titleScore && grade[top] >= 5)
      ) {
        bookScore[id] =
          grade[top] +
          titleScore +
          (caseHit ? 14 : 0) +
          (starts ? 14 : 0) +
          density * 40 +
          (anchored ? 16 : 0) +
          (exact ? 22 : 0) +
          (evidence ? 14 : 0) +
          Math.min(
            14,
            ks.slice(1, 5).reduce((s, k) => s + grade[k] * 0.14, 0),
          );
      }
    }
    const linkedBooks = new Set(
      short
        .flatMap((id) =>
          nodes[id].refs
            .map((k) => spans[k]?.doc)
            .filter((doc) => docs[doc]?.type === "reading"),
        )
        .map(String),
    );
    if (literalTopic && linkedBooks.size && !comparison && !typed) {
      for (const id of Object.keys(bookScore)) {
        if (linkedBooks.has(id)) bookScore[id] += 42;
        else if (docsScore[id] < 10) delete bookScore[id];
      }
    }
    const candidates = byScore(bookScore),
      best = candidates[0];
    const topBooks = candidates
      .filter(
        (id) => bookScore[id] >= bookScore[best] * (comparison ? 0.45 : 0.84),
      )
      .slice(0, comparison ? 2 : 1);
    const classRank = order.filter(
      (k) =>
        refs[k] &&
        (links[k] ||
          groups.some((g) => text[k].includes(g)) ||
          v.includes(refs[k].time) ||
          (!literalTopic && (direct[k] >= 3.6 || grade[k] > 18)) ||
          text[k].includes(literalTopic || v)),
    );
    const picks = [],
      seen = new Set();
    const take = (k) => {
      if (
        !k ||
        !record(k) ||
        record(k).local ||
        picks.length >= 10 ||
        seen.has(text[k])
      )
        return;
      if (
        refs[k] &&
        picks.some(
          (t) =>
            refs[t]?.day === refs[k].day &&
            text[t].length >= text[k].length &&
            text[t].startsWith(text[k]),
        )
      )
        return;
      seen.add(text[k]);
      picks.push(k);
    };
    take(pin);
    if (
      includeList ||
      isAdmin ||
      (typed?.doc && docs[typed.doc].type !== "reading")
    ) {
      for (const k of docsRanked)
        if (
          grade[k] >= Math.max(6, (grade[docsRanked[0]] || 0) * 0.5) &&
          docs[spans[k].doc].type !== "reading"
        )
          take(k);
    } else {
      const classLimit = topBooks.length > 1 ? 4 : topBooks.length ? 6 : 7;
      const lead = classRank[0];
      // A comparison often has one sentence naming both ideas followed by examples naming neither.
      const focusIds = comparison ? exactNodes.map((n) => n.id) : [];
      const includeSides =
        unique(
          focusIds
            .filter((id) => nodes[id].refs.some((k) => refs[k]))
            .map((id) => norm(nodes[id].name[0])),
        ).length >= 2;
      const focused = (k) => focusIds.some((id) => nodes[id].refs.includes(k));
      const individual = new Set();
      if (includeSides)
        for (const id of focusIds) {
          const uniqueExample = classRank.find(
            (k) =>
              nodes[id].refs.includes(k) &&
              focusIds.every(
                (b) =>
                  norm(nodes[b].name[0]) === norm(nodes[id].name[0]) ||
                  !nodes[b].refs.includes(k),
              ),
          );
          if (uniqueExample) individual.add(uniqueExample);
        }
      const selected = classRank.filter((k) =>
        includeSides
          ? individual.has(k) ||
            (focused(k) && grade[k] >= Math.max(3, grade[lead] * 0.14))
          : grade[k] >= Math.max(3, grade[lead] * 0.21),
      );
      const pivot = selected.find((k) => caseScores[k] && links[k]) || lead;
      const proximity = (k) =>
        pivot &&
        refs[k].file === refs[pivot].file &&
        refs[k].part === refs[pivot].part
          ? Math.abs(refs[k].sort - refs[pivot].sort)
          : Infinity;
      if (pivot && !comparison) {
        const local = (k) =>
          grade[k] + (proximity(k) <= 2 ? 16 : proximity(k) <= 5 ? 5 : 0);
        selected.sort((a, b) => local(b) - local(a));
      }
      const cluster = selected
        .filter(
          (k) =>
            comparison ||
            selected.length < 3 ||
            proximity(k) <= 8 ||
            grade[k] >= grade[lead] * 0.84,
        )
        .slice(0, classLimit);
      if (pivot && cluster.length > 3 && topBooks.length) {
        const stamp = (k) =>
          refs[k].time.split(":").reduce((s, x) => 60 * s + Number(x), 0);
        const near = cluster.filter(
          (k) => proximity(k) < 9 && Math.abs(stamp(k) - stamp(pivot)) <= 110,
        );
        if (near.length >= 3 && !comparison)
          cluster.splice(0, cluster.length, ...near);
      }
      for (const key of cluster) take(key);
      for (const id of topBooks) {
        const pool = books[id];
        const max = Math.min(
          6,
          Math.floor(
            (10 - picks.length) / (topBooks.length - topBooks.indexOf(id)),
          ) - (docs[id].lists?.length ? 1 : 0),
        );
        const queue = pool.filter(
          (k) => k !== pin && grade[k] >= grade[pool[0]] * 0.3,
        );
        const used = new Map();
        for (let i = 0; i < max && queue.length; i++) {
          const value = (k) => {
            const follows =
              literalTopic &&
              text[k].includes(literalTopic) &&
              picks.some(
                (a) =>
                  spans[a]?.doc === spans[k].doc &&
                  spans[a].page === spans[k].page &&
                  spans[a].slot + 1 === spans[k].slot &&
                  text[a].includes(literalTopic),
              );
            return (
              (grade[k] + (caseScores[k] || 0) * 0.75) *
              (follows ? 1.24 : used.has(spans[k].page) ? 0.94 : 1)
            );
          };
          queue.sort((a, b) => value(b) - value(a));
          const k = queue.shift();
          take(k);
          used.set(spans[k].page, true);
        }
        if (docs[id].lists?.length) take(docs[id].lists[0]);
      }
      if (!picks.length)
        for (const k of docsRanked.filter(
          (k) =>
            !docs[spans[k].doc].pdf || docs[spans[k].doc].type === "course",
        )) {
          if (
            grade[k] >= Math.max(5, grade[docsRanked[0]] * 0.64) &&
            picks.length < 6
          )
            take(k);
        }
    }
    const topicNames = new Set();
    const topics = unique([...short, ...picks.flatMap((k) => support[k] || [])])
      .filter((id) => {
        const title = norm(nodes[id].name[0]);
        if (
          topicNames.has(title) ||
          !nodes[id].refs.some((k) => picks.includes(k))
        )
          return false;
        if (!short.includes(id) && !picks.some((k) => text[k].includes(title)))
          return false;
        topicNames.add(title);
        return true;
      })
      .slice(0, 4);
    return {
      keys: picks,
      topics,
      relatedChat: carry,
      comparing: comparison,
      ranking: docsRanked.map((k) => [k, grade[k]]),
      books: topBooks,
      lessons: classRank,
      grade,
    };
  }
  return { run, record, text };
}

module.exports = makeRetriever;
