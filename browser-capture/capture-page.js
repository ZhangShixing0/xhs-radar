// Injected on a user click. Chrome returns the value of this expression to the popup.
(() => {
  const fail = problem => ({ ok: false, problem });
  const url = new URL(location.href);
  const keywords = url.searchParams.getAll("keyword");
  if (!["https://www.xiaohongshu.com", "https://www.rednote.com"].includes(url.origin) ||
      !/^\/search_result\/?$/.test(url.pathname) ||
      keywords.length !== 1 || !keywords[0].trim()) {
    return fail("请先在小红书官网手动搜索一个关键词，再在该词的搜索结果页读取。");
  }
  const keyword = keywords[0].trim();
  const viewport = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };

  // Intersect with the viewport. A card with part of its cover on screen can be reviewed.
  function visiblePart(element) {
    if (element.checkVisibility && !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
      return null;
    }
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility !== "visible" || Number(style.opacity) === 0) return null;
    const rect = element.getBoundingClientRect();
    const left = Math.max(rect.left, 0);
    const top = Math.max(rect.top, 0);
    const right = Math.min(rect.right, viewport.width);
    const bottom = Math.min(rect.bottom, viewport.height);
    return right > left && bottom > top ? { left, top, right, bottom } : null;
  }

  function reachable(element) {
    const box = visiblePart(element);
    if (!box) return false;
    // Several points allow for a small badge on a cover or a sticky header at the top.
    for (const part of [0.5, 0.25, 0.75]) {
      const x = box.left + (box.right - box.left) / 2;
      const y = box.top + (box.bottom - box.top) * part;
      const front = document.elementFromPoint(x, y);
      if (front && element.contains(front)) return true;
    }
    return false;
  }

  const blockers = 'dialog[open], [role="dialog"], [aria-modal="true"], .login-container, .login-modal, .reds-mask, [class*="captcha" i]';
  if (Array.from(document.querySelectorAll(blockers)).some(visiblePart)) {
    return fail("页面有弹窗、登录或验证提示。请先在官网自行处理，确认结果可见后再读取。");
  }
  const errors = '[role="alert"], [class*="error-page" i], [class*="access-denied" i], [class*="verification" i], main h1, main h2';
  const accessWarning = /登录后|请先登录|安全验证|访问受限|操作频繁|网络异常|加载失败|\b(?:log[ -]?in|sign[ -]?in|verify (?:your identity|you are human)|verification|access (?:denied|restricted)|access error|too many requests|network error|failed to load)\b/i;
  for (const element of document.querySelectorAll(errors)) {
    if (!element.closest("section.note-item") && visiblePart(element) && accessWarning.test(element.innerText)) {
      return fail("官网显示登录、验证或访问异常提示，无法读取本页结果。");
    }
  }
  if (scrollY > 1 || scrollX > 1) return fail("请先回到搜索结果页顶部，再读取首屏。");

  const cards = Array.from(document.querySelectorAll("section.note-item")).filter(visiblePart);
  if (!cards.length) return fail("首屏没有可辨认的笔记卡片。请确认结果已加载并显示在页面顶部。");
  const container = cards[0].parentElement;
  if (!container || cards.some(card => card.parentElement !== container)) {
    return fail("首屏存在多个笔记列表，无法判断哪个是当前搜索结果。");
  }
  for (let ancestor = container; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor.scrollTop > 1 || ancestor.scrollLeft > 1) {
      return fail("结果列表已滚动，请将列表和页面都移回顶部再读取。");
    }
  }
  const cardSet = new Set(cards);
  if (Array.from(container.children).some(child => visiblePart(child) && !cardSet.has(child))) {
    return fail("首屏结果中夹有其他类型的卡片，无法可靠确定顺序。");
  }

  const seen = new Set();
  const results = [];
  for (const card of cards) {
    const badges = card.querySelectorAll('[class*="badge" i], [class*="sponsor" i], [class*="label" i], [class*="tag" i]');
    if (Array.from(badges).some(badge => reachable(badge) && /^(广告|推广|赞助|ad|sponsored)$/i.test(badge.innerText.trim()))) {
      return fail("首屏出现推广或赞助卡片，请在官网核实结果，当前列表未记录。");
    }
    const ids = new Set();
    for (const link of card.querySelectorAll("a[href]")) {
      if (link.origin !== url.origin) continue;
      const match = /^\/(?:explore|search_result|discovery\/item)\/([0-9a-f]{24})\/?$/i.exec(link.pathname);
      if (match && reachable(link)) ids.add(match[1].toLowerCase());
    }
    if (ids.size !== 1) return fail("有笔记卡片无法对应到唯一可见的官方笔记链接，请在官网逐项核实。");
    const [id] = ids;
    if (seen.has(id)) return fail("首屏出现重复的笔记链接，无法可靠分配序位。");
    seen.add(id);

    const titleElement = Array.from(card.querySelectorAll(".title, .note-title, h2, h3")).find(element => {
      if (!reachable(element)) return false;
      const box = element.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= viewport.height && box.left >= 0 && box.right <= viewport.width &&
        element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1;
    });
    const title = titleElement ? titleElement.innerText.trim() : "";
    results.push({ id, title, rect: card.getBoundingClientRect() });
  }
  // Align near-equal row tops to account for subpixel rendering, then read left to right.
  // Reject overlapping or partially offscreen columns instead of guessing their order.
  for (let i = 0; i < results.length; i++) {
    const a = results[i].rect;
    if (a.top < -1 || a.left < -1 || a.right > viewport.width + 1) {
      return fail("首行或列被截断，无法确认首屏顺序。请在顶部完整显示结果列表。");
    }
    for (let j = 0; j < i; j++) {
      const b = results[j].rect;
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) {
        return fail("首屏卡片相互遮挡，无法可靠判断它们的顺序。");
      }
    }
  }
  results.sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
  const items = [];
  for (let start = 0; start < results.length;) {
    let end = start + 1;
    while (end < results.length && results[end].rect.top - results[start].rect.top <= 1) end++;
    const row = results.slice(start, end).sort((a, b) => a.rect.left - b.rect.left);
    for (const { id, title } of row) items.push({ id, title, rank: items.length + 1 });
    start = end;
  }
  return { ok: true, keyword, items, observedAt: new Date().toISOString(), sourceOrigin: url.origin };
})();
