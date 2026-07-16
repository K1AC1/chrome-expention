const downloadBtn = document.getElementById('downloadBtn');
const statusEl = document.getElementById('status');

const PRODUCT_URL_PATTERN = /^https:\/\/(smartstore|brand)\.naver\.com\/[^/]+\/products\/\d+/;

function setStatus(message, type = '') {
  statusEl.textContent = message;
  statusEl.className = type;
}

function guessExtension(url) {
  const cleanUrl = String(url).split('?')[0].split('#')[0];
  const match = cleanUrl.match(/\.(jpe?g|png|gif|webp|bmp|avif)$/i);
  return match ? match[1].toLowerCase() : 'jpg';
}

function sanitizeFolderName(title) {
  return (title || 'product_images')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 50);
}

async function downloadImages(urls, folder, prefix) {
  let saved = 0;

  for (let index = 0; index < urls.length; index += 1) {
    const url = urls[index];
    const ext = guessExtension(url);
    const filename = `${folder}/${prefix}_${String(index + 1).padStart(2, '0')}.${ext}`;

    try {
      await chrome.downloads.download({
        url,
        filename,
        conflictAction: 'uniquify',
        saveAs: false,
      });
      saved += 1;
    } catch (error) {
      console.error('download failed:', filename, error);
    }
  }

  return saved;
}

downloadBtn.addEventListener('click', async () => {
  downloadBtn.disabled = true;
  setStatus('이미지 수집 중... (상세정보 펼치는 중)');

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url) {
      setStatus('탭 정보를 가져올 수 없습니다.', 'error');
      return;
    }

    if (!PRODUCT_URL_PATTERN.test(tab.url)) {
      setStatus('스마트스토어/브랜드스토어 상품 페이지에서 실행하세요.', 'error');
      return;
    }

    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js'],
    });

    const result = injection?.result;
    if (!result) {
      setStatus('이미지를 찾지 못했습니다. 페이지를 새로고침 후 다시 시도하세요.', 'error');
      return;
    }

    const { title, mainImages = [], detailImages = [], meta = {} } = result;
    const total = mainImages.length + detailImages.length;

    if (total === 0) {
      setStatus('추출된 이미지가 없습니다. 상세정보 영역을 확인해 주세요.', 'error');
      return;
    }

    setStatus(`${total}개 이미지 다운로드 중...`);

    const folder = sanitizeFolderName(title || tab.title || 'product_images');
    const savedMain = await downloadImages(mainImages, folder, 'main');
    const savedDetail = await downloadImages(detailImages, folder, 'detail');
    const savedTotal = savedMain + savedDetail;

    const detailMessage = meta.detailExpanded
      ? `상세 펼침 완료 · 상세 ${savedDetail}개`
      : `상세 펼침 미확인 · 상세 ${savedDetail}개`;

    setStatus(
      `저장 완료: 대표/추가 ${savedMain}개, 상세 ${savedDetail}개 (${detailMessage})`,
      savedTotal > 0 ? 'success' : 'error',
    );
  } catch (error) {
    console.error(error);
    setStatus(`오류: ${error.message || '알 수 없는 오류'}`, 'error');
  } finally {
    downloadBtn.disabled = false;
  }
});
