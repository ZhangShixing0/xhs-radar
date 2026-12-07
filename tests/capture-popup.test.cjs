// Exercise the real popup, extractor and CSV encoder on controlled pages. No live site access.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const {chromium} = require("playwright");

const extension = path.join(__dirname, "../browser-capture");
const popupURL = "https://radar-fixture.test/popup.html";
const terms = ["手冲咖啡", "手冲咖啡入门", "手冲咖啡器具"];
const ids = [1, 2, 3, 4].map(n => n.toString().padStart(24, "a"));
const noteSets = [[ids[0], ids[1]], [ids[2], ids[0]], [ids[3], ids[0]]];

function fixture(notes) {
  return '<!doctype html><meta charset="utf-8"><style>a{display:block;width:24em;line-height:3em}</style>' +
    '<main>' + notes.map(id => '<section class="note-item"><a href="/explore/' + id +
      '"><div class="title">笔记 ' + id.slice(-1) + '</div></a></section>').join("") + '</main>';
}

function mockExtensionAPIs() {
  const listeners = [];
  addEventListener("storage", e => {
    if (e.newValue) listeners.forEach(fn => fn({[e.key]: {newValue: JSON.parse(e.newValue)}}, "local"));
  });
  window.chrome = {
    tabs: {
      query: async () => [await window.fixtureCurrentTab()],
      create: ({url}) => window.fixtureOpenTab(url)
    },
    scripting: {executeScript: ({target,files}) => window.fixtureInject(target.tabId, files)},
    storage: {
      local: {
        async get(key) {
          const value = localStorage.getItem(key);
          return value ? {[key]: JSON.parse(value)} : {};
        },
        async set(update) {
          for (const [key, value] of Object.entries(update)) localStorage.setItem(key, JSON.stringify(value));
        }
      },
      onChanged: {addListener: fn => listeners.push(fn)}
    }
  };
}

test("confirm three visible lists, restore the draft, reject changed results and export both CSV files", async t => {
  const browser = await chromium.launch({
    channel: process.env.RADAR_BROWSER_CHANNEL || undefined,
    headless: true,
  });
  t.after(() => browser.close());
  const context = await browser.newContext({acceptDownloads: true});
  const source = await fs.readFile(path.join(extension, "capture-page.js"), "utf8");
  const files = new Set(["/popup.html", "/popup.js", "/popup.css", "/csv.js"]);
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(popupURL).origin && files.has(url.pathname)) {
      return route.fulfill({path: path.join(extension, url.pathname.slice(1))});
    }
    if (url.origin === "https://www.xiaohongshu.com" && /^\/search_result\/?$/.test(url.pathname)) {
      const notes = noteSets[terms.indexOf(url.searchParams.get("keyword"))] || [];
      return route.fulfill({contentType: "text/html; charset=utf-8", body: fixture(notes)});
    }
    await route.abort();
  });
  const search = await context.newPage();
  const tabId = 7;
  const official = keyword => 'https://www.xiaohongshu.com/search_result/?' + new URLSearchParams({keyword});
  await context.exposeFunction("fixtureCurrentTab", () => ({id: tabId, url: search.url()}));
  await context.exposeFunction("fixtureOpenTab", async url => {
    assert.equal(new URL(url).origin, "https://www.xiaohongshu.com");
    await search.goto(url);
  });
  await context.exposeFunction("fixtureInject", async (id, requested) => {
    assert.equal(id, tabId);
    assert.deepEqual(requested, ["capture-page.js"]);
    return [{frameId: 0, result: await search.evaluate(source)}];
  });
  async function openPopup() {
    const page = await context.newPage();
    await page.addInitScript(mockExtensionAPIs);
    await page.goto(popupURL);
    await page.waitForFunction(() => document.querySelector("#summary").textContent.includes("已保存"));
    return page;
  }
  let popup = await openPopup();
  await popup.locator("#keywords").fill(terms.join("\n"));
  await popup.locator("#add-keywords").click();
  await popup.locator("#open-search").click();
  await popup.waitForFunction(() => !document.querySelector("#capture").disabled);

  // The chosen word and tab URL must agree.
  await popup.locator("#keyword").selectOption(terms[1]);
  await popup.locator("#capture").click();
  await popup.getByRole("status").filter({hasText:"切回这个词"}).waitFor();
  assert.equal(await popup.locator("#preview").isVisible(), false);

  for (const [i, term] of terms.entries()) {
    await search.goto(official(term));
    await popup.locator("#keyword").selectOption(term);
    await popup.locator("#capture").click();
    await popup.locator("#preview").waitFor();
    assert.equal(await popup.locator("#preview-list li").count(), 2);
    if (i === 0) {
      await popup.close();
      popup = await openPopup();
      assert.equal(await popup.locator("#keyword").inputValue(), term);
      assert.equal(await popup.locator("#preview-list li").count(), 2);
      await search.locator("main").evaluate(main => main.prepend(main.lastElementChild));
      await popup.locator("#confirm-order").check();
      await popup.locator("#save").click();
      await popup.getByRole("status").filter({hasText:"页面结果已有变化"}).waitFor();
      assert.equal(await popup.locator("#export-hits").isEnabled(), false);
      popup.once("dialog", dialog => dialog.accept());
      await popup.locator("#discard").click();
      await search.goto(official(term));
      await popup.locator("#capture").click();
      await popup.locator("#preview").waitFor();
    }
    await popup.locator("#confirm-order").check();
    await popup.locator("#save").click();
    await popup.locator("#summary").filter({hasText:"已保存 " + (i + 1)}).waitFor();
  }
  async function download(selector) {
    const waiting = popup.waitForEvent("download");
    await popup.locator(selector).click();
    const event = await waiting;
    const bytes = await fs.readFile(await event.path());
    assert.deepEqual(bytes.subarray(0, 3), Buffer.from([0xef, 0xbb, 0xbf]));
    return bytes.toString("utf8").slice(1);
  }
  const hits = await download("#export-hits");
  const notes = await download("#export-notes");
  assert.equal(hits.trimEnd().split("\r\n").length, 7);
  assert.equal(notes.trimEnd().split("\r\n").length, 5);
  const shared = notes.split("\r\n").find(line => line.startsWith(ids[0] + ","));
  assert.ok(shared);
  for (const [i, word] of terms.entries()) assert.ok(shared.includes('""' + word + '"":[' + (i ? 2 : 1) + ']'));
});
