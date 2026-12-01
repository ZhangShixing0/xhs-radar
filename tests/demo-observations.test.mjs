import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parseObservations, groupPosts} from "../docs/demo/observations.js";

test("preserves IDs, every observed rank, raw hit order, and escaped CSV content", () => {
  const file = '\uFEFFkeyword,rank,note_id,title\r\n\r\n' +
    'A,3,0007,"comma, ""quote""\r\nnew line"\r\nA,3,0007,title\r\nB,8,0007,title\r\n' +
    'B,1,7,<b>plain text</b>\r\nB,2,7,title\r\nB,1,constructor,special ID\r\n';
  const hits = parseObservations(file);
  const posts = groupPosts(hits);
  assert.equal(hits.length, 6);
  assert.equal(posts.length, 3);
  assert.equal(hits[0].title, 'comma, "quote"\r\nnew line');
  assert.deepEqual(hits.map((row) => row.result_rank), ["3", "3", "8", "1", "2", "1"]);
  assert.deepEqual([...posts[0].queries], [["A", ["3", "3"]], ["B", ["8"]]]);
  assert.deepEqual(posts.filter((post) => post.queries.size > 1).map((post) => post.id), ["0007"]);
  assert.equal(posts[1].title, "<b>plain text</b>");
  assert.equal(posts[2].id, "constructor");
});

test("reads Chinese weekly sample from both rounds without dropping repeated ranks", () => {
  const input = readFileSync(new URL("../examples/weekly/observations.csv", import.meta.url), "utf8");
  const hits = parseObservations(input);
  const posts = groupPosts(hits);
  assert.equal(hits.length, 33);
  assert.equal(posts.length, 11);
  assert.equal(posts.filter((post) => post.queries.size > 1).length, 8);
  assert.deepEqual([...posts.find((p) => p.id === "N01").queries], [
    ["小红书爆款选题", ["1", "1"]], ["小红书怎么找对标笔记", ["1", "1"]], ["小红书选题怎么找", ["1"]]
  ]);
});

test("supports native PowerShell exports and common Chinese column names", () => {
  const native = '\uFEFF"operation","feed_id","query_text","result_rank"\r\n"1","000","关键词","1"';
  const localized = "笔记ID,关键词,排名\r000,关键词,1";
  assert.deepEqual(parseObservations(native), parseObservations(localized));
  assert.equal(parseObservations(native)[0].title, "");
});

test("rejects erroneous files with a message instead of returning a partial result", () => {
  const header = "keyword,rank,note_id\n";
  for (const [input, error] of [
    ["", /empty/], [header, /no search hits/], ["keyword,note_id,title\na,N,t", /Missing result_rank/],
    ["keyword,query,rank,note_id\na,b,1,N", /Several columns/],
    [header + "a,1,N\nb,0,Q", /Line 3/], [header + ",1,N", /Line 2/], [header + "a,1,", /Line 2/],
    [header + "a,1,N,extra", /4 cells/], [header + 'a,1,"N', /incomplete/],
    [header + 'a,1,"N"x', /unexpected/], [header + 'a",1,N', /unexpected/],
    [header + "a,1,N\n".repeat(20001), /20,000/],
  ]) assert.throws(() => parseObservations(input), error);
});
