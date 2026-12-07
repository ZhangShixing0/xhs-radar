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
  await t.test("omits the compact floating tool group at the bottom-right of the official grid", async () => {
    // The official page showed a separate icon-only 60x60 group over the lower-right column.
    const rednote = "https://www.rednote.com/search_result?keyword=coffee";
    const toolbar = (attributes, inner) => '<div ' + attributes + '>' + inner + '</div>';
    const fixed = 'class="floating-btn-sets" role="group" style="position:fixed;right:36px;bottom:36px;width:60px;height:60px;z-index:2"';
    const icon = '<div class="back-top"><svg class="reds-icon" role="img" width="30" height="30"><path d="M0,0L10,10"/></svg></div>';
    const notes = card(idA, 0, 52) + card(idB, 470, 325);
    await load(notes + toolbar(fixed, icon), rednote);
    const result = await check();
    assert.deepEqual(result.items.map(item => [item.id, item.rank]), [[idA, 1], [idB, 2]]);
    // Real RedNote layout at scroll position zero: 40x40 CSS pixels, 24px from both edges.
    const shell = 'class="floating-btn-sets" style="position:fixed;right:24px;bottom:24px;width:40px;height:40px"';
    await load(notes + toolbar(shell, '<div class="back-top" style="opacity:0">' + icon + '</div>'), rednote);
    assert.deepEqual((await check()).items.map(item => item.id), [idA, idB]);
    for (const uncertain of [
      toolbar(fixed.replace("position:fixed", "position:relative"), icon),
      toolbar(fixed.replace("right:36px", "right:210px"), icon),
      toolbar(fixed.replace("width:60px", "width:150px"), icon),
      toolbar(fixed.replace("floating-btn-sets", "other-floating-controls"), icon),
      toolbar(fixed, icon.replace("back-top", "unidentified")),
      toolbar(shell, '<div style="width:20px;height:20px"></div>'),
      toolbar(shell.replace('class=', 'tabindex="0" class='), ""),
      toolbar(shell.replace('class=', 'role="button" class='), ""),
      toolbar(shell.replace("position:fixed", "position:fixed;background-image:linear-gradient(red,red)"), ""),
      toolbar(fixed, icon + '<button aria-label="another action" style="height:20px;width:20px"></button>'),
      toolbar(fixed, "另一张内容卡"),
      toolbar(fixed, '<a href="/explore/' + idC + '" style="display:block;height:40px"></a>'),
      toolbar(fixed, icon + '<img width="32" height="32" alt="">'),
      toolbar(fixed, icon + '<div class="sponsored" style="width:30px;height:30px"></div>'),
    ]) {
      await load(notes + uncertain, rednote);
      assert.match((await check()).problem, /其他类型/);
    }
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
  await t.test("keeps complete visual rows and never promotes a later link ahead of a cropped slot", async () => {
    const keys = "abcdef01".split("").map(ch => ch.repeat(24));
    const first = keys.slice(0, 4).map((id, i) => card(id, i * 150, 100)).join("");
    const cropped = keys.slice(4).map((id, i) => i === 2 ?
      '<section class="note-item" style="left:300px;top:459.6px"></section>' :
      card(id, i * 150, 459.6)).join("");
    await load(first + cropped);
    const result = await check();
    assert.deepEqual(result.items.map(item => [item.id, item.rank]), keys.slice(0, 4).map((id, i) => [id, i + 1]));
    assert.equal(result.omittedBottom, true);
    await load(first + cropped.replaceAll("459.6px", "270px"));
    assert.match((await check()).problem, /唯一可见/);
    await load(card(idA, 0, 450));
    assert.match((await check()).problem, /首行.*完整/);
    await load(card(idA, 580, 40));
    assert.match((await check()).problem, /行或列被截断/);
  });
  await t.test("excludes hidden or offscreen titles and refuses a fully obscured cover", async () => {
    await load(card(idA, 0, 50), official, '<style>.note-item h3{position:absolute;top:500px}</style>');
    assert.deepEqual((await check()).items, [{ id: idA, title: "", rank: 1 }]);
    await load(card(idA, 0, 50), official,
      '<aside style="position:fixed;inset:0;z-index:20;background:white">不可见</aside>');
    assert.equal((await check()).ok, false);
  });
});
