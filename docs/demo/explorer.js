import {groupPosts, parseObservations} from "./observations.js";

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
const viewIds = ["distinct", "overlap", "raw"];
const selectedQueries = new Set();
const expanded = new Set();
const pageSize = 50;
const sampleSource = new URLSearchParams(location.search).get("sample") === "five-keywords" ? "study" : "synthetic";
const sampleLabel = sampleSource === "study"
  ? "Five-keyword field test · November 10, 2026 · anonymized posts"
  : "Synthetic sample · three searches";
let observations = [];
let sample;
let source = "file";
let view = "distinct";
let visibleRows = pageSize;
let fileRequest = 0;

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function resultWords(n, singular, plural) {
  return n + " " + (n === 1 ? singular : plural);
}

function postTitle(id, text) {
  const title = node("span", undefined, "row-heading");
  if (source === "synthetic" && Object.hasOwn(postNames, id)) {
    title.append(node("span", postNames[id]));
    const original = node("span", text, "original");
    original.lang = "zh-CN";
    title.append(original);
  } else {
    title.textContent = text || (source === "study" ? "Anonymized post" : "Untitled post");
  }
  return title;
}

function queryName(text) {
  return source === "synthetic" && Object.hasOwn(queryNames, text) ? queryNames[text] : text;
}

function distinctRow(post) {
  const details = node("details");
  details.dataset.post = post.id;
  details.open = expanded.has(post.id);
  const summary = node("summary");
  summary.append(node("span", post.id, "ref"), postTitle(post.id, post.title),
    node("span", resultWords(post.queries.size, "keyword", "keywords"), "count"));
  const trail = node("ul", undefined, "trail");
  trail.setAttribute("aria-label", "Keywords and ranks for " + post.id);
  for (const [query, ranks] of post.queries) {
    for (const rank of ranks) {
      const item = node("li");
      item.append(node("span", queryName(query)), node("span", "Rank #" + rank, "rank"));
      trail.append(item);
    }
  }
  details.append(summary, trail);
  details.addEventListener("toggle", () => {
    if (!details.isConnected) return;
    if (details.open) expanded.add(post.id);
    else expanded.delete(post.id);
  });
  return details;
}

function rawRow(row) {
  const el = node("div", undefined, "raw-entry");
  el.dataset.post = row.feed_id;
  const content = node("div");
  content.append(postTitle(row.feed_id, row.title), node("p", queryName(row.query_text), "raw-query"));
  el.append(node("span", row.feed_id, "ref"), content, node("span", "Rank #" + row.result_rank, "rank"));
  return el;
}

function render() {
  const hits = observations.filter((item) => selectedQueries.has(item.query_text));
  const posts = groupPosts(hits);
  const overlapping = posts.filter((post) => post.queries.size > 1);
  byId("hits-total").textContent = hits.length;
  byId("posts-total").textContent = posts.length;
  byId("status").textContent = resultWords(posts.length, "distinct post", "distinct posts") + " · " +
    resultWords(hits.length, "search hit", "search hits") + " · " + overlapping.length + " multi-keyword";
  let items = hits;
  if (view !== "raw") {
    items = view === "overlap" ? overlapping : posts;
    items.sort((a, b) => b.queries.size - a.queries.size || a.id.localeCompare(b.id));
  }
  const rows = items.slice(0, visibleRows).map(view === "raw" ? rawRow : distinctRow);
  if (!rows.length) {
    const message = selectedQueries.size ? "No post appears under two of the selected keywords." : "Select a search to see its results.";
    rows.push(node("p", message, "empty"));
  }
  byId("results").replaceChildren(...rows);
  byId("more").hidden = visibleRows >= items.length;
  if (!byId("more").hidden) byId("more").textContent = "Show " + Math.min(pageSize, items.length - visibleRows) + " more";
  for (const id of viewIds) byId(id).setAttribute("aria-pressed", String(view === id));
}

function addFilter(query) {
  const label = node("label", undefined, "filter");
  const checkbox = node("input");
  checkbox.type = "checkbox";
  checkbox.value = query;
  checkbox.checked = true;
  const names = node("span");
  names.append(node("strong", queryName(query)));
  if (source === "synthetic" && Object.hasOwn(queryNames, query)) {
    const original = node("small", query);
    original.lang = "zh-CN";
    names.append(original);
  }
  label.append(checkbox, names);
  selectedQueries.add(query);
  checkbox.addEventListener("change", () => {
    if (checkbox.checked) selectedQueries.add(query);
    else selectedQueries.delete(query);
    visibleRows = pageSize;
    render();
  });
  return label;
}

function useData(data, filename) {
  const isSample = filename === undefined;
  source = isSample ? sampleSource : "file";
  observations = data;
  view = source === "synthetic" ? "distinct" : "overlap";
  expanded.clear();
  if (source === "synthetic") expanded.add("N01");
  else {
    const firstMatch = groupPosts(data).filter((post) => post.queries.size > 1)
      .sort((a, b) => b.queries.size - a.queries.size || a.id.localeCompare(b.id))[0];
    if (firstMatch) expanded.add(firstMatch.id);
  }
  visibleRows = pageSize;
  selectedQueries.clear();
  const filters = document.createDocumentFragment();
  for (const query of new Set(data.map((row) => row.query_text))) filters.append(addFilter(query));
  byId("query-list").replaceChildren(filters);
  byId("dataset").textContent = isSample ? sampleLabel : filename;
  byId("file-error").textContent = "";
  byId("restore-sample").hidden = isSample || !sample;
  byId("filters").disabled = false;
  for (const id of viewIds) byId(id).disabled = false;
  render();
}

byId("csv-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = "";
  const request = ++fileRequest;
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error("Choose a CSV no larger than 5 MiB.");
    const bytes = await file.arrayBuffer();
    if (request !== fileRequest) return;
    let text;
    try { text = new TextDecoder("utf-8", {fatal: true}).decode(bytes); }
    catch { throw new Error("Save the file as a UTF-8 CSV and try again."); }
    useData(parseObservations(text), file.name);
  } catch (error) {
    if (request === fileRequest) byId("file-error").textContent = "Could not open CSV. " + error.message;
  }
});
byId("restore-sample").addEventListener("click", () => {
  fileRequest++;
  useData(sample);
});
for (const id of viewIds) {
  byId(id).addEventListener("click", () => {
    view = id;
    visibleRows = pageSize;
    render();
  });
}
byId("more").addEventListener("click", () => { visibleRows += pageSize; render(); });

async function loadSample() {
  const path = sampleSource === "study" ? "examples/benchmark-five-keywords/ranks.csv" : "examples/sample-output/observations.jsonl";
  const response = await fetch(path);
  if (!response.ok) throw new Error("Sample unavailable");
  const text = await response.text();
  if (sampleSource === "study") {
    sample = parseObservations(text);
  } else {
    sample = text.trim().split(/\r?\n/).map((line) => JSON.parse(line));
    if (!sample.length || sample.some((row) => row.data_kind !== "synthetic")) throw new Error("Expected a synthetic sample");
  }
  if (!observations.length) {
    const error = byId("file-error").textContent;
    useData(sample);
    byId("file-error").textContent = error;
  } else {
    byId("restore-sample").hidden = false;
  }
}

loadSample().catch(() => {
  sample = undefined;
  if (!observations.length) {
    byId("dataset").textContent = "No file selected";
    byId("status").textContent = "Sample unavailable. Open a CSV to explore your own search hits.";
  }
});
