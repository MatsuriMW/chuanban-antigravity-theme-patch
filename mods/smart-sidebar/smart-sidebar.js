/**
 * smart-sidebar.js — Antigravity 侧栏折叠智能露出 & 状态关键词配色插件
 * 通过 user/custom.js 挂载，零侵入 core/，跟随上游更新无缝适配。
 */
((ctx) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.top !== window) return;
  if (window.location && String(window.location.protocol || '').startsWith('plugin:')) return;
  if (ctx?.config?.enabled === false) return;
  if (ctx?.modules?.smartSidebar === false) return;
  if (ctx?.config?.smartSidebar?.enabled === false) return;

  if (typeof window.__ag_teardown_smart_sidebar_fn === 'function') {
    try {
      window.__ag_teardown_smart_sidebar_fn();
    } catch (e) {}
  }

  const SIDEBAR_SEL = '[data-testid="conversation-list-sidebar"]';
  const PROJECT_HEADER_SEL = 'button[data-testid="project-header"]';
  const ROW_SEL = '[data-testid="conversation-row-sidebar"]';
  const PEEK_LIST_CLASS = 'ag-ss-peek-list';
  const PEEK_ROW_CLASS = 'ag-ss-peek-row';
  const FINISH_STORAGE_KEY = 'ag-smart-sidebar-finish-v1';
  const PREFS_STORAGE_KEY = 'ag-smart-sidebar-prefs-v1';
  const CASCADE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const DEFAULT_FINISH_MINUTES = 10;
  const DEFAULT_KEYWORDS = ['todo', 'toread', 'toreview', 'suspended', 'wip', 'doing', 'blocked', 'waiting'];
  const COLOR_SLOTS = ['todo', 'toread', 'toreview', 'wip', 'blocked', 'suspended'];
  const SEMANTIC_COLOR_MAP = {
    todo: 'todo',
    toread: 'toread',
    toreview: 'toreview',
    suspended: 'suspended',
    suspend: 'suspended',
    paused: 'suspended',
    wip: 'wip',
    doing: 'wip',
    blocked: 'blocked',
    waiting: 'blocked'
  };

  const userCfg = ctx?.config?.smartSidebar && typeof ctx.config.smartSidebar === 'object'
    ? ctx.config.smartSidebar
    : {};
  const DEDUPE_PINNED = userCfg.dedupePinned !== false;

  const cfgMinutes =
    typeof userCfg.recentFinishMinutes === 'number' && Number.isFinite(userCfg.recentFinishMinutes) && userCfg.recentFinishMinutes >= 0
      ? userCfg.recentFinishMinutes
      : DEFAULT_FINISH_MINUTES;
  const cfgHasKeywords = userCfg.keywords !== undefined;
  const cfgKeywords = cfgHasKeywords ? userCfg.keywords : DEFAULT_KEYWORDS;
  const baseSig = JSON.stringify({ recentFinishMinutes: cfgMinutes, keywords: cfgKeywords });

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function hashColorSlot(token) {
    let h = 0;
    for (let i = 0; i < token.length; i++) {
      h = (h * 31 + token.charCodeAt(i)) >>> 0;
    }
    return COLOR_SLOTS[h % COLOR_SLOTS.length];
  }

  function compileTokenRegex(pat) {
    const escaped = escapeRegex(pat);
    if (/^[a-z0-9]+$/i.test(pat)) {
      return new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, 'i');
    }
    return new RegExp(escaped, 'i');
  }

  function normalizeKeywordsInput(raw) {
    if (typeof raw === 'string') {
      return raw
        .split(/[\s,，;；]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (Array.isArray(raw)) return raw;
    return DEFAULT_KEYWORDS;
  }

  function buildStatusMatchers(rawKeywords) {
    const list = normalizeKeywordsInput(rawKeywords);
    const matchers = [];
    for (const item of list) {
      if (typeof item === 'string') {
        const token = item.trim();
        if (!token) continue;
        const lower = token.toLowerCase();
        const colorKey = SEMANTIC_COLOR_MAP[lower] || hashColorSlot(lower);
        matchers.push({
          key: colorKey,
          label: token,
          regex: compileTokenRegex(token),
          lightColor: '',
          darkColor: ''
        });
      } else if (item && typeof item === 'object') {
        const patterns = Array.isArray(item.patterns)
          ? item.patterns.map((p) => String(p || '').trim()).filter(Boolean)
          : typeof item.pattern === 'string' && item.pattern.trim()
            ? [item.pattern.trim()]
            : typeof item.key === 'string' && item.key.trim()
              ? [item.key.trim()]
              : [];
        if (patterns.length === 0) continue;
        const rawKey = String(item.key || patterns[0]).trim().toLowerCase();
        const colorKey = SEMANTIC_COLOR_MAP[rawKey] || (COLOR_SLOTS.includes(rawKey) ? rawKey : hashColorSlot(rawKey));
        for (const pat of patterns) {
          matchers.push({
            key: colorKey,
            label: pat,
            regex: compileTokenRegex(pat),
            lightColor: typeof item.lightColor === 'string' ? item.lightColor.trim() : '',
            darkColor: typeof item.darkColor === 'string' ? item.darkColor.trim() : ''
          });
        }
      }
    }
    return matchers;
  }

  function formatKeywordsForInput(rawKeywords) {
    const list = normalizeKeywordsInput(rawKeywords);
    const tokens = [];
    for (const item of list) {
      if (typeof item === 'string') {
        const t = item.trim();
        if (t) tokens.push(t);
      } else if (item && typeof item === 'object') {
        if (Array.isArray(item.patterns)) {
          for (const p of item.patterns) {
            const t = String(p || '').trim();
            if (t) tokens.push(t);
          }
        } else if (item.key) {
          tokens.push(String(item.key).trim());
        }
      }
    }
    return tokens.join(', ');
  }

  function loadInitialPrefs() {
    try {
      const raw = window.localStorage?.getItem(PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.baseSig === baseSig) {
          const mins =
            typeof parsed.recentFinishMinutes === 'number' && Number.isFinite(parsed.recentFinishMinutes) && parsed.recentFinishMinutes >= 0
              ? parsed.recentFinishMinutes
              : cfgMinutes;
          const kws = parsed.keywords !== undefined ? parsed.keywords : cfgKeywords;
          return { recentFinishMinutes: mins, keywords: kws };
        }
      }
    } catch (e) {}
    return { recentFinishMinutes: cfgMinutes, keywords: cfgKeywords };
  }

  let activePrefs = loadInitialPrefs();
  let recentWindowMs = activePrefs.recentFinishMinutes * 60 * 1000;
  let statusMatchers = buildStatusMatchers(activePrefs.keywords);

  function savePrefs(prefs) {
    try {
      window.localStorage?.setItem(
        PREFS_STORAGE_KEY,
        JSON.stringify({
          baseSig,
          recentFinishMinutes: prefs.recentFinishMinutes,
          keywords: prefs.keywords
        })
      );
    } catch (e) {}
  }

  function matchStatusKeyword(title) {
    if (!title) return null;
    for (let i = 0; i < statusMatchers.length; i++) {
      if (statusMatchers[i].regex.test(title)) return statusMatchers[i];
    }
    return null;
  }

  function getFiber(el) {
    if (!el || typeof el !== 'object') return null;
    const keys = Object.keys(el);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].startsWith('__reactFiber$')) return el[keys[i]];
    }
    return null;
  }

  function readSidebarState(sidebar) {
    const anchor =
      sidebar.querySelector(`${PROJECT_HEADER_SEL}, ${ROW_SEL}, [data-index]`) || sidebar;
    let f = getFiber(anchor);
    let listFiber = null;
    let virtualizer = null;
    let groups = null;
    const summaryMap = new Map();
    const pinnedIds = new Set();
    let router = null;

    let steps = 0;
    while (f && steps < 260) {
      const props = f.memoizedProps;
      if (
        !listFiber &&
        props &&
        Array.isArray(props.items) &&
        typeof props.onToggleCollapseSection === 'function'
      ) {
        listFiber = f;
        for (const it of props.items) {
          if (it && it.type === 'row' && it.groupId === 'pinned' && it.cascadeId) {
            pinnedIds.add(it.cascadeId);
          }
        }
        let ms = f.memoizedState;
        let hi = 0;
        while (ms && hi < 60) {
          const v = ms.memoizedState;
          if (v && typeof v === 'object' && typeof v.measureElement === 'function' && typeof v.getVirtualItems === 'function') {
            virtualizer = v;
            break;
          }
          ms = ms.next;
          hi++;
        }
      }

      if (!router && props && props.value && typeof props.value === 'object') {
        const val = props.value;
        if (typeof val.navigate === 'function' && typeof val.buildRouteTree === 'function') {
          router = val;
        }
      }

      if (typeof f.type === 'function' && f.memoizedState && (!groups || summaryMap.size === 0)) {
        let ms = f.memoizedState;
        let hi = 0;
        let hasGroupHook = false;
        const localSummaryArrays = [];
        while (ms && hi < 80) {
          const v = ms.memoizedState;
          if (Array.isArray(v) && v.length > 0 && v[0] && typeof v[0] === 'object') {
            if (typeof v[0].id === 'string' && Array.isArray(v[0].conversationIds)) {
              if (!groups) groups = v;
              hasGroupHook = true;
            } else if (typeof v[0].cascadeId === 'string' && v[0].summary && typeof v[0].summary === 'object') {
              localSummaryArrays.push(v);
            }
          }
          ms = ms.next;
          hi++;
        }
        if (hasGroupHook && localSummaryArrays.length > 0) {
          for (const arr of localSummaryArrays) {
            for (const entry of arr) {
              if (entry && entry.cascadeId && entry.summary) {
                summaryMap.set(entry.cascadeId, entry.summary);
              }
            }
          }
        }
      }

      if (listFiber && groups && summaryMap.size > 0 && router) break;
      f = f.return;
      steps++;
    }

    const domPinned = sidebar.querySelectorAll(`${ROW_SEL}[data-pinned="true"][data-cascade-id]`);
    for (let i = 0; i < domPinned.length; i++) {
      const cid = domPinned[i].getAttribute('data-cascade-id');
      if (cid) pinnedIds.add(cid);
    }

    return { listFiber, virtualizer, groups, summaryMap, pinnedIds, router };
  }

  function isConversationRunning(summary) {
    if (!summary || typeof summary !== 'object') return false;
    if (summary.status === 2 || summary.status === 'CASCADE_RUN_STATUS_RUNNING') return true;
    if (summary.notFullyIdle || summary.hasRunningSubagents) return true;
    if (Array.isArray(summary.waitingSteps) && summary.waitingSteps.length > 0) return true;
    return false;
  }

  function parseTimestampMs(ts) {
    if (!ts) return 0;
    if (typeof ts === 'number') return Number.isFinite(ts) ? ts : 0;
    if (typeof ts === 'string') {
      const ms = Date.parse(ts);
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof ts === 'object' && ts.seconds !== undefined) {
      const sec = Number(ts.seconds);
      const nanos = Number(ts.nanos || 0);
      if (Number.isFinite(sec)) return sec * 1000 + Math.floor((Number.isFinite(nanos) ? nanos : 0) / 1e6);
    }
    return 0;
  }

  function formatRelativeTime(ms, now) {
    if (!ms || ms <= 0) return '';
    const diffSec = Math.max(0, Math.floor((now - ms) / 1000));
    if (diffSec < 60) return 'now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour}h`;
    const diffDay = Math.floor(diffHour / 24);
    return `${diffDay}d`;
  }

  function loadFinishTimes(now) {
    const map = new Map();
    try {
      const raw = window.sessionStorage?.getItem(FINISH_STORAGE_KEY);
      if (!raw) return map;
      const obj = JSON.parse(raw);
      if (obj && typeof obj === 'object') {
        const maxAge = Math.max(recentWindowMs * 2, 1200000);
        for (const [cid, ts] of Object.entries(obj)) {
          if (typeof ts === 'number' && now - ts <= maxAge) {
            map.set(cid, ts);
          }
        }
      }
    } catch (e) {}
    return map;
  }

  function saveFinishTimes(map, now) {
    try {
      const obj = {};
      const maxAge = Math.max(recentWindowMs * 2, 1200000);
      for (const [cid, ts] of map.entries()) {
        if (now - ts <= maxAge) obj[cid] = ts;
      }
      window.sessionStorage?.setItem(FINISH_STORAGE_KEY, JSON.stringify(obj));
    } catch (e) {}
  }

  const runningSet = new Set();
  let finishMap = loadFinishTimes(Date.now());

  function updateRunTracking(summaryMap, now) {
    let changed = false;
    for (const [cid, summary] of summaryMap.entries()) {
      const running = isConversationRunning(summary);
      if (running) {
        runningSet.add(cid);
        if (finishMap.has(cid)) {
          finishMap.delete(cid);
          changed = true;
        }
      } else if (runningSet.has(cid)) {
        runningSet.delete(cid);
        finishMap.set(cid, now);
        changed = true;
      }
    }
    if (changed) saveFinishTimes(finishMap, now);
  }

  function getActiveCascadeId() {
    const m = String(window.location?.pathname || '').match(/\/c\/([0-9a-f-]{36})/i);
    return m ? m[1].toLowerCase() : '';
  }

  function navigateToConversation(router, cascadeId, projectId) {
    if (!cascadeId) return;
    const validProject =
      projectId && projectId !== 'outside-of-project' && projectId !== 'default-cli-project'
        ? projectId
        : null;
    if (router && typeof router.navigate === 'function') {
      try {
        router.navigate({
          to: '/c/$cascadeId',
          params: { cascadeId },
          search: validProject
            ? (prev) => ({ ...(prev && typeof prev === 'object' ? prev : {}), project: validProject })
            : (prev) => {
                if (!prev || typeof prev !== 'object') return prev;
                const next = { ...prev };
                delete next.project;
                return next;
              }
        });
        return;
      } catch (e) {
        try {
          router.navigate({ to: '/c/$cascadeId', params: { cascadeId } });
          return;
        } catch (e2) {}
      }
    }
    window.location.assign(`/c/${encodeURIComponent(cascadeId)}`);
  }

  function applyStatusAttributes(el, statusMatch) {
    const prevKey = el.getAttribute('data-ag-ss-status') || '';
    const nextKey = statusMatch ? statusMatch.key : '';
    if (prevKey !== nextKey) {
      if (nextKey) el.setAttribute('data-ag-ss-status', nextKey);
      else el.removeAttribute('data-ag-ss-status');
    }
    const needCustom = Boolean(statusMatch && (statusMatch.lightColor || statusMatch.darkColor));
    const prevCustom = el.getAttribute('data-ag-ss-custom-accent') === '1';
    if (needCustom) {
      if (!prevCustom) el.setAttribute('data-ag-ss-custom-accent', '1');
      if (statusMatch.lightColor) el.style.setProperty('--ag-ss-custom-light-accent', statusMatch.lightColor);
      if (statusMatch.darkColor) el.style.setProperty('--ag-ss-custom-dark-accent', statusMatch.darkColor);
    } else if (prevCustom) {
      el.removeAttribute('data-ag-ss-custom-accent');
      el.style.removeProperty('--ag-ss-custom-light-accent');
      el.style.removeProperty('--ag-ss-custom-dark-accent');
    }
  }

  function syncNativeRowColors(sidebar, summaryMap) {
    const rows = sidebar.querySelectorAll(ROW_SEL);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const cid = row.getAttribute('data-cascade-id') || '';
      const summary = cid ? summaryMap.get(cid) : null;
      const title = summary
        ? String(summary.annotations?.title || summary.summary || '').trim()
        : (row.querySelector('a')?.getAttribute('aria-label') || row.querySelector('span.truncate')?.textContent || '').trim();
      applyStatusAttributes(row, matchStatusKeyword(title));
    }
  }

  function removePeekList(idxEl, virtualizer) {
    const existing = idxEl.querySelector(`:scope > .${PEEK_LIST_CLASS}`);
    if (existing) {
      existing.remove();
      if (virtualizer && typeof virtualizer.measureElement === 'function') {
        virtualizer.measureElement(idxEl);
      }
    }
  }

  function syncCollapsedProjectPeeks(sidebar, state, now) {
    const { groups, summaryMap, pinnedIds, virtualizer, router } = state;
    if (!groups || summaryMap.size === 0) return;

    const groupById = new Map();
    const groupByLabel = new Map();
    for (const g of groups) {
      if (!g || !g.id) continue;
      const prev = groupById.get(g.id);
      if (!prev || (Array.isArray(g.conversationIds) && g.conversationIds.length > (prev.conversationIds?.length || 0))) {
        groupById.set(g.id, g);
      }
      if (g.label) groupByLabel.set(g.label, g);
    }

    const activeCid = getActiveCascadeId();
    const idxEls = sidebar.querySelectorAll('[data-index]');

    for (let i = 0; i < idxEls.length; i++) {
      const idxEl = idxEls[i];
      const headerBtn = idxEl.querySelector(PROJECT_HEADER_SEL);
      if (!headerBtn || headerBtn.getAttribute('aria-expanded') !== 'false') {
        removePeekList(idxEl, virtualizer);
        continue;
      }

      const projectId = idxEl.getAttribute('data-sidebar-section-drop-id') || '';
      const projectLabel = headerBtn.getAttribute('data-project-label') || '';
      const group = (projectLabel ? groupByLabel.get(projectLabel) : null) || groupById.get(projectId);
      if (!group || !Array.isArray(group.conversationIds)) {
        removePeekList(idxEl, virtualizer);
        continue;
      }

      const kept = [];
      for (const cid of group.conversationIds) {
        if (!cid || !CASCADE_RE.test(cid)) continue;
        if (DEDUPE_PINNED && pinnedIds.has(cid)) continue;
        const summary = summaryMap.get(cid);
        if (!summary) continue;

        const title = String(summary.annotations?.title || summary.summary || '').trim();
        const running = isConversationRunning(summary);
        const lastModMs = parseTimestampMs(summary.lastModifiedTime);
        const finishRefMs = finishMap.get(cid) || lastModMs;
        const recentFinished =
          !running && recentWindowMs > 0 && finishRefMs > 0 && now - finishRefMs <= recentWindowMs;
        const statusMatch = matchStatusKeyword(title);

        if (running || recentFinished || statusMatch) {
          kept.push({
            cid,
            title: title || cid,
            running,
            recentFinished,
            lastModMs,
            relTime: running ? 'now' : formatRelativeTime(lastModMs, now),
            statusMatch
          });
        }
      }

      if (kept.length === 0) {
        removePeekList(idxEl, virtualizer);
        continue;
      }

      const sig = kept
        .map((x) => `${x.cid}:${x.cid.toLowerCase() === activeCid ? 1 : 0}:${x.running ? 1 : 0}:${x.relTime}:${x.statusMatch?.key || ''}:${x.title}`)
        .join('|');

      let peekList = idxEl.querySelector(`:scope > .${PEEK_LIST_CLASS}`);
      if (peekList && peekList.dataset.agSsSig === sig) continue;

      if (!peekList) {
        peekList = document.createElement('div');
        peekList.className = PEEK_LIST_CLASS;
        idxEl.appendChild(peekList);
      }
      peekList.dataset.agSsSig = sig;
      peekList.textContent = '';

      for (const item of kept) {
        const row = document.createElement('div');
        row.className = PEEK_ROW_CLASS;
        row.setAttribute('role', 'button');
        row.setAttribute('tabindex', '0');
        row.setAttribute('data-cascade-id', item.cid);
        row.setAttribute('data-selected', item.cid.toLowerCase() === activeCid ? 'true' : 'false');
        if (item.running) row.setAttribute('data-ag-ss-running', 'true');
        else if (item.recentFinished) row.setAttribute('data-ag-ss-recent', 'true');
        applyStatusAttributes(row, item.statusMatch);

        const isEn = isUiEnglish();
        const tipSuffix = item.running
          ? (isEn ? 'Running' : '运行中')
          : item.recentFinished
            ? (isEn ? `Finished (${item.relTime})` : `刚完成 (${item.relTime})`)
            : item.relTime;
        row.title = tipSuffix ? `${item.title} · ${tipSuffix}` : item.title;

        const titleSpan = document.createElement('span');
        titleSpan.className = 'ag-ss-peek-title';
        titleSpan.textContent = item.title;
        row.appendChild(titleSpan);

        if (item.running || item.relTime) {
          const meta = document.createElement('span');
          meta.className = 'ag-ss-peek-meta';
          if (item.running) {
            const dot = document.createElement('span');
            dot.className = 'ag-ss-running-dot';
            meta.appendChild(dot);
          }
          if (item.relTime) {
            const timeSpan = document.createElement('span');
            timeSpan.textContent = item.relTime;
            meta.appendChild(timeSpan);
          }
          row.appendChild(meta);
        }

        const open = (e) => {
          e.preventDefault();
          e.stopPropagation();
          navigateToConversation(router, item.cid, group.id || projectId);
          window.setTimeout(scheduleSync, 50);
        };
        row.addEventListener('pointerdown', (e) => e.stopPropagation());
        row.addEventListener('click', open);
        row.addEventListener('dblclick', open);
        row.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') open(e);
        });

        peekList.appendChild(row);
      }

      if (virtualizer && typeof virtualizer.measureElement === 'function') {
        virtualizer.measureElement(idxEl);
      }
    }
  }

  // ============================================================================
  // 系统设置 -> 外观界面 快捷配置行（防折叠时长 & 任务状态关键词）
  // ============================================================================
  function isUiEnglish() {
    return document.documentElement.getAttribute('data-ag-lang') === 'en';
  }

  function getUiStrings() {
    if (isUiEnglish()) {
      return {
        windowLabel: 'Recent finish window',
        windowDesc: 'Keep finished sessions visible after folder collapse (0 = running only)',
        windowUnit: 'min',
        kwLabel: 'Task status keywords',
        kwDesc: 'Case-insensitive words kept uncollapsed and colored (comma or space separated)',
        kwPlaceholder: 'todo, toread, toreview, suspended',
        resetLabel: 'Reset'
      };
    }
    return {
      windowLabel: '刚完成防折叠时长',
      windowDesc: '文件夹折叠后仍保留刚结束会话的时长（设为 0 仅保留运行中）',
      windowUnit: '分钟',
      kwLabel: '任务状态关键词',
      kwDesc: '大小写不敏感整词匹配，匹配到的会话不被折叠并显示状态色（逗号或空格分隔）',
      kwPlaceholder: 'todo, toread, toreview, suspended',
      resetLabel: '重置'
    };
  }

  function findAppearanceCard() {
    const marked = document.querySelector('[data-slot="toggle-group"][data-ag-theme-toggle-group="1"]');
    let group = marked;
    if (!group) {
      const groups = document.querySelectorAll('.agy-card [data-slot="toggle-group"]');
      for (let i = 0; i < groups.length; i++) {
        if (groups[i].querySelector('button[data-ag-native-theme-slot="light"]')) {
          group = groups[i];
          break;
        }
      }
    }
    if (!group) return null;
    const row = group.closest ? group.closest('.agy-card > div') : null;
    return row ? { card: row.parentElement, rowClassName: row.className } : null;
  }

  function applyPrefs(nextPrefs, persist) {
    const mins =
      typeof nextPrefs.recentFinishMinutes === 'number' && Number.isFinite(nextPrefs.recentFinishMinutes) && nextPrefs.recentFinishMinutes >= 0
        ? Math.min(1440, Math.round(nextPrefs.recentFinishMinutes))
        : activePrefs.recentFinishMinutes;
    const kws = nextPrefs.keywords !== undefined ? nextPrefs.keywords : activePrefs.keywords;
    activePrefs = { recentFinishMinutes: mins, keywords: kws };
    recentWindowMs = mins * 60 * 1000;
    statusMatchers = buildStatusMatchers(kws);
    if (persist) savePrefs(activePrefs);

    const peeks = document.querySelectorAll(`.${PEEK_LIST_CLASS}`);
    for (let i = 0; i < peeks.length; i++) {
      delete peeks[i].dataset.agSsSig;
    }
    syncSettingsRowValues();
    runSync();
  }

  function syncSettingsRowValues() {
    const s = getUiStrings();
    const winRow = document.querySelector('[data-ag-ss-row="window"]');
    if (winRow) {
      const lbl = winRow.querySelector('[data-ag-ss-label="window"]');
      const desc = winRow.querySelector('[data-ag-ss-desc="window"]');
      const unit = winRow.querySelector('[data-ag-ss-unit="window"]');
      const inp = winRow.querySelector('input');
      if (lbl && lbl.textContent !== s.windowLabel) lbl.textContent = s.windowLabel;
      if (desc && desc.textContent !== s.windowDesc) desc.textContent = s.windowDesc;
      if (unit && unit.textContent !== s.windowUnit) unit.textContent = s.windowUnit;
      if (inp && document.activeElement !== inp) inp.value = String(activePrefs.recentFinishMinutes);
    }

    const kwRow = document.querySelector('[data-ag-ss-row="keywords"]');
    if (kwRow) {
      const lbl = kwRow.querySelector('[data-ag-ss-label="keywords"]');
      const desc = kwRow.querySelector('[data-ag-ss-desc="keywords"]');
      const inp = kwRow.querySelector('input');
      const resetBtn = kwRow.querySelector('button');
      if (lbl && lbl.textContent !== s.kwLabel) lbl.textContent = s.kwLabel;
      if (desc && desc.textContent !== s.kwDesc) desc.textContent = s.kwDesc;
      if (inp) {
        if (inp.placeholder !== s.kwPlaceholder) inp.placeholder = s.kwPlaceholder;
        if (document.activeElement !== inp) inp.value = formatKeywordsForInput(activePrefs.keywords);
      }
      if (resetBtn && resetBtn.textContent !== s.resetLabel) resetBtn.textContent = s.resetLabel;
    }
  }

  function stopInputKeys(inp) {
    for (const evName of ['keydown', 'keyup', 'keypress']) {
      inp.addEventListener(evName, (e) => e.stopPropagation());
    }
  }

  function ensureAppearanceSettingsRows() {
    const found = findAppearanceCard();
    if (!found || !found.card) return;
    const { card, rowClassName } = found;
    const s = getUiStrings();

    if (!card.querySelector('[data-ag-ss-row="window"]')) {
      const row = document.createElement('div');
      row.setAttribute('data-ag-ss-row', 'window');
      row.setAttribute('data-ag-ss-ui', '1');
      row.className = rowClassName || 'py-2 px-3 w-full bg-transparent flex justify-between gap-4 items-center';

      const left = document.createElement('div');
      left.className = 'flex-1 flex flex-col gap-0.5';
      const lbl = document.createElement('span');
      lbl.setAttribute('data-ag-ss-label', 'window');
      lbl.textContent = s.windowLabel;
      const desc = document.createElement('span');
      desc.setAttribute('data-ag-ss-desc', 'window');
      desc.className = 'ag-ss-settings-desc';
      desc.textContent = s.windowDesc;
      left.appendChild(lbl);
      left.appendChild(desc);

      const right = document.createElement('div');
      right.className = 'shrink-0 ag-ss-settings-controls';
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.min = '0';
      inp.max = '1440';
      inp.step = '1';
      inp.className = 'ag-ss-settings-input ag-ss-settings-num';
      inp.value = String(activePrefs.recentFinishMinutes);
      stopInputKeys(inp);
      const commitMinutes = () => {
        const n = Number(inp.value);
        if (!Number.isFinite(n) || n < 0) {
          inp.value = String(activePrefs.recentFinishMinutes);
          return;
        }
        const normalized = Math.min(1440, Math.round(n));
        if (normalized === activePrefs.recentFinishMinutes) {
          inp.value = String(normalized);
          return;
        }
        applyPrefs({ recentFinishMinutes: normalized }, true);
      };
      inp.addEventListener('change', commitMinutes);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          commitMinutes();
          inp.blur();
        }
      });

      const unit = document.createElement('span');
      unit.setAttribute('data-ag-ss-unit', 'window');
      unit.className = 'ag-ss-settings-unit';
      unit.textContent = s.windowUnit;

      right.appendChild(inp);
      right.appendChild(unit);
      row.appendChild(left);
      row.appendChild(right);
      card.appendChild(row);
    }

    if (!card.querySelector('[data-ag-ss-row="keywords"]')) {
      const row = document.createElement('div');
      row.setAttribute('data-ag-ss-row', 'keywords');
      row.setAttribute('data-ag-ss-ui', '1');
      row.className = rowClassName || 'py-2 px-3 w-full bg-transparent flex justify-between gap-4 items-center';

      const left = document.createElement('div');
      left.className = 'flex-1 flex flex-col gap-0.5';
      const lbl = document.createElement('span');
      lbl.setAttribute('data-ag-ss-label', 'keywords');
      lbl.textContent = s.kwLabel;
      const desc = document.createElement('span');
      desc.setAttribute('data-ag-ss-desc', 'keywords');
      desc.className = 'ag-ss-settings-desc';
      desc.textContent = s.kwDesc;
      left.appendChild(lbl);
      left.appendChild(desc);

      const right = document.createElement('div');
      right.className = 'shrink-0 ag-ss-settings-controls';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'ag-ss-settings-input ag-ss-settings-kw';
      inp.placeholder = s.kwPlaceholder;
      inp.value = formatKeywordsForInput(activePrefs.keywords);
      stopInputKeys(inp);
      const commitKeywords = () => {
        const nextTokens = normalizeKeywordsInput(inp.value);
        if (nextTokens.join(', ') === formatKeywordsForInput(activePrefs.keywords)) {
          return;
        }
        applyPrefs({ keywords: nextTokens }, true);
      };
      inp.addEventListener('change', commitKeywords);
      inp.addEventListener('blur', commitKeywords);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          commitKeywords();
          inp.blur();
        }
      });

      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'ag-ss-settings-reset';
      resetBtn.textContent = s.resetLabel;
      resetBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          window.localStorage?.removeItem(PREFS_STORAGE_KEY);
        } catch (err) {}
        applyPrefs({ recentFinishMinutes: cfgMinutes, keywords: cfgKeywords }, false);
      });

      right.appendChild(inp);
      right.appendChild(resetBtn);
      row.appendChild(left);
      row.appendChild(right);
      card.appendChild(row);
    }

    syncSettingsRowValues();
  }

  let disposed = false;
  let rafId = 0;
  let pollTimer = null;
  let clickTimer = null;
  let observedSidebar = null;
  let observer = null;
  let subscribedRouter = null;
  let routerUnsub = null;

  function ensureRouterSubscribed(router) {
    if (!router || subscribedRouter === router) return;
    if (typeof routerUnsub === 'function') {
      try {
        routerUnsub();
      } catch (e) {}
      routerUnsub = null;
    }
    subscribedRouter = router;
    if (typeof router.subscribe === 'function') {
      try {
        const unsub = router.subscribe('onResolved', scheduleSync);
        if (typeof unsub === 'function') routerUnsub = unsub;
      } catch (e) {}
    }
  }

  function runSync() {
    rafId = 0;
    if (disposed) return;

    ensureAppearanceSettingsRows();

    const sidebar = document.querySelector(SIDEBAR_SEL);
    if (!sidebar) return;

    attachObserver(sidebar);
    const state = readSidebarState(sidebar);
    ensureRouterSubscribed(state.router);
    const now = Date.now();
    if (state.summaryMap.size > 0) {
      updateRunTracking(state.summaryMap, now);
    }
    syncNativeRowColors(sidebar, state.summaryMap);
    syncCollapsedProjectPeeks(sidebar, state, now);
  }

  function scheduleSync() {
    if (disposed || rafId) return;
    rafId = window.requestAnimationFrame(runSync);
  }

  function attachObserver(sidebar) {
    if (observedSidebar === sidebar && observer) return;
    if (observer) observer.disconnect();
    observedSidebar = sidebar;
    observer = new MutationObserver((mutations) => {
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        const target = m.target;
        if (target && target.nodeType === 1) {
          if (target.closest && target.closest(`.${PEEK_LIST_CLASS}`)) continue;
          if (m.type === 'attributes' && m.attributeName?.startsWith('data-ag-ss-')) continue;
        }
        scheduleSync();
        return;
      }
    });
    observer.observe(sidebar, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-expanded', 'data-selected', 'data-pinned', 'data-cascade-id']
    });
  }

  const onVisibilityOrPop = () => {
    if (!document.hidden) scheduleSync();
  };

  const onDocClick = () => {
    if (disposed || clickTimer) return;
    clickTimer = window.setTimeout(() => {
      clickTimer = null;
      if (!disposed) ensureAppearanceSettingsRows();
    }, 80);
  };

  window.addEventListener('popstate', onVisibilityOrPop);
  document.addEventListener('visibilitychange', onVisibilityOrPop);
  document.addEventListener('click', onDocClick, true);

  pollTimer = window.setInterval(() => {
    if (!disposed && !document.hidden) runSync();
  }, 3000);

  if (document.body) {
    scheduleSync();
  }

  function teardown() {
    disposed = true;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (clickTimer) {
      clearTimeout(clickTimer);
      clickTimer = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (typeof routerUnsub === 'function') {
      try {
        routerUnsub();
      } catch (e) {}
      routerUnsub = null;
    }
    subscribedRouter = null;
    observedSidebar = null;
    window.removeEventListener('popstate', onVisibilityOrPop);
    document.removeEventListener('visibilitychange', onVisibilityOrPop);
    document.removeEventListener('click', onDocClick, true);

    const uiRows = document.querySelectorAll('[data-ag-ss-ui="1"]');
    for (let i = 0; i < uiRows.length; i++) {
      uiRows[i].remove();
    }

    const sidebar = document.querySelector(SIDEBAR_SEL);
    if (sidebar) {
      let virtualizer = null;
      try {
        virtualizer = readSidebarState(sidebar).virtualizer;
      } catch (e) {}
      const peeks = sidebar.querySelectorAll(`.${PEEK_LIST_CLASS}`);
      for (let i = 0; i < peeks.length; i++) {
        const idxEl = peeks[i].closest('[data-index]');
        peeks[i].remove();
        if (idxEl && virtualizer && typeof virtualizer.measureElement === 'function') {
          virtualizer.measureElement(idxEl);
        }
      }
      const tagged = sidebar.querySelectorAll('[data-ag-ss-status], [data-ag-ss-custom-accent]');
      for (let i = 0; i < tagged.length; i++) {
        tagged[i].removeAttribute('data-ag-ss-status');
        tagged[i].removeAttribute('data-ag-ss-custom-accent');
        tagged[i].style.removeProperty('--ag-ss-custom-light-accent');
        tagged[i].style.removeProperty('--ag-ss-custom-dark-accent');
      }
    }
    if (window.__ag_teardown_smart_sidebar_fn === teardown) {
      delete window.__ag_teardown_smart_sidebar_fn;
    }
  }

  window.__ag_teardown_smart_sidebar_fn = teardown;
  if (ctx && typeof ctx.onCleanup === 'function') {
    ctx.onCleanup(teardown);
  }
})(typeof ctx !== 'undefined' ? ctx : undefined);
