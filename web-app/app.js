(function () {
  'use strict';

  const PLATES = window.PLATES_DATA || [];
  const PLATES_BY_ID = Object.fromEntries(PLATES.map(p => [p.id, p]));
  const CONFUSABLE_GROUPS = window.CONFUSABLE_GROUPS || [];
  const STORAGE_KEY = 'driver_color_vision_trainer_v1';

  const CATEGORY_LABELS = {
    number: '数字图',
    shape: '几何图形',
    animal: '动物与物品',
    color: '单色图'
  };

  const DIFFICULTY_LABELS = {
    easy: '简单',
    medium: '中等',
    hard: '困难易混'
  };

  const FILTERS = [
    { id: 'none', label: '原图' },
    { id: 'filter-rg-split', label: '红绿分离' },
    { id: 'filter-gr-boost', label: '绿红反差' },
    { id: 'filter-high-reveal', label: '高对比显影' }
  ];

  // ==================== Persistent State ====================
  function normalizeFavorites(rawFavs) {
    if (!Array.isArray(rawFavs)) return [];
    const seen = new Set();
    const out = [];
    for (const id of rawFavs) {
      if (PLATES_BY_ID[id] && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          status: parsed.status || {},       // plateId -> 'mastered' | 'fuzzy' | 'mistake'
          notes: parsed.notes || {},         // plateId -> string
          favorites: normalizeFavorites(parsed.favorites),
          stats: parsed.stats || { reviewedToday: 0, lastDate: todayStr(), examsTaken: 0, bestScore: 0 }
        };
      }
    } catch (_) {}
    return {
      status: {},
      notes: {},
      favorites: [],
      stats: { reviewedToday: 0, lastDate: todayStr(), examsTaken: 0, bestScore: 0 }
    };
  }

  function isFavorite(plateId) {
    return appState.favorites.includes(plateId);
  }

  function getFavoritePlates() {
    return appState.favorites.map(id => PLATES_BY_ID[id]).filter(Boolean);
  }

  function toggleFavorite(plateId, silent) {
    const idx = appState.favorites.indexOf(plateId);
    let added = false;
    if (idx >= 0) {
      appState.favorites.splice(idx, 1);
      if (!silent) showToast('已移出收藏夹');
    } else {
      appState.favorites.push(plateId);
      added = true;
      if (!silent) showToast(`已收藏（排在第 ${appState.favorites.length} 位）`);
    }
    saveState();
    return added;
  }

  function moveFavorite(fromIdx, toIdx) {
    const len = appState.favorites.length;
    if (fromIdx < 0 || fromIdx >= len || toIdx < 0 || toIdx >= len || fromIdx === toIdx) return false;
    const [moved] = appState.favorites.splice(fromIdx, 1);
    appState.favorites.splice(toIdx, 0, moved);
    saveState();
    return true;
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  let appState = loadState();
  if (appState.stats.lastDate !== todayStr()) {
    appState.stats.reviewedToday = 0;
    appState.stats.lastDate = todayStr();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } catch (_) {}
    updateGlobalCounters();
  }

  function recordReview() {
    if (appState.stats.lastDate !== todayStr()) {
      appState.stats.reviewedToday = 0;
      appState.stats.lastDate = todayStr();
    }
    appState.stats.reviewedToday += 1;
  }

  // ==================== Utilities ====================
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2200);
  }

  // Silently preload upcoming plate images so switching cards feels instant
  const preloadedSet = new Set();
  function preloadPlates(list, startIndex, count) {
    if (!Array.isArray(list)) return;
    const end = Math.min(list.length, startIndex + (count || 3));
    for (let i = startIndex; i < end; i++) {
      const p = list[i];
      if (p && p.image && !preloadedSet.has(p.image)) {
        preloadedSet.add(p.image);
        const img = new Image();
        img.decoding = 'async';
        img.src = p.image;
      }
    }
  }

  // Auto-retry failed image loads (helps on slow or flaky mobile networks)
  function attachImgRetry(container) {
    if (!container) return;
    container.querySelectorAll('img.plate-img').forEach(img => {
      const baseSrc = img.getAttribute('src');
      if (!baseSrc) return;
      let attempts = 0;
      const delays = [600, 1500, 3000];

      const retryLoad = () => {
        const frame = img.closest('.plate-frame');
        if (frame) {
          const tip = frame.querySelector('.img-retry-tip');
          if (tip) tip.remove();
        }
        img.src = `${baseSrc}${baseSrc.includes('?') ? '&' : '?'}r=${Date.now()}`;
      };

      img.addEventListener('error', () => {
        if (attempts < delays.length) {
          const wait = delays[attempts++];
          setTimeout(retryLoad, wait);
        } else {
          const frame = img.closest('.plate-frame');
          if (frame && !frame.querySelector('.img-retry-tip')) {
            const tip = document.createElement('div');
            tip.className = 'img-retry-tip';
            tip.textContent = '网络抖动加载失败\n点此重新加载';
            tip.addEventListener('click', e => {
              e.stopPropagation();
              attempts = 0;
              retryLoad();
            });
            frame.appendChild(tip);
          }
        }
      });
    });
  }

  function editionBadgesHtml(plate) {
    const parts = [];
    if (plate.editionGroup === 'both') {
      parts.push('<span class="badge badge-both">★ 五/六版共有</span>');
    }
    plate.sourcePages.forEach(pg => {
      parts.push(`<span class="badge">${escapeHtml(pg)}</span>`);
    });
    if (plate.difficulty === 'hard') {
      parts.push('<span class="badge badge-hard">⚡ 易混困难</span>');
    }
    const st = appState.status[plate.id];
    if (st === 'mastered') {
      parts.push('<span class="badge badge-ok">✓ 已熟记</span>');
    } else if (st === 'mistake') {
      parts.push('<span class="badge badge-mistake">✗ 错题</span>');
    }
    return parts.join('');
  }

  function filterBarHtml(currentFilter) {
    return `
      <div class="filter-bar">
        <span class="filter-label">色弱显影:</span>
        ${FILTERS.map(f => `
          <button type="button" class="filter-btn ${currentFilter === f.id ? 'active' : ''}" data-filter-id="${f.id}">
            ${f.label}
          </button>
        `).join('')}
      </div>
    `;
  }

  function updateGlobalCounters() {
    const masteredCount = PLATES.filter(p => appState.status[p.id] === 'mastered').length;
    const mistakeCount = PLATES.filter(p => appState.status[p.id] === 'mistake').length;
    const favCount = appState.favorites.length;
    const headerEl = document.getElementById('headerMasteredText');
    if (headerEl) headerEl.textContent = `已熟记 ${masteredCount}/${PLATES.length}`;
    const dm = document.getElementById('deckMistakeCount');
    if (dm) dm.textContent = String(mistakeCount);
    const qm = document.getElementById('quizMistakeCount');
    if (qm) qm.textContent = String(mistakeCount);
    const df = document.getElementById('deckFavCount');
    if (df) df.textContent = String(favCount);
    const qf = document.getElementById('quizFavCount');
    if (qf) qf.textContent = String(favCount);
    const gf = document.getElementById('galleryFavCount');
    if (gf) gf.textContent = String(favCount);
  }

  // ==================== Navigation ====================
  let activeTab = 'flashcard';

  function switchTab(tabName) {
    if (activeTab === 'quiz' && tabName !== 'quiz') {
      stopQuizTimer();
    }
    activeTab = tabName;
    document.querySelectorAll('.tab-panel').forEach(p => {
      p.classList.toggle('active', p.id === `tab-${tabName}`);
    });
    document.querySelectorAll('[data-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    if (tabName === 'gallery') renderGallery();
    if (tabName === 'traps') renderTrapsAndStats();
    if (tabName === 'flashcard') renderFlashcard();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.getElementById('headerProgressPill').addEventListener('click', () => switchTab('traps'));

  // ==================== TAB 1: FLASHCARD MODE ====================
  let flashDeck = 'smart';
  let flashShuffle = true;
  let flashQueue = [];
  let flashIndex = 0;
  let flashRevealed = false;
  let flashFilter = 'none';

  function buildFlashQueue() {
    let list = [];
    if (flashDeck === 'smart') {
      // Priority: mistakes -> fuzzy -> unreviewed (shared first, then hard, then rest) -> mastered
      const mistakes = PLATES.filter(p => appState.status[p.id] === 'mistake');
      const fuzzy = PLATES.filter(p => appState.status[p.id] === 'fuzzy');
      const unseen = PLATES.filter(p => !appState.status[p.id]);
      const unseenShared = unseen.filter(p => p.editionGroup === 'both');
      const unseenRest = unseen.filter(p => p.editionGroup !== 'both');
      const mastered = PLATES.filter(p => appState.status[p.id] === 'mastered');
      list = [
        ...(flashShuffle ? shuffle(mistakes) : mistakes),
        ...(flashShuffle ? shuffle(fuzzy) : fuzzy),
        ...(flashShuffle ? shuffle(unseenShared) : unseenShared),
        ...(flashShuffle ? shuffle(unseenRest) : unseenRest)
      ];
      if (list.length === 0) {
        list = flashShuffle ? shuffle(mastered) : mastered;
      }
    } else {
      if (flashDeck === 'all') list = PLATES.slice();
      else if (flashDeck === 'favorites') list = getFavoritePlates();
      else if (flashDeck === 'both') list = PLATES.filter(p => p.editionGroup === 'both');
      else if (flashDeck === 'mistakes') list = PLATES.filter(p => appState.status[p.id] === 'mistake');
      else if (flashDeck === 'hard') list = PLATES.filter(p => p.difficulty === 'hard');
      else list = PLATES.filter(p => p.category === flashDeck);
      if (flashShuffle) list = shuffle(list);
    }
    flashQueue = list;
    flashIndex = 0;
    flashRevealed = false;
    flashFilter = 'none';
  }

  function renderFlashcard() {
    const stage = document.getElementById('flashcardStage');
    const infoEl = document.getElementById('flashQueueInfo');

    if (!flashQueue.length) {
      infoEl.textContent = '0 / 0';
      const emptyMsg = flashDeck === 'mistakes'
        ? '太棒了，你的错题本目前是空的！去刷一下“智能待背”或“模拟体检”吧。'
        : flashDeck === 'favorites'
          ? '收藏夹还是空的！在闪卡、图谱背诵或模拟测试中点击“☆ 收藏”，还可以在图谱背诵→收藏夹里自由拖拽调整背诵顺序。'
          : '请切换其他分组继续背诵。';
      stage.innerHTML = `
        <div class="empty-state">
          <h3>当前分组暂无图谱</h3>
          <p class="small">${emptyMsg}</p>
          <button class="btn-primary" id="emptyBackToSmartBtn">切换到智能待背</button>
        </div>
      `;
      const btn = document.getElementById('emptyBackToSmartBtn');
      if (btn) {
        btn.addEventListener('click', () => {
          selectFlashDeck('smart');
        });
      }
      return;
    }

    if (flashIndex >= flashQueue.length) {
      infoEl.textContent = `已完成 ${flashQueue.length} 张`;
      stage.innerHTML = `
        <div class="empty-state">
          <h3>🎉 本轮闪卡背诵完成！</h3>
          <p class="small">共复习 ${flashQueue.length} 张图谱，今日累计已练 ${appState.stats.reviewedToday} 次。</p>
          <div class="result-actions" style="margin-top:16px; justify-content:center;">
            <button class="btn-primary" id="restartFlashBtn">再来一轮</button>
            <button class="btn-outline" id="goQuizFromFlashBtn">去模拟体检检验</button>
          </div>
        </div>
      `;
      document.getElementById('restartFlashBtn').addEventListener('click', () => {
        buildFlashQueue();
        renderFlashcard();
      });
      document.getElementById('goQuizFromFlashBtn').addEventListener('click', () => switchTab('quiz'));
      return;
    }

    const plate = flashQueue[flashIndex];
    const personalNote = appState.notes[plate.id] || '';
    const faved = isFavorite(plate.id);
    infoEl.textContent = `第 ${flashIndex + 1} / ${flashQueue.length} 张 · ${CATEGORY_LABELS[plate.category]}`;

    stage.innerHTML = `
      <div class="flash-card" id="activeFlashCard">
        <div class="flash-card-top">
          <div class="badge-row">
            ${editionBadgesHtml(plate)}
          </div>
          <button type="button" class="fav-btn ${faved ? 'active' : ''}" id="flashFavBtn" title="收藏/取消收藏">
            ${faved ? '★ 已收藏' : '☆ 收藏'}
          </button>
        </div>

        <div class="plate-frame flash-img-wrap" id="flashImgTap" title="点击显示/隐藏答案">
          <img class="plate-img ${flashFilter !== 'none' ? flashFilter : ''}" src="${plate.image}" alt="色弱测试图谱" draggable="false" />
          <div class="corner-mask ${flashRevealed ? 'revealed-badge' : ''}">
            ${flashRevealed ? `答案：${escapeHtml(plate.answer)}` : '答案已遮挡'}
          </div>
        </div>

        ${!flashRevealed ? `
          <div class="reveal-btn-wrap">
            <button class="btn-primary btn-lg full-width" id="revealFlashBtn">点击看答案与记忆特征</button>
          </div>
          <div class="flash-nav-footer">
            <button class="btn-outline" id="prevFlashBtn" ${flashIndex === 0 ? 'disabled' : ''}>← 上一张</button>
            <button class="btn-outline" id="nextFlashBtn">跳过 →</button>
          </div>
        ` : `
          <div class="answer-panel">
            <div class="answer-hero">
              <div>
                <div class="muted small">标准答案</div>
                <div class="answer-value">${escapeHtml(plate.answer)}</div>
              </div>
              <button class="btn-outline" id="toggleHideAgainBtn">重新遮挡</button>
            </div>

            ${filterBarHtml(flashFilter)}

            <div class="cue-box">
              <strong>记忆特征：</strong>${escapeHtml(plate.cue)}
            </div>

            <div class="note-editor">
              <div class="note-input-row">
                <input type="text" class="note-input" id="flashNoteInput" value="${escapeHtml(personalNote)}" placeholder="写下你自己的记忆口诀（如：一团绿点像鸭子）..." />
                <button class="btn-sm" id="saveFlashNoteBtn">保存</button>
              </div>
            </div>

            <div class="rate-grid">
              <button class="rate-btn again" data-rate="mistake">
                <span class="r-main">✗ 没记住</span>
                <span class="r-sub">加错题 · 稍后重现</span>
              </button>
              <button class="rate-btn fuzzy" data-rate="fuzzy">
                <span class="r-main">? 有点懵</span>
                <span class="r-sub">稍后再次巩固</span>
              </button>
              <button class="rate-btn good" data-rate="mastered">
                <span class="r-main">✓ 秒答熟记</span>
                <span class="r-sub">标记已掌握</span>
              </button>
            </div>
          </div>
        `}
      </div>
      <div class="kbd-hint">快捷键：空格键翻面 · 1 没记住 · 2 有点懵 · 3 秒答熟记 · 左右方向键切换</div>
    `;

    // Bind events
    document.getElementById('flashFavBtn').addEventListener('click', () => {
      toggleFavorite(plate.id);
      if (flashDeck === 'favorites' && !isFavorite(plate.id)) {
        flashQueue.splice(flashIndex, 1);
        if (flashIndex >= flashQueue.length) flashIndex = Math.max(0, flashQueue.length - 1);
        flashRevealed = false;
        flashFilter = 'none';
      }
      renderFlashcard();
    });

    document.getElementById('flashImgTap').addEventListener('click', () => {
      flashRevealed = !flashRevealed;
      if (!flashRevealed) flashFilter = 'none';
      renderFlashcard();
    });

    if (!flashRevealed) {
      document.getElementById('revealFlashBtn').addEventListener('click', () => {
        flashRevealed = true;
        renderFlashcard();
      });
      document.getElementById('prevFlashBtn').addEventListener('click', () => {
        if (flashIndex > 0) {
          flashIndex--;
          flashRevealed = false;
          flashFilter = 'none';
          renderFlashcard();
        }
      });
      document.getElementById('nextFlashBtn').addEventListener('click', () => {
        flashIndex++;
        flashRevealed = false;
        flashFilter = 'none';
        renderFlashcard();
      });
    } else {
      document.getElementById('toggleHideAgainBtn').addEventListener('click', () => {
        flashRevealed = false;
        flashFilter = 'none';
        renderFlashcard();
      });

      stage.querySelectorAll('[data-filter-id]').forEach(btn => {
        btn.addEventListener('click', () => {
          flashFilter = btn.dataset.filterId;
          renderFlashcard();
        });
      });

      const saveNote = () => {
        const val = document.getElementById('flashNoteInput').value.trim();
        if (val) appState.notes[plate.id] = val;
        else delete appState.notes[plate.id];
        saveState();
        showToast('已保存你的专属记忆口诀');
      };
      document.getElementById('saveFlashNoteBtn').addEventListener('click', saveNote);
      document.getElementById('flashNoteInput').addEventListener('keydown', e => {
        if (e.key === 'Enter') saveNote();
      });

      stage.querySelectorAll('[data-rate]').forEach(btn => {
        btn.addEventListener('click', () => rateCurrentFlashcard(btn.dataset.rate));
      });
    }

    bindSwipe(document.getElementById('activeFlashCard'), () => {
      // swipe left -> next
      if (flashIndex < flashQueue.length) {
        flashIndex++;
        flashRevealed = false;
        flashFilter = 'none';
        renderFlashcard();
      }
    }, () => {
      // swipe right -> prev
      if (flashIndex > 0) {
        flashIndex--;
        flashRevealed = false;
        flashFilter = 'none';
        renderFlashcard();
      }
    });

    attachImgRetry(stage);
    preloadPlates(flashQueue, flashIndex + 1, 3);
  }

  function rateCurrentFlashcard(rating) {
    const plate = flashQueue[flashIndex];
    if (!plate) return;
    appState.status[plate.id] = rating;
    recordReview();
    saveState();

    // Spaced repetition re-insertion inside current session
    if (rating === 'mistake') {
      const insertAt = Math.min(flashIndex + 4, flashQueue.length);
      flashQueue.splice(insertAt, 0, plate);
      showToast('已加入错题本，3 张后会再次考你');
    } else if (rating === 'fuzzy') {
      const insertAt = Math.min(flashIndex + 9, flashQueue.length);
      flashQueue.splice(insertAt, 0, plate);
      showToast('稍后会再次复现强化');
    }

    flashIndex++;
    flashRevealed = false;
    flashFilter = 'none';
    renderFlashcard();
  }

  function selectFlashDeck(deck) {
    flashDeck = deck;
    document.querySelectorAll('#flashDeckChips .chip').forEach(c => {
      c.classList.toggle('active', c.dataset.deck === deck);
    });
    buildFlashQueue();
    renderFlashcard();
  }

  document.querySelectorAll('#flashDeckChips .chip').forEach(chip => {
    chip.addEventListener('click', () => selectFlashDeck(chip.dataset.deck));
  });

  document.getElementById('flashShuffleToggle').addEventListener('change', e => {
    flashShuffle = e.target.checked;
    buildFlashQueue();
    renderFlashcard();
  });

  // ==================== TAB 2: MOCK EXAM / QUIZ ====================
  const quizConfig = {
    scope: 'all',
    mode: 'choice',
    count: 10,
    timerSec: 0
  };

  let quizSession = null;
  let quizTimerId = null;

  function stopQuizTimer() {
    if (quizTimerId) {
      clearInterval(quizTimerId);
      quizTimerId = null;
    }
  }

  function bindPillGroup(containerId, key, parseIntVal) {
    const el = document.getElementById(containerId);
    el.querySelectorAll('[data-value]').forEach(btn => {
      btn.addEventListener('click', () => {
        el.querySelectorAll('[data-value]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        quizConfig[key] = parseIntVal ? parseInt(btn.dataset.value, 10) : btn.dataset.value;
      });
    });
  }

  bindPillGroup('quizScopeGroup', 'scope', false);
  bindPillGroup('quizModeGroup', 'mode', false);
  bindPillGroup('quizCountGroup', 'count', true);
  bindPillGroup('quizTimerGroup', 'timerSec', true);

  function getScopedPlates(scope) {
    if (scope === 'both') return PLATES.filter(p => p.editionGroup === 'both');
    if (scope === 'v6') return PLATES.filter(p => p.editionGroup === 'v6' || p.editionGroup === 'both');
    if (scope === 'v5') return PLATES.filter(p => p.editionGroup === 'v5' || p.editionGroup === 'both');
    if (scope === 'hard') return PLATES.filter(p => p.difficulty === 'hard');
    if (scope === 'favorites') return getFavoritePlates();
    if (scope === 'mistakes') return PLATES.filter(p => appState.status[p.id] === 'mistake');
    return PLATES.slice();
  }

  function getAnswerPattern(plate) {
    const a = plate.answer;
    if (plate.category === 'number') {
      if (/^\d{3}\/\d{3}$/.test(a)) return 'num_3slash3';
      if (/^\d\/\d$/.test(a)) return 'num_1slash1';
      return `num_${a.length}d`;
    }
    if (plate.category === 'shape') {
      return `shape_${a.split('/').length}`;
    }
    if (plate.category === 'animal') {
      if (a.includes('/')) return 'animal_slash';
      const objects = new Set(['壶', '眼镜', '杯', '伞']);
      return objects.has(a) ? 'object_plain' : 'animal_plain';
    }
    return plate.category;
  }

  function sharedCharCount(a, b) {
    const setB = new Set(b.split(''));
    let n = 0;
    for (const ch of new Set(a.split(''))) {
      if (setB.has(ch)) n++;
    }
    return n;
  }

  function buildChoiceOptions(targetPlate) {
    const ans = targetPlate.answer;
    const pat = getAnswerPattern(targetPlate);
    const chosen = [];
    const seen = new Set([ans]);

    // Avoid pairing near-synonyms like 鱼 and 金鱼 as wrong options for each other
    const forbidden = new Set();
    if (ans === '鱼') forbidden.add('金鱼');
    if (ans === '金鱼') forbidden.add('鱼');

    const addFrom = (arr, limit) => {
      for (const item of arr) {
        if (chosen.length >= (limit || 3)) break;
        if (!item || seen.has(item) || forbidden.has(item)) continue;
        seen.add(item);
        chosen.push(item);
      }
    };

    const samePatternReal = Array.from(new Set(
      PLATES.filter(p => getAnswerPattern(p) === pat && p.answer !== ans).map(p => p.answer)
    ));

    if (pat === 'num_3slash3') {
      // Always keep the other real 6-digit slash plate + deceptive 6-digit slash lookalikes
      addFrom(shuffle(samePatternReal), 1);
      const synthetic33 = [
        '869/022', '896/025', '890/028', '899/028',
        '629/982', '681/929', '691/928', '621/986'
      ];
      // Prioritize lookalikes sharing the same leading digit for maximum deception
      const sameLead = shuffle(synthetic33.filter(s => s[0] === ans[0]));
      const otherLead = shuffle(synthetic33.filter(s => s[0] !== ans[0]));
      addFrom(sameLead, 3);
      addFrom(otherLead, 3);
    } else if (pat === 'num_1slash1') {
      const [l, r] = ans.split('/');
      const rev = `${r}/${l}`;
      const synth11 = [rev, '6/9', '8/5', '9/0', '2/6', '5/6', '0/6', '8/3'];
      const priority = shuffle(samePatternReal.filter(s => sharedCharCount(s, ans) >= 2));
      addFrom(priority, 2);
      addFrom(shuffle(samePatternReal), 2);
      addFrom(shuffle(synth11), 3);
      addFrom(shuffle(samePatternReal), 3);
    } else if (pat === 'num_1d') {
      addFrom(shuffle(['6', '8', '0', '5', '3', '2']), 3);
    } else if (pat === 'num_2d') {
      const rev = ans.split('').reverse().join('');
      const tier1 = shuffle(samePatternReal.filter(s => s === rev || sharedCharCount(s, ans) >= 1));
      addFrom(tier1, 3);
      addFrom(shuffle(samePatternReal), 3);
    } else if (pat === 'num_3d') {
      // Prioritize 3-digit numbers sharing the exact same middle digit or >=2 digits
      const sameMid = shuffle(samePatternReal.filter(s => s[1] === ans[1]));
      const closeDigits = shuffle(samePatternReal.filter(s => s[1] !== ans[1] && sharedCharCount(s, ans) >= 2));
      addFrom(sameMid, 2);
      addFrom(closeDigits, 3);
      addFrom(shuffle(samePatternReal), 3);
    } else if (pat === 'num_4d') {
      addFrom(shuffle(samePatternReal), 3);
    } else if (pat === 'shape_3') {
      addFrom(shuffle(['○/△/○', '△/□/△', '□/○/□', '△/○/□', '○/□/○']), 3);
    } else if (pat === 'shape_2') {
      const rev = ans.split('/').reverse().join('/');
      if (samePatternReal.includes(rev)) addFrom([rev], 1);
      const shareOne = shuffle(samePatternReal.filter(s => sharedCharCount(s, ans) >= 2));
      addFrom(shareOne, 3);
      addFrom(shuffle(samePatternReal), 3);
    } else if (pat === 'shape_1') {
      addFrom(shuffle(samePatternReal), 2);
      addFrom(shuffle(['△', '□', '◇', '☆', '○', '两颗星星']), 3);
    } else if (pat === 'animal_slash') {
      addFrom(shuffle(['△/剪刀', '□/剪刀', '○/雨伞', '○/茶壶', '☆/剪刀']), 3);
    } else if (pat === 'object_plain') {
      addFrom(shuffle(samePatternReal), 3);
      addFrom(shuffle(['剪刀', '钟表']), 3);
    } else if (pat === 'animal_plain') {
      // Prioritize plates in the exact same confusableGroup (e.g., 牛↔羊, 鱼↔鹅, 鸽子↔狗)
      if (targetPlate.confusableGroup) {
        const groupPeers = shuffle(
          PLATES
            .filter(p => p.confusableGroup === targetPlate.confusableGroup && p.answer !== ans)
            .map(p => p.answer)
        );
        addFrom(groupPeers, 2);
      }
      addFrom(shuffle(samePatternReal), 3);
    } else if (pat === 'color') {
      const pairs = {
        '单色图-红色': ['单色图-绿色', '单色图-黄色'],
        '单色图-绿色': ['单色图-红色', '单色图-黄色'],
        '单色图-蓝色': ['单色图-紫色', '单色图-绿色'],
        '单色图-紫色': ['单色图-蓝色', '单色图-红色'],
        '单色图-黄色': ['单色图-绿色', '单色图-红色']
      };
      addFrom(shuffle(pairs[ans] || []), 2);
      addFrom(shuffle(samePatternReal), 3);
    } else {
      addFrom(shuffle(samePatternReal), 3);
    }

    // Final safety fallback if ever short of 3
    if (chosen.length < 3) {
      const fallback = shuffle(PLATES.filter(p => p.category === targetPlate.category).map(p => p.answer));
      addFrom(fallback, 3);
    }

    return shuffle([ans, ...chosen.slice(0, 3)]);
  }

  function startQuiz(customList) {
    stopQuizTimer();
    let pool = customList ? customList.slice() : getScopedPlates(quizConfig.scope);
    if (!pool.length) {
      const msg = quizConfig.scope === 'mistakes'
        ? '错题本为空，请先选择其他题库'
        : quizConfig.scope === 'favorites'
          ? '收藏夹为空，请先收藏几张图谱'
          : '当前范围暂无题目';
      showToast(msg);
      return;
    }
    pool = shuffle(pool);
    const total = Math.min(quizConfig.count, pool.length);
    const questions = pool.slice(0, total);

    quizSession = {
      mode: quizConfig.mode,
      timerSec: quizConfig.timerSec,
      questions,
      index: 0,
      correctCount: 0,
      missed: [],
      timesMs: [],
      answered: false,
      oralRevealed: false,
      selectedOption: null,
      timedOut: false,
      questionStartAt: 0,
      options: []
    };

    document.getElementById('quizSetupView').classList.add('hidden');
    document.getElementById('quizResultView').classList.add('hidden');
    document.getElementById('quizRunView').classList.remove('hidden');
    loadQuizQuestion();
  }

  document.getElementById('startQuizBtn').addEventListener('click', () => startQuiz());

  function loadQuizQuestion() {
    stopQuizTimer();
    const s = quizSession;
    if (s.index >= s.questions.length) {
      finishQuiz();
      return;
    }
    const plate = s.questions[s.index];
    s.answered = false;
    s.oralRevealed = false;
    s.selectedOption = null;
    s.timedOut = false;
    s.questionStartAt = Date.now();
    s.options = s.mode === 'choice' ? buildChoiceOptions(plate) : [];
    renderQuizRun();

    if (s.timerSec > 0) {
      const limitMs = s.timerSec * 1000;
      quizTimerId = setInterval(() => {
        const elapsed = Date.now() - s.questionStartAt;
        const leftMs = Math.max(0, limitMs - elapsed);
        const pct = (leftMs / limitMs) * 100;
        const fill = document.getElementById('quizTimerFill');
        const label = document.getElementById('quizTimerLabel');
        if (fill) {
          fill.style.width = `${pct}%`;
          fill.classList.toggle('urgent', leftMs < 1500);
        }
        if (label) {
          label.textContent = `剩余 ${(leftMs / 1000).toFixed(1)}s`;
        }
        if (leftMs <= 0) {
          stopQuizTimer();
          handleQuizTimeout();
        }
      }, 60);
    }
  }

  function handleQuizTimeout() {
    const s = quizSession;
    if (!s || s.answered) return;
    s.timedOut = true;
    if (s.mode === 'choice') {
      submitQuizAnswer(false, null, true);
    } else {
      s.oralRevealed = true;
      renderQuizRun();
    }
  }

  function submitQuizAnswer(isCorrect, chosenVal, isTimeout) {
    const s = quizSession;
    if (!s || s.answered) return;
    stopQuizTimer();
    s.answered = true;
    s.selectedOption = chosenVal;
    const elapsed = Date.now() - s.questionStartAt;
    s.timesMs.push(elapsed);

    const plate = s.questions[s.index];
    recordReview();

    if (isCorrect) {
      s.correctCount++;
      if (appState.status[plate.id] !== 'mastered') {
        // Auto-promote if answered quickly and correctly
        if (appState.status[plate.id] === 'mistake') {
          appState.status[plate.id] = 'fuzzy';
        }
      }
    } else {
      s.missed.push({ plate, chosen: isTimeout ? '超时未答' : (chosenVal || '自评答错') });
      appState.status[plate.id] = 'mistake';
    }
    saveState();
    renderQuizRun();
  }

  function renderQuizRun() {
    const s = quizSession;
    const plate = s.questions[s.index];
    const runEl = document.getElementById('quizRunView');
    const isCorrectSelected = s.answered && !s.timedOut && (
      s.mode === 'choice' ? s.selectedOption === plate.answer : !s.missed.some(m => m.plate.id === plate.id)
    );

    runEl.innerHTML = `
      <div class="quiz-run-card">
        <div class="quiz-header-bar">
          <span>第 ${s.index + 1} / ${s.questions.length} 题 · ${CATEGORY_LABELS[plate.category]}</span>
          <span id="quizTimerLabel">${s.timerSec > 0 ? `限时 ${s.timerSec}s` : `已答对 ${s.correctCount}`}</span>
          <button class="btn-outline" id="abortQuizBtn" style="padding:5px 10px; font-size:0.78rem;">退出</button>
        </div>

        ${s.timerSec > 0 ? `
          <div class="timer-track">
            <div class="timer-fill" id="quizTimerFill" style="width:${s.answered ? '0%' : '100%'}"></div>
          </div>
        ` : ''}

        <div class="plate-frame">
          <img class="plate-img" src="${plate.image}" alt="体检测试图谱" draggable="false" />
          <div class="corner-mask ${s.answered || s.oralRevealed ? 'revealed-badge' : ''}">
            ${s.answered || s.oralRevealed ? `答案：${escapeHtml(plate.answer)}` : '答案已遮挡'}
          </div>
        </div>

        ${s.mode === 'choice' ? `
          <div class="options-grid">
            ${s.options.map(opt => {
              let cls = 'option-btn';
              let icon = '';
              if (s.answered) {
                if (opt === plate.answer) { cls += ' correct'; icon = '✓ '; }
                else if (opt === s.selectedOption) { cls += ' wrong'; icon = '✗ '; }
              }
              return `<button class="${cls}" data-opt="${escapeHtml(opt)}" ${s.answered ? 'disabled' : ''}>${icon}${escapeHtml(opt)}</button>`;
            }).join('')}
          </div>
        ` : `
          ${!s.oralRevealed ? `
            <div style="margin-top:14px;">
              <button class="btn-primary btn-lg full-width" id="oralRevealBtn">我已说出答案 · 核对结果</button>
            </div>
          ` : !s.answered ? `
            <div class="answer-panel" style="margin-top:12px;">
              ${s.timedOut ? '<div class="badge badge-mistake" style="margin-bottom:6px;">⏱ 时间到！请如实自评</div>' : ''}
              <div class="muted small">标准答案</div>
              <div class="answer-value">${escapeHtml(plate.answer)}</div>
              <div class="cue-box"><strong>记忆特征：</strong>${escapeHtml(plate.cue)}</div>
              <div class="oral-actions">
                <button class="rate-btn again" id="oralWrongBtn"><span class="r-main">✗ 答错了 / 没认出</span><span class="r-sub">自动加入错题本</span></button>
                <button class="rate-btn good" id="oralRightBtn"><span class="r-main">✓ 秒答正确</span><span class="r-sub">记为通过</span></button>
              </div>
            </div>
          ` : ''}
        `}

        ${s.answered ? `
          <div class="quiz-feedback ${isCorrectSelected ? 'ok' : 'bad'}">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
              <div>
                <strong>${isCorrectSelected ? '✓ 回答正确！' : (s.timedOut ? '⏱ 超时！' : '✗ 答错了，已自动加入错题本')}</strong>
                <span> 标准答案：<strong>${escapeHtml(plate.answer)}</strong>（${plate.sourcePages.join(' / ')}）</span>
              </div>
              <button type="button" class="fav-btn ${isFavorite(plate.id) ? 'active' : ''}" id="quizFavBtn">
                ${isFavorite(plate.id) ? '★ 已收藏' : '☆ 收藏'}
              </button>
            </div>
            <div style="margin-top:5px;">💡 ${escapeHtml(plate.cue)}</div>
          </div>
          <div style="margin-top:12px;">
            <button class="btn-primary btn-lg full-width" id="nextQuizBtn">
              ${s.index + 1 >= s.questions.length ? '查看体检报告' : '下一题 →'}
            </button>
          </div>
        ` : ''}
      </div>
    `;

    document.getElementById('abortQuizBtn').addEventListener('click', () => {
      stopQuizTimer();
      document.getElementById('quizRunView').classList.add('hidden');
      document.getElementById('quizSetupView').classList.remove('hidden');
    });

    if (s.mode === 'choice' && !s.answered) {
      runEl.querySelectorAll('[data-opt]').forEach(btn => {
        btn.addEventListener('click', () => {
          const val = btn.dataset.opt;
          submitQuizAnswer(val === plate.answer, val, false);
        });
      });
    }

    if (s.mode === 'oral' && !s.oralRevealed) {
      document.getElementById('oralRevealBtn').addEventListener('click', () => {
        stopQuizTimer();
        s.oralRevealed = true;
        renderQuizRun();
      });
    }

    if (s.mode === 'oral' && s.oralRevealed && !s.answered) {
      document.getElementById('oralWrongBtn').addEventListener('click', () => submitQuizAnswer(false, '口答错误', s.timedOut));
      document.getElementById('oralRightBtn').addEventListener('click', () => submitQuizAnswer(true, plate.answer, false));
    }

    if (s.answered) {
      const qFavBtn = document.getElementById('quizFavBtn');
      if (qFavBtn) {
        qFavBtn.addEventListener('click', () => {
          toggleFavorite(plate.id);
          renderQuizRun();
        });
      }
      document.getElementById('nextQuizBtn').addEventListener('click', () => {
        s.index++;
        loadQuizQuestion();
      });
    }

    attachImgRetry(runEl);
    preloadPlates(s.questions, s.index + 1, 3);
  }

  function finishQuiz() {
    stopQuizTimer();
    const s = quizSession;
    const total = s.questions.length;
    const pct = Math.round((s.correctCount / total) * 100);
    const avgSec = s.timesMs.length
      ? (s.timesMs.reduce((a, b) => a + b, 0) / s.timesMs.length / 1000).toFixed(1)
      : '0.0';

    appState.stats.examsTaken = (appState.stats.examsTaken || 0) + 1;
    if (pct > (appState.stats.bestScore || 0)) appState.stats.bestScore = pct;
    saveState();

    document.getElementById('quizRunView').classList.add('hidden');
    const resEl = document.getElementById('quizResultView');
    resEl.classList.remove('hidden');

    const passed = pct >= 90;
    resEl.innerHTML = `
      <div class="quiz-result-card">
        <div class="result-hero">
          <div class="result-score">${pct}%</div>
          <div class="result-verdict">${passed ? '🎉 模拟体检稳过！' : (pct >= 70 ? '💪 接近通过，再巩固几张错题' : '📚 建议先去闪卡背诵错题')}</div>
        </div>

        <div class="result-metrics">
          <div class="metric-box">
            <div class="metric-num">${s.correctCount} / ${total}</div>
            <div class="metric-lbl">答对题数</div>
          </div>
          <div class="metric-box">
            <div class="metric-num">${avgSec}秒</div>
            <div class="metric-lbl">平均反应</div>
          </div>
          <div class="metric-box">
            <div class="metric-num">${s.missed.length}张</div>
            <div class="metric-lbl">本次错题</div>
          </div>
        </div>

        ${s.missed.length > 0 ? `
          <div class="form-label">本次错题回顾（点击可放大开显影滤镜）</div>
          <div class="missed-list">
            ${s.missed.map((m, idx) => `
              <div class="missed-item" data-missed-idx="${idx}">
                <div class="plate-frame missed-thumb">
                  <img class="plate-img" src="${m.plate.image}" alt="${escapeHtml(m.plate.answer)}" />
                  <div class="corner-mask gallery-answer">${escapeHtml(m.plate.answer)}</div>
                </div>
                <div style="flex:1; min-width:0;">
                  <div style="font-weight:800;">答案：${escapeHtml(m.plate.answer)} <span class="muted small">(${m.plate.sourcePages.join(' / ')})</span></div>
                  <div class="small muted">你的作答：${escapeHtml(m.chosen)}</div>
                  <div class="small" style="color:#1e3a8a; margin-top:2px;">${escapeHtml(m.plate.cue)}</div>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `<p class="muted" style="text-align:center; margin:16px 0;">全部秒答正确，零失误！去车管所体检稳稳的。</p>`}

        <div class="result-actions">
          ${s.missed.length > 0 ? `<button class="btn-primary" id="retryMissedBtn">只重测本次错题(${s.missed.length})</button>` : ''}
          <button class="${s.missed.length > 0 ? 'btn-outline' : 'btn-primary'}" id="retrySameQuizBtn">再测一组</button>
          <button class="btn-outline" id="backSetupBtn">修改设置</button>
        </div>
      </div>
    `;

    resEl.querySelectorAll('[data-missed-idx]').forEach(el => {
      el.addEventListener('click', () => {
        const idx = parseInt(el.dataset.missedIdx, 10);
        openStudyModal(s.missed.map(m => m.plate), idx);
      });
    });

    const retryMissedBtn = document.getElementById('retryMissedBtn');
    if (retryMissedBtn) {
      retryMissedBtn.addEventListener('click', () => startQuiz(s.missed.map(m => m.plate)));
    }
    document.getElementById('retrySameQuizBtn').addEventListener('click', () => startQuiz());
    document.getElementById('backSetupBtn').addEventListener('click', () => {
      resEl.classList.add('hidden');
      document.getElementById('quizSetupView').classList.remove('hidden');
    });
  }

  // ==================== TAB 3: GALLERY ====================
  let galleryFilter = 'all';
  let galleryQuery = '';
  let galleryHideAnswers = false;
  let favSortMode = false;
  let lastFilteredGallery = PLATES.slice();

  function getFilteredGallery() {
    const q = galleryQuery.trim().toLowerCase();
    const baseList = galleryFilter === 'favorites' ? getFavoritePlates() : PLATES;
    return baseList.filter(p => {
      if (galleryFilter === 'both' && p.editionGroup !== 'both') return false;
      if (galleryFilter === 'v6' && p.editionGroup !== 'v6') return false;
      if (galleryFilter === 'v5' && p.editionGroup !== 'v5') return false;
      if (['number', 'shape', 'animal', 'color'].includes(galleryFilter) && p.category !== galleryFilter) return false;
      if (galleryFilter === 'hard' && p.difficulty !== 'hard') return false;
      if (galleryFilter === 'mistakes' && appState.status[p.id] !== 'mistake') return false;
      if (galleryFilter === 'mastered' && appState.status[p.id] !== 'mastered') return false;
      if (galleryFilter === 'unmastered' && appState.status[p.id] === 'mastered') return false;

      if (q) {
        const hay = [
          p.answer,
          ...(p.aliases || []),
          ...p.sourcePages,
          p.cue,
          appState.notes[p.id] || ''
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function bindFavDragSort(listEl) {
    if (!listEl) return;
    listEl.querySelectorAll('.drag-handle').forEach(handle => {
      handle.addEventListener('pointerdown', e => {
        if (e.button !== undefined && e.button !== 0) return;
        const row = handle.closest('.fav-sort-row');
        if (!row) return;
        const fromIdx = parseInt(row.dataset.favIdx, 10);
        if (Number.isNaN(fromIdx)) return;

        e.preventDefault();
        try { handle.setPointerCapture(e.pointerId); } catch (_) {}
        row.classList.add('dragging');
        let targetIdx = fromIdx;

        const clearOver = () => {
          listEl.querySelectorAll('.fav-sort-row.drag-over').forEach(r => r.classList.remove('drag-over'));
        };

        const onMove = ev => {
          const y = ev.clientY;
          // Gentle edge auto-scroll on mobile/desktop while dragging
          if (y < 90) window.scrollBy(0, -10);
          else if (y > window.innerHeight - 90) window.scrollBy(0, 10);

          const rows = Array.from(listEl.querySelectorAll('.fav-sort-row'));
          let hovered = fromIdx;
          for (let i = 0; i < rows.length; i++) {
            const rect = rows[i].getBoundingClientRect();
            const mid = rect.top + rect.height / 2;
            if (y < mid) {
              hovered = i;
              break;
            }
            hovered = i;
          }
          if (hovered !== targetIdx) {
            targetIdx = hovered;
            clearOver();
            if (targetIdx !== fromIdx && rows[targetIdx]) {
              rows[targetIdx].classList.add('drag-over');
            }
          }
        };

        const onEnd = () => {
          handle.removeEventListener('pointermove', onMove);
          handle.removeEventListener('pointerup', onEnd);
          handle.removeEventListener('pointercancel', onEnd);
          row.classList.remove('dragging');
          clearOver();
          if (targetIdx !== fromIdx) {
            moveFavorite(fromIdx, targetIdx);
            showToast(`已移动到第 ${targetIdx + 1} 位`);
            renderGallery();
          }
        };

        handle.addEventListener('pointermove', onMove);
        handle.addEventListener('pointerup', onEnd);
        handle.addEventListener('pointercancel', onEnd);
      });
    });
  }

  function renderFavManageBar(totalFavs) {
    const bar = document.getElementById('favManageBar');
    if (!bar) return;
    if (galleryFilter !== 'favorites') {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }

    bar.classList.remove('hidden');
    if (totalFavs === 0) {
      bar.innerHTML = `
        <div class="fav-manage-info">★ 收藏夹支持自定义排序：点任意图谱右上角 ☆ 即可加入收藏</div>
      `;
      return;
    }

    const canSort = !galleryQuery.trim();
    bar.innerHTML = `
      <div class="fav-manage-info">
        ${favSortMode && canSort
          ? '⇅ 排序模式：按住左侧 ⋮⋮ 上下拖动，或点箭头/置顶调整顺序'
          : `★ 已收藏 ${totalFavs} 张（按你的自定义顺序排列）`}
      </div>
      <div class="fav-manage-actions">
        <button type="button" class="${favSortMode && canSort ? 'btn-primary' : 'btn-outline'}" id="toggleFavSortBtn" ${!canSort ? 'disabled title="清空搜索词后可调序"' : ''}>
          ${favSortMode && canSort ? '✓ 完成排序' : '⇅ 调整顺序'}
        </button>
        <button type="button" class="btn-outline" id="studyFavOrderedBtn">按顺序刷闪卡</button>
        <button type="button" class="btn-outline" id="quizFavShortcutBtn">仅测收藏夹</button>
      </div>
    `;

    document.getElementById('toggleFavSortBtn').addEventListener('click', () => {
      favSortMode = !favSortMode;
      renderGallery();
    });

    document.getElementById('studyFavOrderedBtn').addEventListener('click', () => {
      flashShuffle = false;
      const shuffleEl = document.getElementById('flashShuffleToggle');
      if (shuffleEl) shuffleEl.checked = false;
      selectFlashDeck('favorites');
      switchTab('flashcard');
      showToast('已按收藏顺序载入闪卡');
    });

    document.getElementById('quizFavShortcutBtn').addEventListener('click', () => {
      quizConfig.scope = 'favorites';
      const scopeGroup = document.getElementById('quizScopeGroup');
      if (scopeGroup) {
        scopeGroup.querySelectorAll('[data-value]').forEach(b => {
          b.classList.toggle('active', b.dataset.value === 'favorites');
        });
      }
      document.getElementById('quizRunView').classList.add('hidden');
      document.getElementById('quizResultView').classList.add('hidden');
      document.getElementById('quizSetupView').classList.remove('hidden');
      switchTab('quiz');
      showToast('已选中“仅测收藏夹”，可直接开始');
    });
  }

  function renderGallery() {
    const list = getFilteredGallery();
    lastFilteredGallery = list;
    const isFavView = galleryFilter === 'favorites';
    const isSorting = isFavView && favSortMode && !galleryQuery.trim();

    renderFavManageBar(appState.favorites.length);
    document.getElementById('galleryCountText').textContent = isFavView
      ? `收藏夹共 ${list.length} 张图谱`
      : `显示 ${list.length} / ${PLATES.length} 张图谱`;
    const grid = document.getElementById('galleryGrid');

    if (!list.length) {
      grid.innerHTML = isFavView
        ? `<div class="empty-state" style="grid-column:1/-1;"><h3>收藏夹还是空的</h3><p class="small">在图谱卡片右上角点 ☆，或在闪卡/模拟测试中点“☆ 收藏”，就能把重点图收进来并自由排序。</p><button class="btn-primary" id="favGoAllBtn">去图库挑选收藏</button></div>`
        : `<div class="empty-state" style="grid-column:1/-1;"><h3>没有找到匹配的图谱</h3><p class="small">试试清空搜索关键词或切换筛选分类。</p></div>`;
      const goAllBtn = document.getElementById('favGoAllBtn');
      if (goAllBtn) {
        goAllBtn.addEventListener('click', () => {
          galleryFilter = 'all';
          favSortMode = false;
          document.querySelectorAll('#galleryFilterChips .chip').forEach(c => c.classList.toggle('active', c.dataset.filter === 'all'));
          renderGallery();
        });
      }
      return;
    }

    if (isSorting) {
      grid.innerHTML = `
        <div class="fav-sort-list" id="favSortList">
          ${list.map((p, idx) => `
            <div class="fav-sort-row" data-fav-idx="${idx}" data-plate-id="${p.id}">
              <div class="drag-handle" title="按住上下拖动调序" aria-label="拖动排序">⋮⋮</div>
              <div class="sort-rank">#${idx + 1}</div>
              <div class="plate-frame sort-thumb" data-open-idx="${idx}">
                <img class="plate-img" src="${p.image}" alt="${galleryHideAnswers ? '测试图谱' : escapeHtml(p.answer)}" loading="lazy" decoding="async" />
                <div class="corner-mask ${galleryHideAnswers ? '' : 'gallery-answer'}">
                  ${galleryHideAnswers ? '隐藏' : escapeHtml(p.answer)}
                </div>
              </div>
              <div class="sort-meta" data-open-idx="${idx}">
                <div class="sort-answer">${galleryHideAnswers ? '答案已隐藏' : escapeHtml(p.answer)}</div>
                <div class="sort-sub">${escapeHtml(p.sourcePages.join(' · '))}</div>
              </div>
              <div class="sort-controls">
                <button type="button" class="sort-ctrl-btn" data-act="top" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="置顶">⤒</button>
                <button type="button" class="sort-ctrl-btn" data-act="up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="上移">↑</button>
                <button type="button" class="sort-ctrl-btn" data-act="down" data-idx="${idx}" ${idx === list.length - 1 ? 'disabled' : ''} title="下移">↓</button>
                <button type="button" class="sort-ctrl-btn remove" data-act="remove" data-idx="${idx}" title="移出收藏">✕</button>
              </div>
            </div>
          `).join('')}
        </div>
      `;

      const sortList = document.getElementById('favSortList');
      bindFavDragSort(sortList);

      sortList.querySelectorAll('[data-open-idx]').forEach(el => {
        el.addEventListener('click', () => {
          openStudyModal(lastFilteredGallery, parseInt(el.dataset.openIdx, 10));
        });
      });

      sortList.querySelectorAll('.sort-ctrl-btn').forEach(btn => {
        btn.addEventListener('click', e => {
          e.stopPropagation();
          const idx = parseInt(btn.dataset.idx, 10);
          const act = btn.dataset.act;
          if (act === 'top') {
            moveFavorite(idx, 0);
            showToast('已置顶到第 1 位');
          } else if (act === 'up') {
            moveFavorite(idx, idx - 1);
          } else if (act === 'down') {
            moveFavorite(idx, idx + 1);
          } else if (act === 'remove') {
            toggleFavorite(list[idx].id);
          }
          renderGallery();
        });
      });

      attachImgRetry(grid);
      return;
    }

    grid.innerHTML = list.map((p, idx) => {
      const st = appState.status[p.id];
      const faved = isFavorite(p.id);
      const favPos = isFavView ? appState.favorites.indexOf(p.id) + 1 : 0;
      const statusBadge = st === 'mastered'
        ? '<span class="tile-status-dot ok">✓熟记</span>'
        : st === 'mistake'
          ? '<span class="tile-status-dot mistake">✗错题</span>'
          : (p.editionGroup === 'both' ? '<span class="tile-status-dot" style="color:#1d4ed8;">★共有</span>' : '');
      return `
        <article class="plate-tile" data-gidx="${idx}">
          <div class="plate-frame">
            ${favPos ? `<span class="fav-order-pill">#${favPos}</span>` : ''}
            <button type="button" class="tile-fav-btn ${faved ? 'active' : ''}" data-fav-id="${p.id}" title="${faved ? '取消收藏' : '加入收藏'}" aria-label="${faved ? '取消收藏' : '加入收藏'}">${faved ? '★' : '☆'}</button>
            <img class="plate-img" src="${p.image}" alt="${galleryHideAnswers ? '测试图谱' : escapeHtml(p.answer)}" loading="lazy" decoding="async" />
            <div class="corner-mask ${galleryHideAnswers ? '' : 'gallery-answer'}">
              ${galleryHideAnswers ? '点击核对' : escapeHtml(p.answer)}
            </div>
          </div>
          <div class="tile-footer">
            <span class="tile-answer ${galleryHideAnswers ? 'blurred' : ''}">${galleryHideAnswers ? '已隐藏' : escapeHtml(p.answer)}</span>
            ${statusBadge}
          </div>
          <div class="tile-sub">${escapeHtml(p.sourcePages.join(' · '))}</div>
        </article>
      `;
    }).join('');

    grid.querySelectorAll('.tile-fav-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        toggleFavorite(btn.dataset.favId);
        renderGallery();
      });
    });

    grid.querySelectorAll('.plate-tile').forEach(tile => {
      tile.addEventListener('click', () => {
        const idx = parseInt(tile.dataset.gidx, 10);
        openStudyModal(lastFilteredGallery, idx);
      });
    });

    attachImgRetry(grid);
  }

  document.querySelectorAll('#galleryFilterChips .chip').forEach(chip => {
    chip.addEventListener('click', () => {
      galleryFilter = chip.dataset.filter;
      if (galleryFilter !== 'favorites') favSortMode = false;
      document.querySelectorAll('#galleryFilterChips .chip').forEach(c => c.classList.toggle('active', c === chip));
      renderGallery();
    });
  });

  document.getElementById('gallerySearch').addEventListener('input', e => {
    galleryQuery = e.target.value;
    renderGallery();
  });

  document.getElementById('galleryHideAnswers').addEventListener('change', e => {
    galleryHideAnswers = e.target.checked;
    renderGallery();
  });

  // ==================== TAB 4: CONFUSABLE TRAPS & STATS ====================
  function renderTrapsAndStats() {
    const total = PLATES.length;
    const mastered = PLATES.filter(p => appState.status[p.id] === 'mastered').length;
    const mistakes = PLATES.filter(p => appState.status[p.id] === 'mistake').length;
    const bothTotal = PLATES.filter(p => p.editionGroup === 'both').length;
    const bothMastered = PLATES.filter(p => p.editionGroup === 'both' && appState.status[p.id] === 'mastered').length;
    const pct = Math.round((mastered / total) * 100);

    document.getElementById('statsOverview').innerHTML = `
      <div class="stats-top">
        <div>
          <h2 style="margin:0; font-size:1.15rem;">记忆进度总览</h2>
          <div class="muted small">高频共有图已熟记 ${bothMastered}/${bothTotal} · 模拟体检 ${appState.stats.examsTaken || 0} 次</div>
        </div>
        <div style="font-size:1.5rem; font-weight:900; color:var(--primary);">${pct}%</div>
      </div>
      <div class="progress-bar-lg">
        <div class="progress-bar-fill" style="width:${pct}%"></div>
      </div>
      <div class="stat-boxes">
        <div class="stat-box">
          <div class="stat-val" style="color:var(--ok);">${mastered}</div>
          <div class="stat-lbl">已熟记</div>
        </div>
        <div class="stat-box">
          <div class="stat-val">${total - mastered}</div>
          <div class="stat-lbl">待掌握</div>
        </div>
        <div class="stat-box">
          <div class="stat-val" style="color:var(--danger);">${mistakes}</div>
          <div class="stat-lbl">错题本</div>
        </div>
        <div class="stat-box">
          <div class="stat-val" style="color:var(--primary);">${appState.stats.reviewedToday || 0}</div>
          <div class="stat-lbl">今日已练</div>
        </div>
      </div>
    `;

    const listEl = document.getElementById('confusableList');
    listEl.innerHTML = CONFUSABLE_GROUPS.map(g => {
      const members = PLATES.filter(p => p.confusableGroup === g.id);
      return `
        <div class="trap-card">
          <h3>${escapeHtml(g.title)}</h3>
          <div class="trap-tip">💡 ${escapeHtml(g.tip)}</div>
          <div class="trap-grid">
            ${members.map((p, idx) => `
              <div class="plate-tile" data-trap-group="${g.id}" data-trap-idx="${idx}">
                <div class="plate-frame">
                  <img class="plate-img" src="${p.image}" alt="${escapeHtml(p.answer)}" loading="lazy" decoding="async" />
                  <div class="corner-mask gallery-answer">${escapeHtml(p.answer)}</div>
                </div>
                <div class="tile-footer">
                  <span class="tile-answer">${escapeHtml(p.answer)}</span>
                </div>
                <div class="tile-sub">${escapeHtml(p.sourcePages.join(' / '))}</div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-trap-group]').forEach(tile => {
      tile.addEventListener('click', () => {
        const gid = tile.dataset.trapGroup;
        const idx = parseInt(tile.dataset.trapIdx, 10);
        const members = PLATES.filter(p => p.confusableGroup === gid);
        openStudyModal(members, idx);
      });
    });

    attachImgRetry(listEl);
    updateOfflineCacheStatus();
  }

  // Export / Import / Reset
  document.getElementById('exportDataBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `色弱图谱记忆进度_${todayStr()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出进度与口诀文件');
  });

  document.getElementById('importDataBtn').addEventListener('click', () => {
    document.getElementById('importFileInput').click();
  });

  document.getElementById('importFileInput').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (parsed && typeof parsed.status === 'object') {
          appState = {
            status: parsed.status || {},
            notes: parsed.notes || {},
            favorites: normalizeFavorites(parsed.favorites),
            stats: parsed.stats || appState.stats
          };
          saveState();
          renderTrapsAndStats();
          showToast('进度导入成功！');
        } else {
          showToast('文件格式不正确');
        }
      } catch (_) {
        showToast('解析 JSON 失败');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  document.getElementById('resetProgressBtn').addEventListener('click', () => {
    if (!confirm('确定要清空所有“已熟记”、“错题本”、“收藏夹”和自建口诀记录吗？')) return;
    appState = {
      status: {},
      notes: {},
      favorites: [],
      stats: { reviewedToday: 0, lastDate: todayStr(), examsTaken: 0, bestScore: 0 }
    };
    saveState();
    buildFlashQueue();
    renderTrapsAndStats();
    showToast('已清空所有学习记录');
  });

  // ==================== STUDY DETAIL MODAL ====================
  let modalList = [];
  let modalIndex = 0;
  let modalFilter = 'none';

  function openStudyModal(list, idx) {
    modalList = list;
    modalIndex = idx;
    modalFilter = 'none';
    document.getElementById('studyModal').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    renderStudyModal();
  }

  function closeStudyModal() {
    document.getElementById('studyModal').classList.add('hidden');
    document.body.style.overflow = '';
    if (activeTab === 'gallery') renderGallery();
    if (activeTab === 'traps') renderTrapsAndStats();
  }

  function renderStudyModal() {
    const plate = modalList[modalIndex];
    if (!plate) return;
    const st = appState.status[plate.id];
    const personalNote = appState.notes[plate.id] || '';
    document.getElementById('modalIndexInfo').textContent = `${modalIndex + 1} / ${modalList.length} · ${CATEGORY_LABELS[plate.category]}`;

    const body = document.getElementById('modalBody');
    body.innerHTML = `
      <div class="badge-row" style="margin-bottom:10px;">
        ${editionBadgesHtml(plate)}
      </div>

      <div class="plate-frame" id="modalPlateFrame">
        <img class="plate-img ${modalFilter !== 'none' ? modalFilter : ''}" src="${plate.image}" alt="${escapeHtml(plate.answer)}" />
        <div class="corner-mask revealed-badge">答案：${escapeHtml(plate.answer)}</div>
      </div>

      ${filterBarHtml(modalFilter)}

      <div class="answer-hero" style="margin-top:12px;">
        <div>
          <div class="muted small">标准答案</div>
          <div class="answer-value" id="modalAnswerTitle">${escapeHtml(plate.answer)}</div>
        </div>
        <div class="badge-row">
          <button class="btn-outline" id="modalToggleFavBtn" style="${isFavorite(plate.id) ? 'background:#fffbeb;color:#b45309;border-color:#f59e0b;' : ''}">
            ${isFavorite(plate.id) ? '★ 已收藏' : '☆ 收藏'}
          </button>
          <button class="btn-outline" id="modalToggleMasterBtn" style="${st === 'mastered' ? 'background:var(--ok-soft);color:var(--ok);border-color:var(--ok-border);' : ''}">
            ${st === 'mastered' ? '✓ 已熟记' : '标为熟记'}
          </button>
          <button class="btn-outline" id="modalToggleMistakeBtn" style="${st === 'mistake' ? 'background:var(--danger-soft);color:var(--danger);border-color:var(--danger-border);' : ''}">
            ${st === 'mistake' ? '✗ 已在错题本' : '+ 错题本'}
          </button>
        </div>
      </div>

      <div class="cue-box">
        <strong>记忆特征：</strong>${escapeHtml(plate.cue)}
      </div>

      <div class="note-editor">
        <div class="note-input-row">
          <input type="text" class="note-input" id="modalNoteInput" value="${escapeHtml(personalNote)}" placeholder="添加你的专属记忆口诀..." />
          <button class="btn-sm" id="saveModalNoteBtn">保存</button>
        </div>
      </div>

      <div class="modal-footer-nav">
        <button class="btn-outline" id="modalPrevBtn" ${modalIndex === 0 ? 'disabled' : ''}>← 上一张</button>
        <button class="btn-outline" id="modalNextBtn" ${modalIndex >= modalList.length - 1 ? 'disabled' : ''}>下一张 →</button>
      </div>
    `;

    body.querySelectorAll('[data-filter-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        modalFilter = btn.dataset.filterId;
        renderStudyModal();
      });
    });

    document.getElementById('modalToggleFavBtn').addEventListener('click', () => {
      toggleFavorite(plate.id);
      renderStudyModal();
    });

    document.getElementById('modalToggleMasterBtn').addEventListener('click', () => {
      appState.status[plate.id] = appState.status[plate.id] === 'mastered' ? undefined : 'mastered';
      if (!appState.status[plate.id]) delete appState.status[plate.id];
      saveState();
      renderStudyModal();
    });

    document.getElementById('modalToggleMistakeBtn').addEventListener('click', () => {
      appState.status[plate.id] = appState.status[plate.id] === 'mistake' ? undefined : 'mistake';
      if (!appState.status[plate.id]) delete appState.status[plate.id];
      saveState();
      renderStudyModal();
    });

    const saveModalNote = () => {
      const val = document.getElementById('modalNoteInput').value.trim();
      if (val) appState.notes[plate.id] = val;
      else delete appState.notes[plate.id];
      saveState();
      showToast('口诀已保存');
    };
    document.getElementById('saveModalNoteBtn').addEventListener('click', saveModalNote);
    document.getElementById('modalNoteInput').addEventListener('keydown', e => {
      if (e.key === 'Enter') saveModalNote();
    });

    document.getElementById('modalPrevBtn').addEventListener('click', () => {
      if (modalIndex > 0) { modalIndex--; modalFilter = 'none'; renderStudyModal(); }
    });
    document.getElementById('modalNextBtn').addEventListener('click', () => {
      if (modalIndex < modalList.length - 1) { modalIndex++; modalFilter = 'none'; renderStudyModal(); }
    });

    bindSwipe(document.getElementById('modalPlateFrame'), () => {
      if (modalIndex < modalList.length - 1) { modalIndex++; modalFilter = 'none'; renderStudyModal(); }
    }, () => {
      if (modalIndex > 0) { modalIndex--; modalFilter = 'none'; renderStudyModal(); }
    });

    attachImgRetry(body);
    preloadPlates(modalList, modalIndex + 1, 2);
  }

  document.getElementById('closeModalBtn').addEventListener('click', closeStudyModal);
  document.getElementById('studyModal').addEventListener('click', e => {
    if (e.target.id === 'studyModal') closeStudyModal();
  });

  // ==================== Touch Swipe & Keyboard ====================
  function bindSwipe(el, onLeft, onRight) {
    if (!el) return;
    let sx = 0, sy = 0;
    el.addEventListener('touchstart', e => {
      if (e.touches.length !== 1) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
    }, { passive: true });
    el.addEventListener('touchend', e => {
      if (!sx && !sy) return;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      sx = 0; sy = 0;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0) onLeft();
        else onRight();
      }
    }, { passive: true });
  }

  document.addEventListener('keydown', e => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

    const modalOpen = !document.getElementById('studyModal').classList.contains('hidden');
    if (modalOpen) {
      if (e.key === 'Escape') closeStudyModal();
      else if (e.key === 'ArrowLeft' && modalIndex > 0) { modalIndex--; modalFilter = 'none'; renderStudyModal(); }
      else if (e.key === 'ArrowRight' && modalIndex < modalList.length - 1) { modalIndex++; modalFilter = 'none'; renderStudyModal(); }
      return;
    }

    if (activeTab === 'flashcard' && flashQueue.length && flashIndex < flashQueue.length) {
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        flashRevealed = !flashRevealed;
        if (!flashRevealed) flashFilter = 'none';
        renderFlashcard();
      } else if (flashRevealed && e.key === '1') {
        rateCurrentFlashcard('mistake');
      } else if (flashRevealed && e.key === '2') {
        rateCurrentFlashcard('fuzzy');
      } else if (flashRevealed && e.key === '3') {
        rateCurrentFlashcard('mastered');
      } else if (e.key === 'ArrowLeft' && flashIndex > 0) {
        flashIndex--; flashRevealed = false; flashFilter = 'none'; renderFlashcard();
      } else if (e.key === 'ArrowRight') {
        flashIndex++; flashRevealed = false; flashFilter = 'none'; renderFlashcard();
      }
    }
  });

  // ==================== Offline Cache (Service Worker) ====================
  const IMG_CACHE_NAME = 'color-vision-imgs-v2';
  let isPrecaching = false;

  async function updateOfflineCacheStatus() {
    const statusEl = document.getElementById('offlineCacheStatus');
    const btnEl = document.getElementById('cacheAllImagesBtn');
    if (!statusEl || !btnEl) return;

    if (!('caches' in window) || window.location.protocol === 'file:') {
      statusEl.textContent = '当前为本地文件模式（无需网络缓存）';
      btnEl.classList.add('hidden');
      return;
    }
    try {
      const cache = await caches.open(IMG_CACHE_NAME);
      const keys = await cache.keys();
      const count = Math.min(keys.length, PLATES.length);
      if (count >= PLATES.length) {
        statusEl.textContent = `✓ 已全部离线缓存 (${PLATES.length}/${PLATES.length} 张，断网也能秒开)`;
        btnEl.textContent = '重新校验缓存';
      } else {
        statusEl.textContent = `已离线缓存 ${count} / ${PLATES.length} 张`;
        btnEl.textContent = `一键缓存剩余 ${PLATES.length - count} 张`;
      }
    } catch (_) {
      statusEl.textContent = '支持离线缓存（点击右侧一键下载）';
    }
  }

  async function cacheAllPlatesOffline() {
    if (isPrecaching) return;
    if (!('caches' in window) || window.location.protocol === 'file:') {
      showToast('当前环境不支持离线缓存');
      return;
    }
    isPrecaching = true;
    const btnEl = document.getElementById('cacheAllImagesBtn');
    const statusEl = document.getElementById('offlineCacheStatus');
    const progWrap = document.getElementById('offlineProgressWrap');
    const progFill = document.getElementById('offlineProgressFill');
    btnEl.disabled = true;
    btnEl.textContent = '缓存中...';
    progWrap.classList.remove('hidden');

    try {
      const cache = await caches.open(IMG_CACHE_NAME);
      let done = 0;
      let failed = 0;
      const queue = PLATES.map(p => new URL(p.image, window.location.href).href);

      const worker = async () => {
        while (queue.length) {
          const url = queue.shift();
          try {
            const exists = await cache.match(url);
            if (!exists) {
              const resp = await fetch(url);
              if (resp && resp.ok) {
                await cache.put(url, resp);
              } else {
                failed++;
              }
            }
          } catch (_) {
            failed++;
          }
          done++;
          const pct = Math.round((done / PLATES.length) * 100);
          progFill.style.width = `${pct}%`;
          statusEl.textContent = `正在缓存 ${done} / ${PLATES.length} 张 (${pct}%)`;
        }
      };

      // 4 concurrent workers to stay fast without overwhelming mobile/GitHub Pages
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (failed === 0) {
        showToast('全部 96 张图谱已缓存到本机，后续秒开！');
      } else {
        showToast(`已缓存 ${PLATES.length - failed} 张，${failed} 张失败，可再次点击补全`);
      }
    } finally {
      isPrecaching = false;
      btnEl.disabled = false;
      updateOfflineCacheStatus();
    }
  }

  const cacheBtn = document.getElementById('cacheAllImagesBtn');
  if (cacheBtn) {
    cacheBtn.addEventListener('click', cacheAllPlatesOffline);
  }

  if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloadedForSw = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloadedForSw) {
        reloadedForSw = true;
        window.location.reload();
      }
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
    });
  }

  // ==================== Init ====================
  updateGlobalCounters();
  buildFlashQueue();
  renderFlashcard();
})();
