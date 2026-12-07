(function () {
  "use strict";

  function cell(value) {
    let text = String(value);
    const probe = text.normalize("NFKC").replace(/^[\s\p{Cc}\p{Cf}]+/u, "");
    if (/^[=+@-]/u.test(probe) || /^[\t\r\n]/u.test(text)) text = "'" + text;
    return /[",\r\n]/u.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  }

  function csv(rows) {
    return "\uFEFF" + rows.map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
  }

  function titleText(title) {
    if (title == null) return "";
    if (typeof title !== "string") throw new TypeError("Expected a note title as text.");
    // Visible titles can themselves contain links. Omit URL parameters and credentials.
    return title.replace(/https?:\/\/[^\s<>"，。；]+/giu, raw => {
      try {
        const url = new URL(raw);
        return url.search || url.hash || url.username || url.password ? url.origin + url.pathname : raw;
      } catch {
        return "[link]";
      }
    });
  }

  function exportCSVs(captures) {
    if (!Array.isArray(captures)) throw new TypeError("Expected an array of captures.");
    const hits = [["keyword", "rank", "note_id", "title", "observed_at", "source_origin", "rank_scope"]];
    const notes = [["note_id", "title", "ranks_by_keyword", "source_origin", "rank_scope"]];
    const posts = new Map();
    const keywords = new Set();

    let batchOrigin;
    for (const capture of captures) {
      const {keyword, observedAt, items} = capture;
      // All 1.0.0 captures were restricted to the mainland site.
      const origin = capture.sourceOrigin === undefined ? "https://www.xiaohongshu.com" : capture.sourceOrigin;
      if (!["https://www.xiaohongshu.com", "https://www.rednote.com"].includes(origin) ||
          (batchOrigin && origin !== batchOrigin)) throw new Error("Expected one official search site per batch.");
      batchOrigin = origin;
      if (typeof keyword !== "string" || !keyword.trim() || keywords.has(keyword)) {
        throw new Error("Each capture needs a different, nonempty keyword.");
      }
      if (typeof observedAt !== "string" ||
          !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/u.test(observedAt) ||
          !Number.isFinite(Date.parse(observedAt))) throw new Error("Invalid observation time.");
      if (!Array.isArray(items)) throw new TypeError("Expected a list of note cards.");
      keywords.add(keyword);

      for (const {id, title, rank} of items) {
        if (typeof id !== "string" || !/^[A-Za-z0-9_-]+$/u.test(id)) {
          throw new Error("A note ID must be a text identifier.");
        }
        if (!Number.isSafeInteger(rank) || rank < 1) throw new Error("Invalid observed rank.");
        const noteId = /^[a-f0-9]{24}$/iu.test(id) ? id.toLowerCase() : id;
        const visibleTitle = titleText(title);
        hits.push([keyword, rank, noteId, visibleTitle, observedAt, origin, "first_visible_screen"]);
        if (!posts.has(noteId)) posts.set(noteId, {title: visibleTitle, ranks: new Map()});
        const post = posts.get(noteId);
        if (!post.title) post.title = visibleTitle;
        if (!post.ranks.has(keyword)) post.ranks.set(keyword, []);
        post.ranks.get(keyword).push(rank);
      }
    }

    for (const [id, post] of posts) {
      // Keep the hits file's raw ID for direct import. Protect decimal IDs in the spreadsheet summary.
      const displayId = /^\d+$/u.test(id) && (id.length > 15 || id.startsWith("0")) ? "'" + id : id;
      notes.push([displayId, post.title, JSON.stringify(Object.fromEntries(post.ranks)), batchOrigin, "first_visible_screen"]);
    }
    return {hits: csv(hits), notes: csv(notes), uniqueCount: posts.size, hitCount: hits.length - 1};
  }

  const api = {exportCSVs};
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.RadarCSV = api;
})();
