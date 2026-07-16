/**
 * 네이버 스마트스토어/브랜드스토어 이미지 수집
 * - (A) 상세정보 펼쳐보기 클릭 후 대기
 * - (B) data-* / srcset 포함 URL 추출
 * - (C) 대표/추가 이미지 srcset 우선 + URL 정규화/중복 제거
 */
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const DETAIL_EXPAND_TEXTS = [
    '상세정보 펼쳐보기',
    '상세정보 더보기',
    '상세정보 펼치기',
    '펼쳐보기',
  ];

  const DETAIL_CONTAINER_SELECTORS = [
    '[data-shp-inventory="detailitm"]',
    '[data-shp-area*="detailitm"]',
    '.se-viewer',
    '.se-main-container',
    '[class*="se-viewer"]',
    '[id*="detail_view"]',
    '[class*="detail_view"]',
    '#DETAIL',
    '#detail',
  ];

  const MAIN_IMAGE_SELECTORS = [
    '.representation_image_area img',
    '[class*="Thumbnail"] img',
    '[class*="represented_image"] img',
    '[class*="productImage"] img',
    '[class*="ProductImage"] img',
    '[class*="thumb_area"] img',
    '[class*="ThumbArea"] img',
    '[class*="image_area"] img',
    '[class*="ImageArea"] img',
  ];

  const LAZY_ATTRS = [
    'data-src',
    'data-lazy',
    'data-original',
    'data-img-url',
    'data-url',
    'data-image-url',
  ];

  function normalizeUrl(url) {
    if (!url || typeof url !== 'string') return null;

    const trimmed = url.trim().replace(/&amp;/g, '&');
    if (!trimmed || trimmed.startsWith('data:')) return null;
    if (trimmed.startsWith('//')) return `https:${trimmed}`;

    return trimmed;
  }

  function toOriginalUrl(url) {
    const normalized = normalizeUrl(url);
    if (!normalized) return null;

    try {
      const parsed = new URL(normalized);

      if (/pstatic\.net|phinf/i.test(parsed.hostname)) {
        ['type', 'quality', 'w', 'h', 'width', 'height'].forEach((key) => {
          parsed.searchParams.delete(key);
        });
        parsed.hash = '';
      }

      if (/postfiles\.pstatic\.net|blogfiles\.naver\.net/i.test(parsed.hostname)) {
        parsed.search = '';
        parsed.hash = '';
      }

      let result = parsed.toString();
      if (result.endsWith('?')) result = result.slice(0, -1);
      return result;
    } catch {
      return normalized
        .replace(/([?&])(type|quality|w|h|width|height)=[^&#]*/gi, '$1')
        .replace(/[?&]$/, '');
    }
  }

  function uniqueUrls(urls) {
    const seen = new Set();
    const result = [];

    for (const url of urls) {
      const original = toOriginalUrl(url);
      if (!original || seen.has(original)) continue;
      seen.add(original);
      result.push(original);
    }

    return result;
  }

  function parseSrcset(srcset) {
    if (!srcset || typeof srcset !== 'string') return null;

    const candidates = srcset
      .split(',')
      .map((part) => part.trim())
      .map((part) => {
        const [url, descriptor] = part.split(/\s+/);
        const widthMatch = descriptor?.match(/^(\d+)w$/);
        const densityMatch = descriptor?.match(/^([\d.]+)x$/);
        return {
          url,
          width: widthMatch ? Number(widthMatch[1]) : 0,
          density: densityMatch ? Number(densityMatch[1]) : 0,
        };
      })
      .filter((item) => item.url);

    if (!candidates.length) return null;

    candidates.sort((a, b) => {
      if (b.width !== a.width) return b.width - a.width;
      return b.density - a.density;
    });

    return candidates[0].url;
  }

  function getUrlFromAttributes(element) {
    for (const attr of LAZY_ATTRS) {
      const value = element.getAttribute(attr);
      if (value) return value;
    }
    return null;
  }

  function getImageUrlFromElement(img, preferSrcset = false) {
    if (!img) return null;

    const srcset = img.getAttribute('srcset') || img.getAttribute('data-srcset');
    const fromSrcset = parseSrcset(srcset);

    if (preferSrcset && fromSrcset) return fromSrcset;

    const fromAttrs = getUrlFromAttributes(img);
    if (fromAttrs) return fromAttrs;

    if (!preferSrcset && fromSrcset) return fromSrcset;

    return img.currentSrc || img.src || null;
  }

  function isValidImageUrl(url) {
    const normalized = normalizeUrl(url);
    if (!normalized) return false;
    if (/blank\.gif|spacer|1x1|transparent/i.test(normalized)) return false;
    if (/favicon|\/icon|logo/i.test(normalized)) return false;
    return true;
  }

  function simulateClick(element) {
    if (!element) return;

    ['mousedown', 'mouseup', 'click'].forEach((type) => {
      element.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, view: window }),
      );
    });

    if (typeof element.click === 'function') element.click();
  }

  function findExpandDetailButton() {
    const byDataAttr =
      document.querySelector('button[data-shp-inventory="detailitm"][data-shp-area-id="more"]') ||
      document.querySelector('button[data-shp-area="detailitm.more"]') ||
      document.querySelector('button[data-shp-inventory="detailitm"][aria-expanded="false"]');

    if (byDataAttr) return byDataAttr;

    const byAreaId = [...document.querySelectorAll('button[data-shp-area-id="more"][aria-expanded="false"]')].find(
      (el) => (el.textContent || '').includes('펼쳐'),
    );
    if (byAreaId) return byAreaId;

    return (
      [...document.querySelectorAll('button, a[role="button"], a')].find((el) => {
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text || text.includes('리뷰') || text.includes('Q&A') || text.includes('접기')) return false;
        if (el.closest('[class*="review"], [class*="Review"], [class*="qna"], [class*="Qna"]')) return false;
        return DETAIL_EXPAND_TEXTS.some((label) => text === label || text.startsWith(label));
      }) || null
    );
  }

  function isDetailExpanded() {
    const button =
      document.querySelector('button[data-shp-inventory="detailitm"][data-shp-area-id="more"]') ||
      document.querySelector('button[data-shp-area="detailitm.more"]') ||
      findExpandDetailButton();

    if (button?.getAttribute('aria-expanded') === 'true') return true;

    const collapseText = [...document.querySelectorAll('button, a[role="button"]')].some((el) => {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      return text.includes('접기');
    });

    return collapseText;
  }

  async function waitForDetailExpanded(timeoutMs = 6000) {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      if (isDetailExpanded()) return true;
      await sleep(200);
    }

    return isDetailExpanded();
  }

  function findDetailContainer() {
    const expandButton = findExpandDetailButton();
    if (expandButton) {
      const detailItem =
        expandButton.closest('[data-shp-inventory="detailitm"]') ||
        expandButton.closest('[data-shp-area*="detailitm"]');

      if (detailItem) {
        const contentArea = detailItem.querySelector(
          '[data-shp-area-id="content"], [data-shp-area*="detailitm.content"], [data-shp-area-type="slot"]',
        );
        if (contentArea && !contentArea.contains(expandButton)) return contentArea;

        const viewer = detailItem.querySelector('.se-viewer, .se-main-container, [class*="se-viewer"]');
        if (viewer && !viewer.contains(expandButton)) return viewer;

        return detailItem;
      }
    }

    for (const selector of DETAIL_CONTAINER_SELECTORS) {
      const element = document.querySelector(selector);
      if (element) return element;
    }

    return null;
  }

  function countDetailImages(container) {
    if (!container) return 0;
    return [...container.querySelectorAll('img')].filter((img) => {
      const url = getImageUrlFromElement(img, false);
      return isValidImageUrl(url);
    }).length;
  }

  async function waitForDetailImages(container, timeoutMs = 10000) {
    if (!container) return false;

    if (countDetailImages(container) > 0) return true;

    return new Promise((resolve) => {
      const deadline = Date.now() + timeoutMs;

      const observer = new MutationObserver(() => {
        if (countDetailImages(container) > 0) {
          observer.disconnect();
          clearInterval(timer);
          resolve(true);
        }
      });

      observer.observe(container, { childList: true, subtree: true, attributes: true });

      const timer = setInterval(() => {
        if (Date.now() >= deadline) {
          observer.disconnect();
          clearInterval(timer);
          resolve(countDetailImages(container) > 0);
        }
      }, 300);
    });
  }

  function unhideCollapsedDetail(container) {
    const scope = container || document;
    scope.querySelectorAll('[style*="max-height"]').forEach((el) => {
      el.style.maxHeight = 'none';
      el.style.overflow = 'visible';
      el.style.height = 'auto';
    });
  }

  async function scrollLazyImages(container) {
    if (!container) return;

    const previousHeight = container.scrollHeight;
    const steps = 6;

    for (let i = 1; i <= steps; i += 1) {
      const top = Math.floor((container.scrollHeight / steps) * i);
      container.scrollTop = top;
      window.scrollTo({ top: window.scrollY + top / 4, behavior: 'auto' });
      await sleep(250);
    }

    container.scrollTop = container.scrollHeight;
    await sleep(400);

    if (container.scrollHeight > previousHeight) {
      container.scrollTop = container.scrollHeight;
      await sleep(300);
    }
  }

  async function openDetailSection() {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const expandButton = findExpandDetailButton();

      if (expandButton && expandButton.getAttribute('aria-expanded') !== 'true') {
        simulateClick(expandButton);
        await waitForDetailExpanded(5000);
        await sleep(500);
      } else if (isDetailExpanded()) {
        break;
      }

      const container = findDetailContainer();
      unhideCollapsedDetail(container);

      if (container && countDetailImages(container) > 0) break;
      await sleep(400);
    }

    const container = findDetailContainer();
    unhideCollapsedDetail(container);
    await waitForDetailImages(container, 10000);
    await scrollLazyImages(container || document.documentElement);
    await sleep(500);

    return container;
  }

  function collectMainImages() {
    const urls = [];
    const elements = new Set();

    MAIN_IMAGE_SELECTORS.forEach((selector) => {
      document.querySelectorAll(selector).forEach((img) => elements.add(img));
    });

    elements.forEach((img) => {
      const url = getImageUrlFromElement(img, true);
      if (isValidImageUrl(url)) urls.push(url);
    });

    return uniqueUrls(urls);
  }

  function collectDetailImages(container, heroUrls = []) {
    const scope = container || findDetailContainer();
    if (!scope) return [];

    const heroSet = new Set(heroUrls.map((url) => toOriginalUrl(url)).filter(Boolean));
    const urls = [];

    scope.querySelectorAll('img').forEach((img) => {
      const url = getImageUrlFromElement(img, false);
      if (!isValidImageUrl(url)) return;

      const original = toOriginalUrl(url);
      if (!original || heroSet.has(original)) return;

      urls.push(url);
    });

    return uniqueUrls(urls);
  }

  const detailContainer = await openDetailSection();
  const mainImages = collectMainImages();
  const detailImages = collectDetailImages(detailContainer, mainImages);

  return {
    title: document.title,
    mainImages,
    detailImages,
    meta: {
      detailExpanded: isDetailExpanded(),
      mainCount: mainImages.length,
      detailCount: detailImages.length,
      hasDetailContainer: !!detailContainer,
    },
  };
})();
