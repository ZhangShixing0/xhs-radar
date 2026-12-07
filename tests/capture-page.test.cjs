const { readFileSync } = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { test } = require("node:test");

const source = readFileSync(path.join(__dirname, "../browser-capture/capture-page.js"), "utf8");
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}
const idA = "a".repeat(24);
const idB = "b".repeat(24);
const idC = "c".repeat(24);
const official = "https://www.xiaohongshu.com/search_result?keyword=" + encodeURIComponent("手冲咖啡");

function card(id, x, y, extra = "") {
  return `<section class="note-item" style="left:${x}px;top:${y}px">
    <a class="cover" href="/explore/${id}?unused_test_param=must-not-be-retained">封面</a>
    <h3>标题${id[0]}</h3>${extra}</section>`;
}

test("user-click search capture in a browser", { skip: !chromium && "Playwright is optional" }, async t => {
  const channel = process.env.CAPTURE_TEST_BROWSER_CHANNEL;
  const browser = await chromium.launch({ headless: true, ...(channel ? { channel } : {}) });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  let markup;
  await page.route("**/*", route => route.fulfill({ contentType: "text/html; charset=utf-8", body: markup }));
  async function load(content, url = official, extra = "") {
    markup = `<!doctype html><meta charset="utf-8"><style>
      body {margin:0;min-height:1300px;} #list {position:relative;} .note-item {position:absolute;width:130px;height:100px;}
      a.cover {display:block;width:120px;height:50px;} h3 {margin:0;height:25px;}
    </style>${extra}<main><div id="list">${content}</div></main>`;
    await page.goto(url);
  }
  async function check() { return page.evaluate(source); }

  await t.test("reads visual rows in order, keeps only visible note IDs and titles", async () => {
    await load(card(idB, 160, 49.5) + card(idC, 0, 190) + card(idA, 0, 50) + card("d".repeat(24), 0, 501));
    const result = await check();
    assert.equal(result.ok, true);
    assert.equal(result.keyword, "手冲咖啡");
    assert.equal(result.sourceOrigin, "https://www.xiaohongshu.com");
    assert.deepEqual(result.items, [
      { id: idA, title: "标题a", rank: 1 }, { id: idB, title: "标题b", rank: 2 },
      { id: idC, title: "标题c", rank: 3 },
    ]);
    assert.ok(Number.isFinite(Date.parse(result.observedAt)));
    assert.ok(!JSON.stringify(result).includes("must-not-be-retained"));
  });
  await t.test("rejects a login overlay, a scrolled list and an unknown interleaved card", async () => {
    await load(card(idA, 0, 50), official, '<dialog open>请先登录</dialog>');
    assert.match((await check()).problem, /弹窗|登录/);
    await load(card(idA, 0, 50));
    await page.evaluate(() => scrollTo(0, 100));
    assert.match((await check()).problem, /顶部/);
    await load(card(idA, 0, 50) + '<div style="width:120px;height:30px">其他内容</div>');
    assert.match((await check()).problem, /其他类型/);
    await load(card(idA, 0, 50, '<span class="badge">广告</span>'));
    assert.match((await check()).problem, /推广|赞助/);
  });
  await t.test("refuses duplicate links and overlapping cards", async () => {
    await load(card(idA, 0, 50) + card(idA, 160, 50));
    assert.match((await check()).problem, /重复/);
    await load(card(idA, 0, 50) + card(idB, 100, 55));
    assert.equal((await check()).ok, false);
  });
  await t.test("rejects unrelated routes and different origins even with matching markup", async () => {
    for (const url of [
      "https://www.xiaohongshu.com/explore?keyword=cafe",
      "https://other.example/search_result?keyword=cafe",
      "https://www.rednote.com.example/search_result?keyword=cafe",
      "https://www.rednote.com:8443/search_result?keyword=cafe",
      "https://www.rednote.com/website-login/error?keyword=cafe",
      "https://www.xiaohongshu.com/search_result?keyword=a&keyword=b",
    ]) {
      await load(card(idA, 0, 50), url);
      assert.equal((await check()).ok, false);
    }
  });
  await t.test("checks the RedNote origin, links and visible English access notices", async () => {
    const rednote = "https://www.rednote.com/search_result/?keyword=coffee";
    await load(card(idA, 0, 50), rednote);
    const captured = await check();
    assert.equal(captured.ok, true);
    assert.equal(captured.sourceOrigin, "https://www.rednote.com");
    assert.equal(captured.items[0].id, idA);
    for (const original of ["https://www.xiaohongshu.com", "https://www.rednote.com:8443"]) {
      await load(card(idA, 0, 50).replace('href="/explore', 'href="' + original + '/explore'), rednote);
      assert.equal((await check()).ok, false);
    }
    for (const notice of ["Please sign in", "Security verification required", "Access denied"]) {
      await load(card(idA, 0, 50), rednote, `<div role="alert">${notice}</div>`);
      assert.match((await check()).problem, /验证或访问异常/);
    }
  });
  await t.test("excludes hidden or offscreen titles and refuses a fully obscured cover", async () => {
    await load(card(idA, 0, 450));
    assert.deepEqual((await check()).items, [{ id: idA, title: "", rank: 1 }]);
    await load(card(idA, 0, 50), official,
      '<aside style="position:fixed;inset:0;z-index:20;background:white">不可见</aside>');
    assert.equal((await check()).ok, false);
  });
});
