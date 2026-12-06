/**
 * German PDF & Book Reading Assistant (GitHub Pages Static Web App)
 * - Renders local/remote PDFs client-side via Mozilla PDF.js with an invisible text layer
 * - Detects German words under the mouse cursor without selecting or modifying text
 * - Fetches translations, grammatical gender (der/die/das), and base lemmas
 * - Plays native German (de-DE) pronunciation via Google TTS with Web Speech API fallback
 */

(() => {
  // Configure PDF.js worker
  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  // ---------------------------------------------------------------------------
  // State & Persistent Settings
  // ---------------------------------------------------------------------------
  const STORAGE_SETTINGS_KEY = 'gra_web_settings_v1';
  const STORAGE_CACHE_KEY = 'gra_web_word_cache_v1';
  const MAX_CACHE_ENTRIES = 800;

  const DEFAULT_SETTINGS = {
    enabled: true,
    autoplay: true,
    ttsSpeed: 1.0,
    targetLang: 'en',
    hoverDelay: 250,
    theme: 'auto'
  };

  let settings = loadSettings();
  const memoryCache = new Map();
  let persistentCache = loadWordCache();

  // PDF state
  let pdfDoc = null;
  let pdfScale = 1.25;
  let pageObserver = null;
  let renderedPages = new Set();

  // Hover & audio state
  let hoverTimer = null;
  let hideTimer = null;
  let activeWordKey = '';
  let lastAutoplayedWord = '';
  let isHoveringTooltip = false;
  let activeAudio = null;

  const GERMAN_LETTER_REGEX = /[\p{L}\u00DF]/u;

  // Built-in German sample reading passage
  const SAMPLE_HTML = `
    <h1>Eine kleine Reise durch Heidelberg</h1>
    <p>
      Am frühen Morgen lag ein leichter Nebel über dem Neckar. Clara stand auf der alten Brücke
      und betrachtete die historischen Häuser der Altstadt, während die ersten Sonnenstrahlen
      das berühmte Schloss beleuchteten. In ihrer Tasche trug sie ein kleines Notizbuch,
      einen Füller und eine Karte der Umgebung.
    </p>
    <p>
      „Heute möchte ich die Bibliothek der Universität besuchen“, dachte sie und ging langsam
      durch die schmalen Gassen. Unterwegs kaufte sie in einer kleinen Bäckerei eine frische Brezel
      und einen heißen Kaffee. Die Verkäuferin lächelte freundlich und wünschte ihr einen
      wunderschönen Tag.
    </p>
    <h2>Warum das Lesen so effektiv ist</h2>
    <p>
      Wer regelmäßig deutsche Bücher, Zeitungsartikel oder wissenschaftliche Texte liest,
      entwickelt schnell ein natürliches Gefühl für Satzbau, Redewendungen und die richtigen
      Artikel. Bewegen Sie einfach den Mauszeiger über ein beliebiges Wort, um die Übersetzung,
      das Geschlecht (der, die, das) und die Aussprache zu hören.
    </p>
  `;

  // ---------------------------------------------------------------------------
  // DOM Elements
  // ---------------------------------------------------------------------------
  const fileInput = document.getElementById('fileInput');
  const sampleBtn = document.getElementById('sampleBtn');
  const pasteModalBtn = document.getElementById('pasteModalBtn');
  const pasteModal = document.getElementById('pasteModal');
  const closeModalBtn = document.getElementById('closeModalBtn');
  const cancelModalBtn = document.getElementById('cancelModalBtn');
  const pdfUrlInput = document.getElementById('pdfUrlInput');
  const loadUrlBtn = document.getElementById('loadUrlBtn');
  const pasteTextarea = document.getElementById('pasteTextarea');
  const applyTextBtn = document.getElementById('applyTextBtn');

  const pdfControls = document.getElementById('pdfControls');
  const prevPageBtn = document.getElementById('prevPageBtn');
  const nextPageBtn = document.getElementById('nextPageBtn');
  const pageInput = document.getElementById('pageInput');
  const pageCountEl = document.getElementById('pageCount');
  const zoomOutBtn = document.getElementById('zoomOutBtn');
  const zoomInBtn = document.getElementById('zoomInBtn');
  const fitWidthBtn = document.getElementById('fitWidthBtn');
  const zoomLabel = document.getElementById('zoomLabel');

  const assistantEnabledEl = document.getElementById('assistantEnabled');
  const settingsToggleBtn = document.getElementById('settingsToggleBtn');
  const settingsDrawer = document.getElementById('settingsDrawer');
  const autoplayToggleEl = document.getElementById('autoplayToggle');
  const ttsSpeedEl = document.getElementById('ttsSpeed');
  const ttsSpeedVal = document.getElementById('ttsSpeedVal');
  const hoverDelayEl = document.getElementById('hoverDelay');
  const hoverDelayVal = document.getElementById('hoverDelayVal');
  const targetLangEl = document.getElementById('targetLang');
  const themeSelectEl = document.getElementById('themeSelect');
  const exportVocabBtn = document.getElementById('exportVocabBtn');
  const cacheCountEl = document.getElementById('cacheCount');
  const clearCacheBtn = document.getElementById('clearCacheBtn');

  const dropOverlay = document.getElementById('dropOverlay');
  const readerStage = document.getElementById('readerStage');
  const docTitleEl = document.getElementById('docTitle');
  const pdfContainer = document.getElementById('pdfContainer');
  const textDocument = document.getElementById('textDocument');

  const tooltipEl = document.getElementById('wordTooltip');
  const tooltipArticle = document.getElementById('tooltipArticle');
  const tooltipWord = document.getElementById('tooltipWord');
  const tooltipSpeakBtn = document.getElementById('tooltipSpeakBtn');
  const tooltipTranslation = document.getElementById('tooltipTranslation');
  const tooltipMeta = document.getElementById('tooltipMeta');
  const tooltipStatus = document.getElementById('tooltipStatus');

  // ---------------------------------------------------------------------------
  // Initialization
  // ---------------------------------------------------------------------------
  initUI();
  loadSampleDocument();

  // Support opening a PDF via query parameter: ?pdf=https://...
  const urlParams = new URLSearchParams(window.location.search);
  const initialPdfUrl = urlParams.get('pdf');
  if (initialPdfUrl) {
    loadPdfFromUrl(initialPdfUrl);
  }

  function initUI() {
    assistantEnabledEl.checked = settings.enabled;
    autoplayToggleEl.checked = settings.autoplay;
    ttsSpeedEl.value = settings.ttsSpeed;
    ttsSpeedVal.textContent = `${Number(settings.ttsSpeed).toFixed(1)}x`;
    hoverDelayEl.value = settings.hoverDelay;
    hoverDelayVal.textContent = `${settings.hoverDelay} ms`;
    targetLangEl.value = settings.targetLang;
    themeSelectEl.value = settings.theme;
    updateCacheCount();
    applyTheme();

    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

    assistantEnabledEl.addEventListener('change', () => {
      settings.enabled = assistantEnabledEl.checked;
      saveSettings();
      if (!settings.enabled) hideTooltip(true);
    });

    settingsToggleBtn.addEventListener('click', () => {
      const isHidden = settingsDrawer.classList.toggle('hidden');
      settingsToggleBtn.setAttribute('aria-expanded', String(!isHidden));
    });

    autoplayToggleEl.addEventListener('change', () => {
      settings.autoplay = autoplayToggleEl.checked;
      saveSettings();
    });

    ttsSpeedEl.addEventListener('input', () => {
      settings.ttsSpeed = parseFloat(ttsSpeedEl.value);
      ttsSpeedVal.textContent = `${settings.ttsSpeed.toFixed(1)}x`;
      saveSettings();
    });

    hoverDelayEl.addEventListener('input', () => {
      settings.hoverDelay = parseInt(hoverDelayEl.value, 10);
      hoverDelayVal.textContent = `${settings.hoverDelay} ms`;
      saveSettings();
    });

    targetLangEl.addEventListener('change', () => {
      settings.targetLang = targetLangEl.value;
      saveSettings();
    });

    themeSelectEl.addEventListener('change', () => {
      settings.theme = themeSelectEl.value;
      saveSettings();
      applyTheme();
    });

    clearCacheBtn.addEventListener('click', () => {
      memoryCache.clear();
      persistentCache = {};
      localStorage.removeItem(STORAGE_CACHE_KEY);
      updateCacheCount();
    });

    exportVocabBtn.addEventListener('click', exportVocabularyCsv);

    // File & Modal Listeners
    fileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) handleUploadedFile(file);
      fileInput.value = '';
    });

    sampleBtn.addEventListener('click', loadSampleDocument);

    pasteModalBtn.addEventListener('click', () => pasteModal.classList.remove('hidden'));
    closeModalBtn.addEventListener('click', () => pasteModal.classList.add('hidden'));
    cancelModalBtn.addEventListener('click', () => pasteModal.classList.add('hidden'));

    applyTextBtn.addEventListener('click', () => {
      const raw = pasteTextarea.value.trim();
      if (!raw) return;
      renderPlainTextDocument('Pasted German Text', raw);
      pasteModal.classList.add('hidden');
    });

    loadUrlBtn.addEventListener('click', () => {
      const url = pdfUrlInput.value.trim();
      if (!url) return;
      pasteModal.classList.add('hidden');
      loadPdfFromUrl(url);
    });

    // PDF Controls
    prevPageBtn.addEventListener('click', () => scrollToPage(Math.max(1, Number(pageInput.value) - 1)));
    nextPageBtn.addEventListener('click', () => {
      if (!pdfDoc) return;
      scrollToPage(Math.min(pdfDoc.numPages, Number(pageInput.value) + 1));
    });
    pageInput.addEventListener('change', () => {
      if (!pdfDoc) return;
      const target = Math.min(pdfDoc.numPages, Math.max(1, Number(pageInput.value) || 1));
      scrollToPage(target);
    });

    zoomInBtn.addEventListener('click', () => setPdfScale(Math.min(2.5, pdfScale + 0.15)));
    zoomOutBtn.addEventListener('click', () => setPdfScale(Math.max(0.6, pdfScale - 0.15)));
    fitWidthBtn.addEventListener('click', fitPdfToWidth);

    // Drag and Drop support across entire window
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragDepth++;
      dropOverlay.classList.remove('hidden');
    });
    window.addEventListener('dragleave', (e) => {
      e.preventDefault();
      dragDepth--;
      if (dragDepth <= 0) {
        dragDepth = 0;
        dropOverlay.classList.add('hidden');
      }
    });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dragDepth = 0;
      dropOverlay.classList.add('hidden');
      const file = e.dataTransfer?.files?.[0];
      if (file) handleUploadedFile(file);
    });

    // Tooltip interaction
    tooltipEl.addEventListener('mouseenter', () => {
      isHoveringTooltip = true;
      clearTimeout(hideTimer);
    });
    tooltipEl.addEventListener('mouseleave', () => {
      isHoveringTooltip = false;
      scheduleHide();
    });
    tooltipSpeakBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const word = tooltipWord.textContent;
      if (word) playPronunciation(word, true);
    });
  }

  function applyTheme() {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = settings.theme === 'dark' || (settings.theme === 'auto' && prefersDark);
    document.body.classList.toggle('dark', isDark);
  }

  // ---------------------------------------------------------------------------
  // Document Loading (PDF, HTML, TXT/MD, Sample)
  // ---------------------------------------------------------------------------
  function loadSampleDocument() {
    pdfDoc = null;
    pdfControls.classList.add('hidden');
    pdfContainer.classList.add('hidden');
    pdfContainer.innerHTML = '';
    textDocument.classList.remove('hidden');
    textDocument.innerHTML = SAMPLE_HTML;
    docTitleEl.textContent = 'Sample German Story — Hover over any word to translate & hear pronunciation';
  }

  async function handleUploadedFile(file) {
    const name = file.name.toLowerCase();
    hideTooltip(true);

    if (name.endsWith('.pdf') || file.type === 'application/pdf') {
      const buffer = await file.arrayBuffer();
      await loadPdfFromSource({ data: buffer }, file.name);
      return;
    }

    const text = await file.text();
    if (name.endsWith('.html') || name.endsWith('.htm')) {
      renderHtmlDocument(file.name, text);
    } else {
      renderPlainTextDocument(file.name, text);
    }
  }

  function renderPlainTextDocument(title, rawText) {
    pdfDoc = null;
    pdfControls.classList.add('hidden');
    pdfContainer.classList.add('hidden');
    pdfContainer.innerHTML = '';
    textDocument.classList.remove('hidden');

    const paragraphs = rawText
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);

    textDocument.innerHTML = paragraphs
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
      .join('');

    docTitleEl.textContent = title;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderHtmlDocument(title, rawHtml) {
    pdfDoc = null;
    pdfControls.classList.add('hidden');
    pdfContainer.classList.add('hidden');
    pdfContainer.innerHTML = '';
    textDocument.classList.remove('hidden');

    const parser = new DOMParser();
    const doc = parser.parseFromString(rawHtml, 'text/html');
    doc.querySelectorAll('script, style, iframe, object').forEach((el) => el.remove());

    textDocument.innerHTML = doc.body?.innerHTML || escapeHtml(rawHtml);
    docTitleEl.textContent = title;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function loadPdfFromUrl(url) {
    docTitleEl.textContent = `Loading PDF from URL...`;
    try {
      await loadPdfFromSource({ url }, url.split('/').pop() || 'Remote PDF');
    } catch (err) {
      renderPlainTextDocument(
        'Could Not Load Remote PDF',
        `Failed to load "${url}".\n\nMany websites block direct browser cross-origin (CORS) requests to PDF files. Download the PDF to your computer first, then drag and drop it onto this page to read it immediately.`
      );
    }
  }

  async function loadPdfFromSource(source, title) {
    if (!window.pdfjsLib) {
      throw new Error('PDF.js library failed to load. Check internet connection.');
    }

    docTitleEl.textContent = `Opening ${title}...`;
    const loadingTask = pdfjsLib.getDocument(source);
    pdfDoc = await loadingTask.promise;

    textDocument.classList.add('hidden');
    textDocument.innerHTML = '';
    pdfContainer.classList.remove('hidden');
    pdfControls.classList.remove('hidden');

    pageCountEl.textContent = String(pdfDoc.numPages);
    pageInput.max = String(pdfDoc.numPages);
    pageInput.value = '1';
    docTitleEl.textContent = `${title} (${pdfDoc.numPages} pages)`;

    await buildPdfPagePlaceholders();
  }

  async function buildPdfPagePlaceholders() {
    if (!pdfDoc) return;
    pdfContainer.innerHTML = '';
    renderedPages.clear();
    zoomLabel.textContent = `${Math.round(pdfScale * 100)}%`;

    if (pageObserver) {
      pageObserver.disconnect();
    }

    // Create page wrappers sized to each page's viewport
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: pdfScale });

      const wrapper = document.createElement('div');
      wrapper.className = 'pdf-page-wrapper';
      wrapper.dataset.pageNum = String(pageNum);
      wrapper.style.width = `${Math.floor(viewport.width)}px`;
      wrapper.style.height = `${Math.floor(viewport.height)}px`;

      const badge = document.createElement('div');
      badge.className = 'pdf-page-badge';
      badge.textContent = `${pageNum} / ${pdfDoc.numPages}`;
      wrapper.appendChild(badge);

      pdfContainer.appendChild(wrapper);
    }

    // Render pages lazily as they scroll into view
    pageObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const pageNum = Number(entry.target.dataset.pageNum);
            pageInput.value = String(pageNum);
            renderPdfPage(pageNum, entry.target);
          }
        }
      },
      { rootMargin: '400px 0px' }
    );

    document.querySelectorAll('.pdf-page-wrapper').forEach((el) => pageObserver.observe(el));
  }

  async function renderPdfPage(pageNum, wrapper) {
    if (!pdfDoc || renderedPages.has(pageNum)) return;
    renderedPages.add(pageNum);

    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: pdfScale });
    const dpr = window.devicePixelRatio || 1;

    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const textLayerDiv = document.createElement('div');
    textLayerDiv.className = 'textLayer';
    textLayerDiv.style.setProperty('--scale-factor', String(pdfScale));

    wrapper.prepend(textLayerDiv);
    wrapper.prepend(canvas);

    await page.render({ canvasContext: ctx, viewport }).promise;

    const textContent = await page.getTextContent();
    await pdfjsLib.renderTextLayer({
      textContentSource: textContent,
      container: textLayerDiv,
      viewport,
      textDivs: []
    }).promise;
  }

  function setPdfScale(newScale) {
    pdfScale = Number(newScale.toFixed(2));
    buildPdfPagePlaceholders();
  }

  async function fitPdfToWidth() {
    if (!pdfDoc) return;
    const firstPage = await pdfDoc.getPage(1);
    const unscaled = firstPage.getViewport({ scale: 1 });
    const availableWidth = Math.max(320, readerStage.clientWidth - 40);
    setPdfScale(Math.min(2.2, Math.max(0.6, availableWidth / unscaled.width)));
  }

  function scrollToPage(pageNum) {
    const target = document.querySelector(`.pdf-page-wrapper[data-page-num="${pageNum}"]`);
    if (target) {
      pageInput.value = String(pageNum);
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  // ---------------------------------------------------------------------------
  // Hover Word Detection (Zero DOM Mutation & Zero Text Selection)
  // ---------------------------------------------------------------------------
  document.addEventListener(
    'mousemove',
    (event) => {
      if (!settings.enabled || isHoveringTooltip) return;

      // Only detect words inside the reading area
      if (!readerStage.contains(event.target)) {
        clearTimeout(hoverTimer);
        activeWordKey = '';
        scheduleHide();
        return;
      }

      const detected = getWordAtPoint(event.clientX, event.clientY);
      if (!detected) {
        clearTimeout(hoverTimer);
        activeWordKey = '';
        scheduleHide();
        return;
      }

      const wordKey = `${detected.word}:${Math.round(detected.rect.left)}:${Math.round(detected.rect.top)}`;
      if (wordKey === activeWordKey) {
        clearTimeout(hideTimer);
        return;
      }

      activeWordKey = wordKey;
      clearTimeout(hoverTimer);
      clearTimeout(hideTimer);

      hoverTimer = setTimeout(() => {
        processHoveredWord(detected.word, detected.rect);
      }, settings.hoverDelay);
    },
    { passive: true }
  );

  window.addEventListener('scroll', () => hideTooltip(true), { passive: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideTooltip(true);
    if (e.key.toLowerCase() === 'r' && !tooltipEl.classList.contains('hidden')) {
      const word = tooltipWord.textContent;
      if (word) playPronunciation(word, true);
    }
  });

  function getWordAtPoint(x, y) {
    let range = null;

    if (document.caretRangeFromPoint) {
      range = document.caretRangeFromPoint(x, y);
    } else if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(x, y);
      if (pos) {
        range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
        range.collapse(true);
      }
    }

    if (!range || !range.startContainer || range.startContainer.nodeType !== Node.TEXT_NODE) {
      return null;
    }

    const textNode = range.startContainer;
    const text = textNode.textContent || '';
    let offset = range.startOffset;

    if (offset >= text.length) offset = text.length - 1;
    if (offset < 0) return null;

    if (!GERMAN_LETTER_REGEX.test(text[offset])) {
      if (offset > 0 && GERMAN_LETTER_REGEX.test(text[offset - 1])) {
        offset -= 1;
      } else {
        return null;
      }
    }

    let start = offset;
    let end = offset + 1;
    while (start > 0 && GERMAN_LETTER_REGEX.test(text[start - 1])) start--;
    while (end < text.length && GERMAN_LETTER_REGEX.test(text[end])) end++;

    const word = text.slice(start, end);
    if (!word || word.length < 2 || word.length > 45) return null;

    const wordRange = document.createRange();
    wordRange.setStart(textNode, start);
    wordRange.setEnd(textNode, end);
    const rect = wordRange.getBoundingClientRect();

    const tolerance = 4;
    if (
      x < rect.left - tolerance ||
      x > rect.right + tolerance ||
      y < rect.top - tolerance ||
      y > rect.bottom + tolerance
    ) {
      return null;
    }

    return { word, rect };
  }

  // ---------------------------------------------------------------------------
  // Translation, Grammatical Gender (der/die/das), & Caching
  // ---------------------------------------------------------------------------
  async function processHoveredWord(word, wordRect) {
    showLoadingTooltip(word, wordRect);

    if (settings.autoplay && lastAutoplayedWord.toLowerCase() !== word.toLowerCase()) {
      lastAutoplayedWord = word;
      playPronunciation(word, false);
    }

    try {
      const data = await lookupGermanWord(word, settings.targetLang);
      if (!activeWordKey.startsWith(`${word}:`)) return;
      renderTranslation(data, wordRect);
    } catch (err) {
      if (!activeWordKey.startsWith(`${word}:`)) return;
      renderError(word, err.message || 'Translation failed.', wordRect);
    }
  }

  async function lookupGermanWord(rawWord, targetLang) {
    const word = rawWord.trim();
    const cacheKey = `${targetLang}:${word}`;

    if (memoryCache.has(cacheKey)) {
      return memoryCache.get(cacheKey);
    }
    if (persistentCache[cacheKey]) {
      memoryCache.set(cacheKey, persistentCache[cacheKey]);
      return persistentCache[cacheKey];
    }

    const [transResult, wikiResult] = await Promise.allSettled([
      fetchTranslationWithFallback(word, targetLang),
      fetchWiktionaryMetadata(word)
    ]);

    if (transResult.status === 'rejected') {
      throw new Error('Translation unavailable. Check your connection.');
    }

    const primary = transResult.value;
    const wiki = wikiResult.status === 'fulfilled' ? wikiResult.value : null;

    const pos = wiki?.pos || primary.pos || '';
    let article = wiki?.article || '';
    if (!article && (pos.toLowerCase() === 'noun' || /^[A-ZÄÖÜ][a-zäöüß]+$/.test(word))) {
      article = inferArticleFromSuffix(word);
    }

    const lemma =
      wiki?.lemma && wiki.lemma.toLowerCase() !== word.toLowerCase() ? wiki.lemma : '';

    const entry = {
      word,
      translation: primary.translation,
      alternatives: primary.alternatives || [],
      pos,
      article,
      lemma
    };

    saveToWordCache(cacheKey, entry);
    return entry;
  }

  async function fetchTranslationWithFallback(word, targetLang) {
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=de&tl=${encodeURIComponent(
        targetLang
      )}&dt=t&dt=bd&q=${encodeURIComponent(word)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      const translation = Array.isArray(data[0])
        ? data[0].map((seg) => seg[0]).filter(Boolean).join('')
        : '';
      if (!translation) throw new Error('Empty translation');

      let pos = '';
      let alternatives = [];
      if (Array.isArray(data[1]) && data[1].length > 0) {
        pos = data[1][0][0] || '';
        const terms = data[1][0][1];
        if (Array.isArray(terms)) {
          alternatives = terms
            .filter((t) => t.toLowerCase() !== translation.toLowerCase())
            .slice(0, 3);
        }
      }
      return { translation, alternatives, pos };
    } catch {
      // Fallback: MyMemory public translation API
      const fallbackUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
        word
      )}&langpair=de|${encodeURIComponent(targetLang)}`;
      const res = await fetch(fallbackUrl);
      if (!res.ok) throw new Error('Translation service unreachable');
      const json = await res.json();
      const translatedText = json?.responseData?.translatedText;
      if (!translatedText) throw new Error('No translation found');
      return { translation: translatedText, alternatives: [], pos: '' };
    }
  }

  async function fetchWiktionaryMetadata(word) {
    const candidates =
      word[0] === word[0].toUpperCase() ? [word, word.toLowerCase()] : [word];

    for (const candidate of candidates) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);
      try {
        const url = `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(
          candidate
        )}`;
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timeoutId);
        if (!res.ok) continue;

        const json = await res.json();
        const deEntries = json.de;
        if (!Array.isArray(deEntries) || deEntries.length === 0) continue;

        const entry = deEntries[0];
        const pos = (entry.partOfSpeech || '').toLowerCase();
        const rawHtml = entry.definitions?.[0]?.definition || '';

        let article = '';
        if (/masculine gender|gender-m/i.test(rawHtml)) article = 'der';
        else if (/feminine gender|gender-f/i.test(rawHtml)) article = 'die';
        else if (/neuter gender|gender-n/i.test(rawHtml)) article = 'das';

        let lemma = '';
        const lemmaMatch = rawHtml.match(/form-of-definition-link[^>]*>.*?<a[^>]*>([^<]+)<\/a>/i);
        if (lemmaMatch?.[1]) lemma = lemmaMatch[1].trim();

        return { pos, article, lemma };
      } catch {
        clearTimeout(timeoutId);
      }
    }
    return null;
  }

  function inferArticleFromSuffix(word) {
    const lower = word.toLowerCase();
    if (/(ung|heit|keit|schaft|tion|tät|ik|enz|anz|ur)$/.test(lower)) return 'die';
    if (/(chen|lein|ment|um|tum)$/.test(lower)) return 'das';
    if (/(ismus|ling|or)$/.test(lower)) return 'der';
    return '';
  }

  // ---------------------------------------------------------------------------
  // Tooltip UI & Positioning
  // ---------------------------------------------------------------------------
  function showLoadingTooltip(word, wordRect) {
    tooltipArticle.classList.add('hidden');
    tooltipMeta.classList.add('hidden');
    tooltipStatus.classList.add('hidden');
    tooltipWord.textContent = word;
    tooltipTranslation.textContent = 'Translating…';
    positionTooltip(wordRect);
  }

  function renderTranslation(data, wordRect) {
    tooltipWord.textContent = data.word;

    if (data.article) {
      tooltipArticle.textContent = data.article;
      tooltipArticle.className = `article-badge ${data.article}`;
    } else {
      tooltipArticle.className = 'article-badge hidden';
    }

    const altText =
      data.alternatives.length > 0 ? ` · ${data.alternatives.join(', ')}` : '';
    tooltipTranslation.textContent = `${data.translation}${altText}`;

    const metaParts = [];
    if (data.pos) metaParts.push(data.pos);
    if (data.lemma) metaParts.push(`base: ${data.lemma}`);

    if (metaParts.length > 0) {
      tooltipMeta.textContent = metaParts.join(' · ');
      tooltipMeta.classList.remove('hidden');
    } else {
      tooltipMeta.classList.add('hidden');
    }

    tooltipStatus.classList.add('hidden');
    positionTooltip(wordRect);
  }

  function renderError(word, message, wordRect) {
    tooltipWord.textContent = word;
    tooltipArticle.className = 'article-badge hidden';
    tooltipTranslation.textContent = '';
    tooltipMeta.classList.add('hidden');
    tooltipStatus.textContent = message;
    tooltipStatus.classList.remove('hidden');
    positionTooltip(wordRect);
  }

  function positionTooltip(wordRect) {
    tooltipEl.classList.remove('hidden');
    const tipRect = tooltipEl.getBoundingClientRect();
    const gap = 8;

    let left = wordRect.left;
    let top = wordRect.bottom + gap;

    if (top + tipRect.height > window.innerHeight - 10) {
      top = Math.max(10, wordRect.top - tipRect.height - gap);
    }
    if (left + tipRect.width > window.innerWidth - 10) {
      left = Math.max(10, window.innerWidth - tipRect.width - 10);
    }

    tooltipEl.style.left = `${Math.round(left)}px`;
    tooltipEl.style.top = `${Math.round(top)}px`;

    requestAnimationFrame(() => tooltipEl.classList.add('visible'));
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!isHoveringTooltip) hideTooltip(false);
    }, 180);
  }

  function hideTooltip(immediate) {
    clearTimeout(hoverTimer);
    clearTimeout(hideTimer);
    activeWordKey = '';
    lastAutoplayedWord = '';
    tooltipEl.classList.remove('visible');

    if (immediate) {
      tooltipEl.classList.add('hidden');
    } else {
      setTimeout(() => {
        if (!tooltipEl.classList.contains('visible')) {
          tooltipEl.classList.add('hidden');
        }
      }, 150);
    }
  }

  // ---------------------------------------------------------------------------
  // German (de-DE) Audio Pronunciation (Google TTS + Web Speech Fallback)
  // ---------------------------------------------------------------------------
  async function playPronunciation(word, isManualClick) {
    if (activeAudio) {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    const ttsUrls = [
      `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=de-DE&q=${encodeURIComponent(
        word
      )}`,
      `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=de-DE&q=${encodeURIComponent(
        word
      )}`
    ];

    for (const url of ttsUrls) {
      const played = await tryPlayAudioUrl(url);
      if (played) return;
    }

    // Fallback to browser SpeechSynthesis (de-DE)
    if ('speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(word);
      utterance.lang = 'de-DE';
      utterance.rate = settings.ttsSpeed || 1.0;
      const voices = window.speechSynthesis.getVoices();
      const deVoice = voices.find((v) => v.lang.toLowerCase().startsWith('de'));
      if (deVoice) utterance.voice = deVoice;

      tooltipSpeakBtn.classList.add('playing');
      utterance.onend = () => tooltipSpeakBtn.classList.remove('playing');
      utterance.onerror = () => tooltipSpeakBtn.classList.remove('playing');
      window.speechSynthesis.speak(utterance);
      return;
    }

    if (isManualClick) {
      tooltipStatus.textContent = 'Audio unavailable in this browser.';
      tooltipStatus.classList.remove('hidden');
    }
  }

  function tryPlayAudioUrl(url) {
    return new Promise((resolve) => {
      const audio = new Audio();
      audio.src = url;
      audio.playbackRate = settings.ttsSpeed || 1.0;

      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };

      audio.onplaying = () => {
        activeAudio = audio;
        tooltipSpeakBtn.classList.add('playing');
        finish(true);
      };
      audio.onended = () => tooltipSpeakBtn.classList.remove('playing');
      audio.onerror = () => {
        tooltipSpeakBtn.classList.remove('playing');
        finish(false);
      };

      audio.play().catch((err) => {
        tooltipSpeakBtn.classList.remove('playing');
        if (err.name === 'NotAllowedError') {
          tooltipStatus.textContent = 'Click anywhere on page once to enable autoplay.';
          tooltipStatus.classList.remove('hidden');
          finish(true); // Don't cascade fallback on autoplay gesture block
        } else {
          finish(false);
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Storage & Vocabulary CSV Export
  // ---------------------------------------------------------------------------
  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_SETTINGS_KEY) || '{}');
      return { ...DEFAULT_SETTINGS, ...saved };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
  }

  function loadWordCache() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_CACHE_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function saveToWordCache(key, value) {
    memoryCache.set(key, value);
    const keys = Object.keys(persistentCache);
    if (keys.length >= MAX_CACHE_ENTRIES) {
      delete persistentCache[keys[0]];
    }
    persistentCache[key] = value;
    try {
      localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(persistentCache));
    } catch {
      // Ignore storage quota errors
    }
    updateCacheCount();
  }

  function updateCacheCount() {
    cacheCountEl.textContent = String(Object.keys(persistentCache).length);
  }

  function exportVocabularyCsv() {
    const entries = Object.values(persistentCache);
    if (entries.length === 0) return;

    const header = 'Article,German Word,Translation,Part of Speech,Base Lemma\n';
    const rows = entries
      .map((e) =>
        [e.article, e.word, e.translation, e.pos, e.lemma]
          .map((field) => `"${String(field || '').replace(/"/g, '""')}"`)
          .join(',')
      )
      .join('\n');

    const blob = new Blob(['\uFEFF' + header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'german-vocabulary-export.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
})();
