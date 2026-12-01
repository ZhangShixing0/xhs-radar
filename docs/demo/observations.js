const headers = {
  query_text: ["query_text", "keyword", "query", "关键词", "查询词", "搜索词"],
  result_rank: ["result_rank", "rank", "排名", "名次", "模拟排序"],
  feed_id: ["feed_id", "note_id", "笔记id", "唯一笔记id"],
  title: ["title", "note_title", "标题", "笔记标题"],
};

// Quoted cells can contain commas, escaped quotes and physical line breaks.
function* csvRows(text) {
  let cells = [], cell = "", quoted = false, afterQuote = false, start = 1, line = 1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; afterQuote = true; }
      } else {
        cell += ch;
        if (ch === "\n" || (ch === "\r" && text[i + 1] !== "\n")) line++;
      }
    } else if (ch === ",") {
      cells.push(cell);
      cell = "";
      afterQuote = false;
    } else if (ch === "\r" || ch === "\n") {
      if (cells.length || cell.length || afterQuote) yield {cells: [...cells, cell], start};
      if (ch === "\r" && text[i + 1] === "\n") i++;
      cells = []; cell = ""; afterQuote = false; start = ++line;
    } else if (ch === '"' && !cell.length && !afterQuote) {
      quoted = true;
    } else if (ch === '"' || afterQuote) {
      throw new Error("Line " + line + " contains an unexpected character next to a quote.");
    } else {
      cell += ch;
    }
  }
  if (quoted) throw new Error("The quoted field starting on line " + start + " is incomplete.");
  if (cells.length || cell.length || afterQuote) yield {cells: [...cells, cell], start};
}

export function parseObservations(text) {
  const rows = csvRows(text.replace(/^\uFEFF/, ""));
  const headerRow = rows.next().value;
  if (!headerRow) throw new Error("The CSV is empty.");
  const header = headerRow.cells.map((name) => name.trim().toLowerCase());
  const indexes = {};
  for (const [field, aliases] of Object.entries(headers)) {
    const matches = header.flatMap((name, index) => aliases.includes(name) ? [index] : []);
    if (matches.length > 1) throw new Error("Several columns match " + field + ". Keep one.");
    if (!matches.length && field !== "title") throw new Error("Missing " + field + ". Use a CSV with one row per search hit. See the column names below.");
    indexes[field] = matches[0];
  }
  const observations = [];
  for (const {cells, start} of rows) {
    if (cells.length !== header.length) throw new Error("Line " + start + " has " + cells.length + " cells. The header has " + header.length + ".");
    const query = cells[indexes.query_text].trim();
    const id = cells[indexes.feed_id].trim();
    const rank = cells[indexes.result_rank].trim();
    if (!query || !id || !/^\d+$/.test(rank) || !/[1-9]/.test(rank)) {
      throw new Error("Line " + start + " needs a keyword, a note ID and a positive whole-number rank.");
    }
    if (observations.length === 20000) throw new Error("Split the CSV into files of at most 20,000 hits.");
    observations.push({query_text: query, feed_id: id, result_rank: rank, title: cells[indexes.title] || ""});
  }
  if (!observations.length) throw new Error("The CSV has column names but no search hits.");
  return observations;
}

export function groupPosts(hits) {
  const posts = new Map();
  for (const hit of hits) {
    if (!posts.has(hit.feed_id)) posts.set(hit.feed_id, {id: hit.feed_id, title: hit.title, queries: new Map()});
    const post = posts.get(hit.feed_id);
    if (!post.title) post.title = hit.title;
    if (!post.queries.has(hit.query_text)) post.queries.set(hit.query_text, []);
    post.queries.get(hit.query_text).push(hit.result_rank);
  }
  return [...posts.values()];
}
