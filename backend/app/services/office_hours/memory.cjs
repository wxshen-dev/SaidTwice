// Conversation-local retrieval. Prior text, user hypotheses and route labels never become evidence.
function makeRecall(lib, search) {
  const { nodes, refs, spans } = lib;
  const record = (k) => refs[k] || spans[k];
  const ok = (k) => record(k) && !record(k).local;
  const unique = (a) => Array.from(new Set(a));
  const normalize = (s) =>
    String(s || "")
      .toLowerCase()
      .normalize("NFKC")
      .replace(/\s+/g, " ")
      .trim();
  const words = (s) =>
    unique(
      (normalize(s).match(/[a-z]{4,}/g) || []).filter(
        (w) =>
          ![
            "with",
            "this",
            "from",
            "that",
            "which",
            "have",
            "knowledgeable",
            "other",
            "does",
            "when",
            "what",
          ].includes(w),
      ),
    );
  function named(ids, question) {
    const q = normalize(question);
    return ids.some((id) =>
      nodes[id]?.name.some((t) => {
        const s = normalize(t);
        if (s.length >= 2 && q.includes(s)) return true;
        // Shared stems across several course labels can identify a broader concept the student named.
        return (s.match(/[a-z]{5,}|[\u3400-\u9fff]{2,}/g) || []).some(
          (token) => {
            if (/^[a-z]/.test(token)) return words(q).includes(token);
            for (let i = 0; i < token.length - 1; i++) {
              const pair = token.slice(i, i + 2);
              if (
                ![
                  "研究",
                  "理论",
                  "分析",
                  "过程",
                  "结果",
                  "方法",
                  "资料",
                  "案例",
                  "经验",
                  "解释",
                  "问题",
                  "知识",
                  "数据",
                  "理解",
                ].includes(pair) &&
                q.includes(pair)
              )
                return true;
            }
            return false;
          },
        );
      }),
    );
  }
  function frame(row) {
    if (!row?.answer || (row.course != null && row.course !== lib.course))
      return null;
    const cited = unique(
      row.answer.paragraphs.flatMap((p) => p.sources),
    ).filter((k) => row.sent.excerpts.includes(k) && ok(k));
    const excerpts = row.sent.excerpts.filter(ok);
    const topics = row.sent.topics.filter((id) =>
      nodes[id]?.refs.some((k) => excerpts.includes(k)),
    );
    // Only course-checked IDs can be carried. No answer text is indexed.
    if (!excerpts.length) return null;
    return { topics, excerpts, cited, question: row.user };
  }
  function resolve(q, rows, pin = null) {
    const completed = rows.filter((r) => r.answer);
    const latest = completed.at(-1),
      last = frame(latest);
    const fresh = search(q, [], pin);
    const annotated = (r, mode) => ({
      ...r,
      mode,
      relatedChat: mode === "same",
    });
    if (!last) return annotated(fresh, pin ? "pinned" : "standalone");
    if (pin) {
      const related =
        last.excerpts.includes(pin) ||
        last.topics.some((n) => nodes[n].refs.includes(pin)) ||
        (!!spans[pin] &&
          last.excerpts.some((k) => spans[k]?.doc === spans[pin].doc));
      return annotated(fresh, related ? "pinned" : "switch");
    }
    const sameIDs = fresh.topics.some((id) => last.topics.includes(id));
    // A short overlap with a different course label is weak evidence during a follow-up.
    const refer =
      /这[个些种次样里两一]|那[个些种么里两一]|刚才|上[一轮面次文]|前面|最初|最开始|起初|原来|你说|刚说|刚讲|提到|举的|先前|之前|复述|回到|接着|继续|还是不|没[听看]?懂|跟丢|说得|讲得|重讲|再讲|再说|换个例子|^.{0,4}用.{0,3}(句|话)|\b(this|that|these|those|earlier|previous|before|back to|your example|you said|rephrase|still confused|in \w+ sentences?)\b/i.test(
        q,
      );
    const direct = (ids) =>
      ids.some((id) =>
        nodes[id]?.name.some(
          (t) =>
            normalize(t).length >= 2 && normalize(q).includes(normalize(t)),
        ),
      );
    const strongNew = direct(fresh.topics) && !direct(last.topics);
    const explicitNew =
      !sameIDs &&
      !named(last.topics, q) &&
      (strongNew || (!refer && named(fresh.topics, q)));
    const genericSwitch =
      /\b(change (topics?|subject)|new (topic|question)|moving on|instead tell me about)\b|换个话题|换一个话题|另一个问题|另外我想问|先不说|先不谈|课程大纲|作业要求|教学大纲|第.{1,3}周(?:要|读|看)|\b(syllabus|assignment due|exam dates)\b/i.test(
        q,
      );
    if (explicitNew || genericSwitch) return annotated(fresh, "switch");
    // A full new question without anaphora should not silently inherit a previous unit.
    const cue =
      /^(那|这|它|他|她|所以|可是|再|为什么|如果|可|换|怎么|假如|前|我|你|刚才|别|但|就|第[一二三四五六七八九十0-9]|最后|what if|but|so|then|why|how|could|can|does)|上面|刚才|前面|刚刚|还是|刚说的|这一步|没懂|刚提|前一个|\b(that|it|this|those|previous|again)\b/i.test(
        q,
      );
    if (
      !refer &&
      !cue &&
      !sameIDs &&
      !named(last.topics, q) &&
      fresh.topics.length
    )
      return annotated(fresh, "switch");
    const prior = last.cited.length ? last.cited : last.excerpts;
    const docs = new Set(
      prior.flatMap((k) => (spans[k] ? [spans[k].doc] : [])),
    );
    const linked = new Set(last.topics.flatMap((id) => nodes[id].refs));
    const connected = (k) =>
      ok(k) &&
      (linked.has(k) ||
        last.excerpts.includes(k) ||
        (spans[k] && docs.has(spans[k].doc)));
    const sought = fresh;
    const tokens = words(q);
    const names = last.topics.flatMap((k) => words(nodes[k].name[0]));
    const candidates = unique([
      ...prior,
      ...sought.keys.filter(connected),
      ...last.excerpts,
      ...fresh.keys.filter(connected),
    ]).filter(ok);
    const score = (k) => {
      const body = normalize(record(k).text);
      const rank = prior.indexOf(k);
      const termScore = tokens.reduce(
        (a, w) => a + (body.includes(w) ? (names.includes(w) ? 0.35 : 2) : 0),
        0,
      );
      return (
        (rank < 0 ? 0 : 3 - rank * 0.12) +
        termScore +
        (sought.keys.includes(k) ? 1 : 0)
      );
    };
    const keys = candidates.sort((a, b) => score(b) - score(a)).slice(0, 10);
    const topics = unique([
      ...last.topics,
      ...sought.topics.filter(
        (k) =>
          last.topics.includes(k) || direct([k]) || (!refer && named([k], q)),
      ),
    ])
      .filter((id) => nodes[id].refs.some((k) => keys.includes(k)))
      .slice(0, 4);
    return { keys, topics, relatedChat: true, mode: "same" };
  }
  return { frame, resolve };
}

module.exports = makeRecall;
