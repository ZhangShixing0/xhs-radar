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

  function isFloatingToolbar(element) {
    // The official result grid also contains an icon control in its lower-right corner.
    // Check its layout and contents so an unknown card cannot silently drop out of the ranks.
    if (!element.matches("div.floating-btn-sets")) return false;
    const style = getComputedStyle(element);
    if (style.position !== "fixed") return false;
    const rect = element.getBoundingClientRect();
    const rightGap = viewport.width - rect.right;
    const bottomGap = viewport.height - rect.bottom;
    if (rect.width > 96 || rect.height > 96 || rightGap < -1 || bottomGap < -1 ||
        rightGap > 2 * rect.width || bottomGap > 2 * rect.height) return false;
    if (element.innerText.trim()) return false;
    const content = 'section, article, a[href], img, image, picture, video, canvas, iframe, object, embed, foreignObject, [role="article"], [role="listitem"], [class*="sponsor" i], [class*="badge" i], [data-note-id]';
    if (element.matches(content)) return false;
    const visibleNodes = Array.from(element.querySelectorAll("*")).filter(visiblePart);
    if (!visibleNodes.length) {
      // At the top of the real results the back-to-top control may leave an empty, fixed box.
      // A link, role, background image or generated content could instead occupy this space.
      if (!["", "group", "presentation", "none"].includes(element.getAttribute("role") || "")) return false;
      if (element.tabIndex >= 0 || style.backgroundImage !== "none") return false;
      return ["::before", "::after"].every(pseudo => {
        const part = getComputedStyle(element, pseudo);
        return ["none", "normal", '""', "''"].includes(part.content) && part.backgroundImage === "none";
      });
    }
    const buttons = Array.from(element.querySelectorAll(".back-top")).filter(visiblePart);
    const icons = Array.from(element.querySelectorAll(".reds-icon")).filter(visiblePart);
    if (buttons.length !== 1 || icons.length !== 1 || !buttons[0].contains(icons[0])) return false;
    const [icon] = icons;
    if (visibleNodes.some(node => !icon.contains(node) && !node.contains(icon))) return false;
    return !visibleNodes.some(node => node.matches(content));
  }

  const cardSet = new Set(cards);
  if (Array.from(container.children).some(child => visiblePart(child) && !cardSet.has(child) && !isFloatingToolbar(child))) {
    return fail("首屏结果中夹有其他类型的卡片，无法可靠确定顺序。");
  }

  // Use visual order, then keep a contiguous prefix of complete rows on this screen.
  // A few pixels of the next row may be painted before its note links exist.
  const geometry = cards.map(card => ({card, rect: card.getBoundingClientRect()}));
  geometry.sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
  for (let i = 0; i < geometry.length; i++) {
    const a = geometry[i].rect;
    if (a.top < -1 || a.left < -1 || a.right > viewport.width + 1) {
      return fail("首行或列被截断，无法确认首屏顺序。请在顶部完整显示结果列表。");
    }
    for (let j = 0; j < i; j++) {
      const b = geometry[j].rect;
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) {
        return fail("首屏卡片相互遮挡，无法可靠判断它们的顺序。");
      }
    }
  }
  for (const card of cards) {
    const badges = card.querySelectorAll('[class*="badge" i], [class*="sponsor" i], [class*="label" i], [class*="tag" i]');
    if (Array.from(badges).some(badge => reachable(badge) && /^(广告|推广|赞助|ad|sponsored)$/i.test(badge.innerText.trim()))) {
      return fail("首屏出现推广或赞助卡片，请在官网核实结果，当前列表未记录。");
    }
  }
  const complete = [];
  for (let start = 0; start < geometry.length;) {
    let end = start + 1;
    while (end < geometry.length && geometry[end].rect.top - geometry[start].rect.top <= 1) end++;
    const row = geometry.slice(start, end);
    if (row.some(entry => entry.rect.bottom > viewport.height + 1)) break;
    row.sort((a, b) => a.rect.left - b.rect.left);
    complete.push(...row);
    start = end;
  }
  if (!complete.length) return fail("首行笔记未完整显示，无法确认连续序位。");
  const omittedBottom = complete.length < geometry.length;
  const seen = new Set();
  const items = [];
  for (const {card} of complete) {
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
    items.push({ id, title, rank: items.length + 1 });
  }
  return { ok: true, keyword, items, omittedBottom, observedAt: new Date().toISOString(), sourceOrigin: url.origin };
})();
