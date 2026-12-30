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

  // ---- 前回の訪問以降の新着: 大会タブの色と、新着一覧の枠。動画の公開日時ではなく、サイトに載った日時で比べる ----
  const lastVisit = store.get('lastVisit');
  if (lastVisit) {
    $$('.tab[data-latest]').forEach((t) => t.classList.toggle('new', !!t.dataset.latest && t.dataset.latest > lastVisit));
    $$('.new-item').forEach((x) => x.classList.toggle('unseen', x.dataset.added > lastVisit));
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
  // 見出し（結果が分かることがある）: ボタンを押すと開閉。ほかの場所を押すと閉じる
  const closeHeadlines = (except) => $$('.hl-btn[aria-expanded="true"]').forEach((b) => { if (b !== except) b.setAttribute('aria-expanded', 'false'); });
  // iPhone は余白を押しても click が届かないので、閉じる方は pointerdown で受ける
  document.addEventListener('pointerdown', (e) => closeHeadlines(e.target.closest('.hl-btn')));
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.hl-btn');
    if (!btn) return;
    closeHeadlines(btn);
    btn.setAttribute('aria-expanded', String(btn.getAttribute('aria-expanded') !== 'true'));
  });
  // ---- お気に入りのチーム（このブラウザ内のみ）: ☆ボタンで登録・解除 ----
  const FAV = 'favTeams';
  const loadFav = () => { try { return JSON.parse(store.get(FAV) || '[]'); } catch { return []; } };
  let favs = loadFav();
  const isFav = (slug) => favs.some((f) => f.slug === slug);
  const paintFav = () => $$('.fav-btn').forEach((b) => {
    const on = isFav(b.dataset.fav);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'お気に入りから外す' : 'お気に入りに登録';
    b.setAttribute('aria-label', `${b.dataset.favName} を${on ? 'お気に入りから外す' : 'お気に入りに登録'}`);
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.fav-btn');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const slug = b.dataset.fav;
    favs = isFav(slug) ? favs.filter((f) => f.slug !== slug) : [...favs, { slug, name: b.dataset.favName, logo: b.dataset.favLogo || '' }];
    store.set(FAV, JSON.stringify(favs));
    paintFav();
    document.dispatchEvent(new Event('favchange')); // 通知の対象も合わせる（push.js）
  }, true);
  paintFav();

  // ---- お気に入りタブ: 登録したチームのページから試合を集め、新しい順に表示 ----
  const favView = $('.fav-view');
  if (favView) {
    const grid = $('#favGrid'), filter = $('#favFilter'), sub = $('#favSub');
    const LIMIT = 60;
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    (async () => {
      $('#favEmpty').hidden = favs.length > 0;
      if (!favs.length) { $('#favLoading').hidden = true; return; }
      const items = new Map(); // 動画 ID → { el, at, teams }
      await Promise.all(favs.map(async (f) => {
        try {
          const html = await (await fetch(`/t/${f.slug}/`)).text();
          const doc = new DOMParser().parseFromString(html, 'text/html');
          for (const it of doc.querySelectorAll('.sort-item')) {
            const card = it.querySelector('.card');
            const id = card?.dataset.id;
            if (!id) continue;
            const cur = items.get(id) ?? { el: card, at: it.dataset.new, teams: new Set() };
            cur.teams.add(f.slug);
            items.set(id, cur);
          }
        } catch {}
      }));
      $('#favLoading').hidden = true;
      let active = '';
      const show = () => {
        const list = [...items.values()].filter((x) => !active || x.teams.has(active)).sort((a, b) => b.at.localeCompare(a.at));
        const shown = active ? list : list.slice(0, LIMIT);
        grid.replaceChildren(...shown.map((x) => {
          const card = document.importNode(x.el, true);
          // チームページのカードには大会名がないため付け足す
          const meta = $('.card-meta', card);
          if (meta && !$('.comp', meta) && card.dataset.comp) meta.insertAdjacentHTML('afterbegin', `<span class="comp">${esc(card.dataset.comp)}</span>`);
          card.classList.toggle('watched', watched.has(card.dataset.id));
          return card;
        }));
        sub.textContent = active
          ? `${favs.find((f) => f.slug === active)?.name ?? ''} ${list.length}試合`
          : `${favs.length}チームの新しいハイライト ${shown.length}試合`;
        $$('.fav-chip', filter).forEach((c) => c.classList.toggle('on', c.dataset.team === active));
        if (jp) applyJp();
      };
      filter.innerHTML = `<button type="button" class="fav-chip" data-team="">すべて</button>` +
        favs.map((f) => `<button type="button" class="fav-chip" data-team="${esc(f.slug)}">${f.logo ? `<img src="${esc(f.logo)}" alt="" width="18" height="18" referrerpolicy="no-referrer">` : ''}${esc(f.name)}</button>`).join('') +
        `<span class="fav-note">解除はチームページ・順位表・日本人選手一覧の ★ から</span>`;
      filter.addEventListener('click', (e) => { const c = e.target.closest('.fav-chip'); if (c) { active = c.dataset.team; show(); } });
      show();
      setHeights();
    })();
  }

  document.documentElement.classList.remove('js-loading');
})();
