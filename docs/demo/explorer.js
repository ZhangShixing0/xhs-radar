const postNames = {
  N01: "Three pages of past-paper mistakes for the final sprint",
  N02: "The two lines I keep on my second pass through past papers",
  N03: "Splitting four weeks between calculus and linear algebra",
  N04: "A comparison chart for recurring integration mistakes",
  N05: "Practising what to skip with two timed papers",
  N06: "Sorting a mistake notebook into two groups",
};
const queryNames = {
  "考研数学真题": "Past exam papers",
  "考研数学错题本": "Mistake notebooks",
  "考研数学冲刺": "Final exam prep",
};

const byId = (id) => document.getElementById(id);
const selectedQueries = new Set();
const expanded = new Set(["N01"]);
let observations = [];
let view = "distinct";

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function resultWords(n, singular, plural) {
  return n + " " + (n === 1 ? singular : plural);
}

function postTitle(row) {
  const title = node("span", undefined, "row-heading");
  title.append(node("span", postNames[row.feed_id] || row.title));
  if (postNames[row.feed_id]) {
    const original = node("span", row.title, "original");
    original.lang = "zh-CN";
    title.append(original);
  }
  return title;
}

function queryName(text) {
  return queryNames[text] || text;
}

function distinctRow(hits) {
  const row = hits[0];
  const details = node("details");
  details.dataset.post = row.feed_id;
  details.open = expanded.has(row.feed_id);
  const summary = node("summary");
  summary.append(node("span", row.feed_id, "ref"), postTitle(row),
    node("span", resultWords(hits.length, "hit", "hits"), "count"));
  const trail = node("ul", undefined, "trail");
  trail.setAttribute("aria-label", "Keywords and ranks for " + row.feed_id);
  for (const hit of hits) {
    const item = node("li");
    item.append(node("span", queryName(hit.query_text)), node("span", "Rank #" + hit.result_rank, "rank"));
    trail.append(item);
  }
  details.append(summary, trail);
  details.addEventListener("toggle", () => {
    if (!details.isConnected) return;
    if (details.open) expanded.add(row.feed_id);
    else expanded.delete(row.feed_id);
  });
  return details;
}

function rawRow(row) {
  const el = node("div", undefined, "raw-entry");
  el.dataset.post = row.feed_id;
  const content = node("div");
  content.append(postTitle(row), node("p", queryName(row.query_text), "raw-query"));
  el.append(node("span", row.feed_id, "ref"), content, node("span", "Rank #" + row.result_rank, "rank"));
  return el;
}

function render() {
  const hits = observations.filter((item) => selectedQueries.has(item.query_text));
  const posts = new Map();
  for (const hit of hits) {
    if (!posts.has(hit.feed_id)) posts.set(hit.feed_id, []);
    posts.get(hit.feed_id).push(hit);
  }
  byId("hits-total").textContent = hits.length;
  byId("posts-total").textContent = posts.size;
  byId("status").textContent = resultWords(posts.size, "distinct post", "distinct posts") + " · " +
    resultWords(hits.length, "search hit", "search hits");
  const results = byId("results");
  const rows = view === "raw" ? hits.map(rawRow) :
    Array.from(posts.values()).sort((a, b) => a[0].feed_id.localeCompare(b[0].feed_id)).map(distinctRow);
  if (!rows.length) rows.push(node("p", "Select a search to see its results.", "empty"));
  results.replaceChildren(...rows);
  for (const id of ["distinct", "raw"]) byId(id).setAttribute("aria-pressed", String(view === id));
}

function addFilter(query) {
  const label = node("label", undefined, "filter");
  const checkbox = node("input");
  checkbox.type = "checkbox";
  checkbox.value = query;
  checkbox.checked = true;
  const names = node("span");
  const original = node("small", query);
  original.lang = "zh-CN";
  names.append(node("strong", queryName(query)), original);
  label.append(checkbox, names);
  byId("query-list").append(label);
  selectedQueries.add(query);
  checkbox.addEventListener("change", () => {
    if (checkbox.checked) selectedQueries.add(query);
    else selectedQueries.delete(query);
    render();
  });
}

async function load() {
  const response = await fetch("examples/sample-output/observations.jsonl");
  if (!response.ok) throw new Error("Sample unavailable");
  observations = (await response.text()).trim().split(/\r?\n/).map((line) => JSON.parse(line));
  if (!observations.length || observations.some((row) => row.data_kind !== "synthetic"))
    throw new Error("Expected a synthetic sample");
  for (const query of new Set(observations.map((row) => row.query_text))) addFilter(query);
  for (const id of ["distinct", "raw"]) {
    byId(id).disabled = false;
    byId(id).addEventListener("click", () => { view = id; render(); });
  }
  byId("filters").disabled = false;
  render();
}

load().catch(() => {
  byId("status").textContent = "Sample could not be loaded. Reload the page or open the source files below.";
});
