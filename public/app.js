(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  };

  // ---- 固定表示: ヘッダーの高さを CSS 変数へ（画面幅で変わるため） ----
  const header = $('.site-header');
  const setHeights = () => {
    document.documentElement.style.setProperty('--header-h', `${header.offsetHeight}px`);
    const bar = $('.sticky-bar');
    if (bar) document.documentElement.style.setProperty('--bar-h', `${bar.offsetHeight}px`);
  };
  setHeights();
  if (window.ResizeObserver) new ResizeObserver(setHeights).observe(header);
  addEventListener('resize', setHeights);

  // ---- 全節: 最初は一番新しい節を表示（URL に #節 があればそちらを優先） ----
  const allView = $('.all-view[data-start]');
  if (allView && !location.hash) {
    const target = document.getElementById(allView.dataset.start);
    if (target) {
      // 固定部分の高さが決まってから移動する
      requestAnimationFrame(() => {
        const top = target.getBoundingClientRect().top + scrollY - ((parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 0) + ($('.sticky-bar')?.offsetHeight ?? 0) + 8);
        scrollTo(0, top);
      });
    }
  }

  // ---- 全節: 節ボタン。押すとその節へ、スクロールに合わせて今の節を強調 ----
  const jumps = $('.round-jumps');
  if (jumps) {
    const btns = $$('.round-btn', jumps);
    const mark = () => {
      const line = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 0) + ($('.sticky-bar')?.offsetHeight ?? 0) + 12;
      let cur = btns[0];
      for (const b of btns) {
        const sec = document.getElementById(b.dataset.target);
        if (sec && !sec.closest('[hidden]') && sec.offsetParent && sec.getBoundingClientRect().top <= line) cur = b;
      }
      btns.forEach((b) => b.classList.toggle('current', b === cur));
      if (cur) {
        const r = cur.getBoundingClientRect(), jr = jumps.getBoundingClientRect();
        if (r.left < jr.left || r.right > jr.right) jumps.scrollLeft += r.left - jr.left - jr.width / 2 + r.width / 2;
      }
    };
    addEventListener('scroll', mark, { passive: true });
    mark();
  }

  // ---- 日本人所属チームのみ ----
  const jp = $('#jpOnly');
  const applyJp = () => {
    document.body.classList.toggle('jp-only', jp.checked);
    $$('.grid').forEach((g) => g.classList.toggle('no-jp', !g.querySelector('.card[data-jp="1"]')));
    $$('.comp-section, .round-group').forEach((s) => s.classList.toggle('no-jp', !s.querySelector('.card[data-jp="1"]')));
    $$('.section-title.sub').forEach((h) => { const g = h.nextElementSibling; h.classList.toggle('no-jp', !!g && g.classList.contains('no-jp')); });
  };
  if (jp) {
    jp.checked = store.get('jpOnly') === '1';
    jp.addEventListener('change', () => { store.set('jpOnly', jp.checked ? '1' : '0'); applyJp(); });
    applyJp();
  }

  // ---- 前回の訪問以降の新着: 大会タブの色と、新着一覧の枠 ----
  const lastVisit = store.get('lastVisit');
  if (lastVisit) {
    $$('.tab[data-latest]').forEach((t) => t.classList.toggle('new', !!t.dataset.latest && t.dataset.latest > lastVisit));
    $$('.new-item').forEach((x) => x.classList.toggle('unseen', x.dataset.pub > lastVisit));
  }
  // 前回の訪問日時はトップページ・週ごとのページを離れるときに記録（ブラウザ内のみ）
  // 大会ごとの新着（.league-new）では記録しない（トップページの新着の印が消えないように）
  if (($('.new-view') && !$('.league-new')) || $('.week-view')) addEventListener('pagehide', () => store.set('lastVisit', new Date().toISOString()));

  // ---- 週ごと表示: 大会タブ ----
  const week = $('.week-view');
  if (week) {
    const tabs = $$('.tab[data-tab]', week);
    const select = (id, push) => {
      if (!tabs.some((t) => t.dataset.tab === id)) id = week.dataset.defaultTab;
      tabs.forEach((t) => t.classList.toggle('active', t.dataset.tab === id));
      $$('.panel', week).forEach((p) => (p.hidden = p.dataset.panel !== id));
      $$('.seg-link', week).forEach((a) => (a.hidden = a.dataset.forTab !== id));
      const panel = $(`.panel[data-panel="${id}"]`, week);
      $('#weekSub').textContent = panel?.dataset.sub || '';
      // 左右の切り替え: その大会のハイライトがある前後の週へ。新着タブでは週の切り替えを隠す
      const noWeek = panel?.dataset.noweek === '1';
      $('.week-nav', week).classList.toggle('no-week', noWeek);
      $('.toolbar .seg', week).hidden = noWeek;
      for (const [sel, key] of [['#weekPrev', 'prev'], ['#weekNext', 'next']]) {
        const a = $(sel, week);
        const url = panel?.dataset[key];
        a.classList.toggle('disabled', !url);
        if (url) a.setAttribute('href', url);
        else a.setAttribute('href', '#');
      }
      if (push) history.replaceState(null, '', '#' + id);
      $('.tab.active', week)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    tabs.forEach((t) => t.addEventListener('click', () => select(t.dataset.tab, true)));
    select(location.hash.slice(1) || week.dataset.defaultTab, false);
  }

  // ---- 節ごと表示 ----
  const rv = $('.round-view');
  if (rv) {
    const panels = $$('.round-panel', rv);
    let cur = Number(rv.dataset.defaultRound) || 0;
    const fromHash = panels.findIndex((p) => '#' + encodeURIComponent(p.dataset.label) === location.hash);
    if (fromHash >= 0) cur = fromHash;
    const show = () => {
      panels.forEach((p, i) => (p.hidden = i !== cur));
      $('#roundSelect').value = String(cur);
      $('[data-action="round-prev"]').disabled = cur <= 0;
      $('[data-action="round-next"]').disabled = cur >= panels.length - 1;
      if (panels[cur]) history.replaceState(null, '', '#' + encodeURIComponent(panels[cur].dataset.label));
    };
    rv.addEventListener('click', (e) => {
      if (e.target.closest('[data-action="round-prev"]') && cur > 0) { cur--; show(); }
      if (e.target.closest('[data-action="round-next"]') && cur < panels.length - 1) { cur++; show(); }
    });
    $('#roundSelect').addEventListener('change', (e) => { cur = Number(e.target.value); show(); });
    show();
  }
  $$('select[data-action="navigate"]').forEach((s) => s.addEventListener('change', () => (location.href = s.value)));

  // ---- 視聴済みの記録（このブラウザ内のみ）: サムネイル・再生ボタン・他の配信元を押した試合 ----
  const WATCHED = 'watched';
  const watched = new Set((store.get(WATCHED) || '').split(',').filter(Boolean));
  const markWatched = (card) => {
    const id = card.dataset.id;
    if (!id) return;
    card.classList.add('watched');
    if (watched.has(id)) return;
    watched.add(id);
    store.set(WATCHED, [...watched].slice(-3000).join(','));
  };
  $$('.card').forEach((c) => c.classList.toggle('watched', watched.has(c.dataset.id)));
  document.addEventListener('click', (e) => {
    const link = e.target.closest('[data-watch]');
    const card = link?.closest('.card');
    if (card) markWatched(card);
  });
  // 中クリック（新しいタブで開く）も記録
  document.addEventListener('auxclick', (e) => {
    const card = e.target.closest('[data-watch]')?.closest('.card');
    if (card && e.button === 1) markWatched(card);
  });

  // ---- 再生（カード内で埋め込み再生） ----
  const play = (card) => {
    const id = card.dataset.id;
    markWatched(card);
    if (card.dataset.embed !== '1') { open(`https://www.youtube.com/watch?v=${id}`, '_blank', 'noopener'); return; }
    const thumb = $('.thumb', card);
    if ($('iframe', thumb)) return;
    const f = document.createElement('iframe');
    f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.allowFullscreen = true;
    f.title = 'ハイライト動画';
    thumb.replaceChildren(f);
  };
  // チームページ: 大会ごとに 新着順（新しい順）/ 節順（シーズン・節の古い順）を切り替え
  const sortGroup = (btn) => {
    const seg = btn.closest('.seg');
    const grid = seg.closest('.group-head').nextElementSibling;
    const key = btn.dataset.sort;
    seg.querySelectorAll('button').forEach((b) => { b.classList.toggle('seg-on', b === btn); b.setAttribute('aria-pressed', String(b === btn)); });
    const items = [...grid.children];
    items.sort((x, y) => key === 'new' ? y.dataset.new.localeCompare(x.dataset.new) : x.dataset.round.localeCompare(y.dataset.round));
    grid.append(...items);
  };
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const card = btn.closest('.card');
    const a = btn.dataset.action;
    if (a === 'play' && card) play(card);
    if (a === 'sort') sortGroup(btn);
  });
  document.documentElement.classList.remove('js-loading');
})();
