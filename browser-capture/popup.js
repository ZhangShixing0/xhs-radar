"use strict";

const STATE_KEY = "xhsRadar.browserCapture.v1";
const CN = "https://www.xiaohongshu.com";
const OFFICIAL = new Set([CN, "https://www.rednote.com"]);
const byId = id => document.getElementById(id);
let session;
let busy = false;
let shownDraft = null;

function newSession() {
  return { id: crypto.randomUUID(), revision: 0, tasks: [] };
}

function tell(message) {
  byId("status").textContent = message;
}

function selectedTask() {
  return session?.tasks.find(task => task.keyword === byId("keyword").value);
}

function batchOrigin(state) {
  const origins = new Set();
  for (const task of state.tasks) {
    for (const record of [task.draft, task.saved]) {
      if (record) origins.add(record.sourceOrigin ?? CN); // Version 1.0.0 accepted only this site.
    }
  }
  const [origin] = origins;
  if (origins.size > 1 || (origins.size && !OFFICIAL.has(origin))) {
    throw new Error("现有记录的官网来源不一致，请检查这个批次。");
  }
  return origin;
}

function checkOrigin(actual, expected) {
  if (expected && actual !== expected) throw new Error("请回到本批次原来的官网，再核对或保存。");
}

async function withState(update, expectedId) {
  // All popup windows share this extension-origin lock. Re-read before writing.
  return navigator.locks.request(STATE_KEY, async () => {
    const stored = (await chrome.storage.local.get(STATE_KEY))[STATE_KEY];
    const state = stored ?? newSession();
    if (!Array.isArray(state.tasks) || !state.id) throw new Error("本机记录格式异常，未改动已有记录。");
    if (expectedId && expectedId !== state.id) throw new Error("批次已在其他窗口重置，请重新打开雷达。");
    if (update) {
      update(state);
      state.revision++;
    }
    if (update || !stored) await chrome.storage.local.set({ [STATE_KEY]: state });
    return state;
  });
}

function redraw(next, preferred) {
  if (session?.id === next.id && session.revision > next.revision) return;
  session = next;
  const select = byId("keyword");
  const previous = preferred ?? select.value;
  const options = next.tasks.map(task => {
    const label = task.saved ? "已保存" : task.draft ? "待确认" : "待搜索";
    return new Option(task.keyword + "（" + label + "）", task.keyword);
  });
  select.replaceChildren(...options);
  if (!options.length) select.add(new Option("先添加关键词", ""));
  if (next.tasks.some(task => task.keyword === previous)) select.value = previous;
  const saved = next.tasks.filter(task => task.saved).length;
  byId("summary").textContent = "已保存 " + saved + " / " + next.tasks.length + " 个词 · 数据保存在此浏览器";
  showSelection();
}

function showSelection() {
  const task = selectedTask();
  const draft = task?.draft;
  const changedDraft = shownDraft !== (draft?.token ?? null);
  shownDraft = draft?.token ?? null;
  if (changedDraft) byId("confirm-order").checked = false;
  byId("preview").hidden = !draft;
  if (draft) {
    byId("preview-title").textContent = task.keyword + " · " + draft.items.length + " 条首屏可见记录";
    const guidance = "请按行从上到下、行内从左到右核对。顺序不清时放弃这次记录。";
    byId("review-guidance").textContent = (draft.omittedBottom ? "首屏底部被截断的行及其后的笔记已排除。" : "") + guidance;
    byId("preview-list").replaceChildren(...draft.items.map(item => {
      const li = document.createElement("li");
      li.value = item.rank;
      li.textContent = (item.title || "未显示标题") + " · " + item.id;
      return li;
    }));
  }
  const anySaved = session?.tasks.some(item => item.saved);
  byId("keywords").disabled = busy;
  byId("add-keywords").disabled = busy || !session;
  byId("keyword").disabled = busy || !task;
  byId("open-home").disabled = busy || !session;
  byId("open-search").disabled = busy || !task;
  byId("capture").disabled = busy || !task || Boolean(draft || task.saved);
  byId("save").disabled = busy || !draft || !byId("confirm-order").checked;
  byId("discard").disabled = busy || !draft;
  byId("confirm-order").disabled = busy || !draft;
  byId("export-hits").disabled = busy || !anySaved;
  byId("export-notes").disabled = busy || !anySaved;
  byId("reset").disabled = busy || !session?.tasks.length;
}

function listen(id, action) {
  byId(id).addEventListener("click", async () => {
    if (busy || !session) return;
    busy = true;
    showSelection();
    tell("");
    try {
      await action();
    } catch (error) {
      tell(error.message || "操作未完成，请重新打开雷达。");
    } finally {
      busy = false;
      showSelection();
    }
  });
}

function activeTab() {
  return chrome.tabs.query({ active: true, currentWindow: true }).then(tabs => tabs[0]);
}

function officialPage(tab) {
  try {
    const url = new URL(tab?.url);
    return OFFICIAL.has(url.origin) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function pageKeyword(tab) {
  const url = officialPage(tab);
  if (!url || !/^\/search_result\/?$/.test(url.pathname) || url.searchParams.getAll("keyword").length !== 1) return null;
  return url.searchParams.get("keyword");
}

async function readVisible(keyword, expectedOrigin, expectedTab) {
  const tab = await activeTab();
  if (!tab || pageKeyword(tab) !== keyword || (expectedTab !== undefined && tab.id !== expectedTab)) {
    throw new Error("请切回这个词的官方搜索结果页，再在该标签页打开雷达。");
  }
  const sourceOrigin = officialPage(tab).origin;
  checkOrigin(sourceOrigin, expectedOrigin);
  const frames = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["capture-page.js"] });
  const result = frames.find(frame => frame.frameId === 0)?.result;
  if (!result?.ok) throw new Error(result?.problem || "页面没有可确认的搜索顺序，未记录。");
  const current = await activeTab();
  if (current?.id !== tab.id || officialPage(current)?.origin !== sourceOrigin ||
      pageKeyword(current) !== keyword || result.keyword !== keyword || result.sourceOrigin !== sourceOrigin) {
    throw new Error("读取期间页面或搜索词已变化，请重新读取。");
  }
  if (!Array.isArray(result.items) || !result.items.length || !Number.isFinite(Date.parse(result.observedAt)) ||
      result.items.some((item, i) => !item.id || typeof item.title !== "string" || item.rank !== i + 1)) {
    throw new Error("无法确认连续的可见结果顺序，未记录。");
  }
  return { tabId: tab.id, sourceOrigin, keyword, observedAt: result.observedAt, items: result.items,
    omittedBottom: Boolean(result.omittedBottom) };
}

function sameItems(a, b) {
  return a.length === b.length && a.every((item, i) =>
    item.id === b[i].id && item.rank === b[i].rank && item.title === b[i].title);
}

listen("add-keywords", async () => {
  const words = [...new Set(byId("keywords").value.split(/\r?\n/).map(s => s.trim()).filter(Boolean))];
  if (!words.length) throw new Error("请先输入至少一个关键词，每行一个。");
  const next = await withState(state => {
    for (const keyword of words) {
      if (!state.tasks.some(task => task.keyword === keyword)) state.tasks.push({ keyword });
    }
  }, session.id);
  redraw(next, words[0]);
  byId("keywords").value = "";
  tell("关键词已加入，已有记录保留。");
});

listen("open-home", () => chrome.tabs.create({ url: CN + "/" }));

listen("open-search", async () => {
  const currentOrigin = officialPage(await activeTab())?.origin;
  const expected = batchOrigin(session);
  if (currentOrigin) checkOrigin(currentOrigin, expected);
  const url = new URL("/search_result", currentOrigin ?? expected ?? CN);
  url.searchParams.set("keyword", selectedTask().keyword);
  await chrome.tabs.create({ url: url.href });
});

listen("capture", async () => {
  const id = session.id;
  const keyword = selectedTask().keyword;
  const sample = await readVisible(keyword, batchOrigin(session));
  const next = await withState(state => {
    checkOrigin(sample.sourceOrigin, batchOrigin(state));
    const task = state.tasks.find(t => t.keyword === keyword);
    if (!task || task.saved || task.draft) throw new Error("此词已有记录或待确认结果，请查看现有记录。");
    task.draft = { ...sample, token: crypto.randomUUID() };
  }, id);
  redraw(next, keyword);
  tell("请逐条核对，确认后才计入导出。");
});

listen("save", async () => {
  const id = session.id;
  const { keyword, draft } = selectedTask();
  if (!draft || !byId("confirm-order").checked) throw new Error("请先核对并勾选确认。");
  const sourceOrigin = draft.sourceOrigin ?? CN;
  const live = await readVisible(keyword, sourceOrigin, draft.tabId);
  if (!sameItems(live.items, draft.items)) throw new Error("页面结果已有变化，请放弃这次记录并重新读取。");
  const next = await withState(state => {
    checkOrigin(sourceOrigin, batchOrigin(state));
    const task = state.tasks.find(t => t.keyword === keyword);
    if (task?.draft?.token !== draft.token || task.saved) throw new Error("这次记录已在其他窗口处理。");
    task.saved = { keyword, sourceOrigin, items: draft.items, observedAt: draft.observedAt };
    delete task.draft;
  }, id);
  redraw(next, keyword);
  tell("已保存「" + keyword + "」的 " + draft.items.length + " 条记录。");
});

listen("discard", async () => {
  const id = session.id;
  const { keyword, draft } = selectedTask();
  if (!window.confirm("放弃「" + keyword + "」尚未确认的这次记录？")) return;
  const next = await withState(state => {
    const task = state.tasks.find(t => t.keyword === keyword);
    if (task?.draft?.token !== draft.token) throw new Error("该记录已在其他窗口处理。");
    delete task.draft;
  }, id);
  redraw(next, keyword);
  tell("已放弃这次记录，可以重新读取。");
});

async function download(kind) {
  const fresh = await withState(null, session.id);
  const sourceOrigin = batchOrigin(fresh);
  const records = fresh.tasks.flatMap(task => task.saved ? [{ ...task.saved, sourceOrigin }] : []);
  const csv = window.RadarCSV.exportCSVs(records);
  const data = new Blob([csv[kind]], { type: "text/csv;charset=utf-8" });
  const href = URL.createObjectURL(data);
  const link = document.createElement("a");
  link.href = href;
  link.download = "xhs-radar-" + (kind === "hits" ? "hits-" : "notes-") + fresh.id.slice(0, 8) + ".csv";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
  tell("正在导出 " + csv.hitCount + " 次命中、" + csv.uniqueCount + " 篇笔记。");
}
listen("export-hits", () => download("hits"));
listen("export-notes", () => download("notes"));

listen("reset", async () => {
  const { id, revision } = session;
  if (!window.confirm("清空本批次的关键词、待确认和已保存的记录？请先导出需要的 CSV。")) return;
  const next = await withState(state => {
    if (revision !== state.revision) throw new Error("其他窗口刚更新了记录，请重新核对后再清空。");
    Object.assign(state, newSession());
  }, id);
  redraw(next);
  tell("已清空，可开始新的批次。");
});

byId("keyword").addEventListener("change", () => { tell(""); showSelection(); });
byId("confirm-order").addEventListener("change", showSelection);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[STATE_KEY]?.newValue) redraw(changes[STATE_KEY].newValue);
});
(async () => {
  try {
    const tab = await activeTab();
    redraw(await withState(), pageKeyword(tab));
  } catch (error) {
    tell("无法载入本机记录。" + error.message);
  }
})();
