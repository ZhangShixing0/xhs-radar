const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const vm = require("node:vm");
const {exportCSVs} = require("../browser-capture/csv.js");

const stamp = "2026-12-07T09:00:00Z";
const id = "000123456789123456789123";
const hit = (id, title, rank) => ({id, title, rank});
const capture = (keyword, items) => ({keyword, observedAt: stamp, items});

test("the hits file round-trips through the existing browser and preserves every displayed rank", async () => {
  const {parseObservations, groupPosts} = await import("../docs/demo/observations.js");
  const title = 'Coffee, "pour-over"\r\n手冲';
  const data = exportCSVs([
    capture("手冲咖啡", [hit(id, title, 2), hit("a", "", 5), hit(id, title, 8)]),
    capture("咖啡器具", [hit(id, title, 4), hit("a", "滤杯", 9)])
  ]);
  assert.equal(data.uniqueCount, 2);
  assert.equal(data.hitCount, 5);
  assert.ok(data.hits.startsWith("\uFEFFkeyword,rank,note_id,title,observed_at,source_origin,rank_scope\r\n"));
  assert.ok(data.notes.startsWith("\uFEFFnote_id,title,ranks_by_keyword,source_origin,rank_scope\r\n"));
  const observations = parseObservations(data.hits);
  assert.equal(observations[0].feed_id, id);
  assert.equal(observations[0].title, title);
  assert.deepEqual(observations.map(row => row.result_rank), ["2", "5", "8", "4", "9"]);
  assert.deepEqual([...groupPosts(observations)[0].queries], [["手冲咖啡", ["2", "8"]], ["咖啡器具", ["4"]]]);
  assert.ok(data.notes.includes("'" + id + ',"Coffee, ""pour-over""\r\n手冲","{""手冲咖啡"":[2,8],""咖啡器具"":[4]}"'));
  assert.ok(data.notes.includes('a,滤杯,"{""手冲咖啡"":[5],""咖啡器具"":[9]}"'));
});

test("protects spreadsheet formula cells and exports no incidental URL or session fields", async () => {
  const {parseObservations} = await import("../docs/demo/observations.js");
  const keyword = "＠筛选";
  const title = " \u200b=1+1 https://reader:mock@example.org/note?k=private#fragment";
  const data = exportCSVs([{
    ...capture(keyword, [{...hit(id, title, 1), url: "https://example.org/note?tracking=private", author: "private"}]),
    pageUrl: "https://example.org/search?session=private"
  }]);
  const [row] = parseObservations(data.hits);
  assert.equal(row.query_text, "'" + keyword);
  assert.equal(row.title, "' \u200b=1+1 https://example.org/note");
  assert.doesNotMatch(data.hits + data.notes, /private|fragment|reader:mock/);
});

test("groups real hexadecimal note IDs case-insensitively; accepts keyword names used by Object", () => {
  const upper = "ABCDEF123456ABCDEF123456";
  const result = exportCSVs([capture("__proto__", [hit(upper, "", 1)]), capture("constructor", [hit(upper.toLowerCase(), "", 2)])]);
  assert.equal(result.uniqueCount, 1);
  assert.ok(result.notes.includes('"{""__proto__"":[1],""constructor"":[2]}"'));
});

test("rejects invalid inputs without outputting invented observations", () => {
  for (const items of [[hit("a", "x", 0)], [hit(id, "x", 1.2)], [hit(Number(id), "x", 2)], [hit("a?secret", "x", 1)]]) {
    assert.throws(() => exportCSVs([capture("v", items)]));
  }
  assert.throws(() => exportCSVs([capture("v", []), capture("v", [])]), /keyword/);
  assert.throws(() => exportCSVs([{keyword: "v", observedAt: "", items: []}]), /observation time/);
  const empty = exportCSVs([]);
  assert.equal(empty.hitCount, 0);
  assert.equal(empty.uniqueCount, 0);
});

test("classic browser scripts expose the same API without a module loader", () => {
  const window = {};
  vm.runInNewContext(readFileSync(require.resolve("../browser-capture/csv.js"), "utf8"), {window, URL});
  assert.equal(window.RadarCSV.exportCSVs([]).hits, exportCSVs([]).hits);
});

test("preserves the assigned site, defaults legacy captures to their only site, and rejects mixed batches", () => {
  const legacy = capture("A", [hit(id, "one", 1)]);
  const international = {...capture("B", [hit(id, "one", 2)]), sourceOrigin: "https://www.rednote.com"};
  for (const output of ["hits", "notes"]) {
    assert.match(exportCSVs([legacy])[output], /https:\/\/www\.xiaohongshu\.com,first_visible_screen/);
    assert.match(exportCSVs([international])[output], /https:\/\/www\.rednote\.com,first_visible_screen/);
  }
  assert.throws(() => exportCSVs([legacy, international]), /one official/);
  assert.throws(() => exportCSVs([{...international, sourceOrigin: "https://www.rednote.com.example.org"}]), /one official/);
});
