// 通知の登録・変更・解除（設定はこのブラウザ内と、通知の宛先の保存先に置く）
(() => {
  const $ = (s) => document.querySelector(s);
  const KEY = 'pushPrefs';
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
  const favs = () => read('favTeams', []).map((f) => f.slug);
  // on: 登録中 / sent: 最後に送った内容（変わったときだけ送り直す）
  let prefs = { on: false, target: null, quietOn: true, from: '01:00', to: '08:00', sent: '', ...read(KEY, {}) };

  const ua = navigator.userAgent;
  const isIpad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const isIos = /iPhone|iPod/.test(ua) || isIpad;
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  const bell = $('#pushOpen'), dialog = $('#pushDialog'), form = $('#pushForm'), status = $('#pushStatus');
  const save = $('#pushSave'), off = $('#pushOff');
  const target = () => prefs.target ?? (favs().length ? 'fav' : 'all');

  const paint = () => {
    const denied = supported && Notification.permission === 'denied';
    const needHome = isIos && !standalone;
    bell.classList.toggle('on', prefs.on);
    bell.setAttribute('aria-label', prefs.on ? '通知の設定（受け取り中）' : '通知の設定');
    $('#pushIos').hidden = !needHome;
    if (isIpad) $('[data-ios-name]').textContent = 'iPad';
    const blocked = $('#pushBlocked');
    blocked.hidden = needHome || (supported && !denied);
    blocked.textContent = denied
      ? '通知がブロックされています。ブラウザや端末の設定で、このサイトの通知を許可してから開き直してください。'
      : isIos ? '通知を使うには、iOS 16.4 以降への更新が必要です。' : 'このブラウザは通知に対応していません。Chrome・Edge・Firefox・Safari の新しい版でお試しください。';
    form.hidden = needHome || !supported || denied;
    form.elements.target.value = target();
    $('#pushQuiet').checked = prefs.quietOn;
    $('#pushFrom').value = prefs.from;
    $('#pushTo').value = prefs.to;
    save.textContent = prefs.on ? '設定を保存' : '通知を受け取る';
    off.hidden = !prefs.on;
    hints();
  };
  const hints = () => {
    const n = favs().length;
    $('#pushFavCount').textContent = n ? `（${n}チーム）` : '';
    $('#pushNoFav').hidden = !(form.elements.target.value === 'fav' && !n);
    $('#pushTimes').hidden = !$('#pushQuiet').checked;
    $('#pushFrom').disabled = $('#pushTo').disabled = !$('#pushQuiet').checked;
  };

  const call = async (method, body) => {
    const res = await fetch('/api/push', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'うまくいきませんでした。時間をおいてもう一度お試しください');
  };
  const toBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const subscribe = async () => {
    await navigator.serviceWorker.register('/sw.js');
    const reg = await navigator.serviceWorker.ready;
    const cur = await reg.pushManager.getSubscription();
    if (cur) return cur;
    const res = await fetch('/api/push');
    if (!res.ok) throw new Error('通知の準備ができませんでした。時間をおいてもう一度お試しください');
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes((await res.json()).key) });
  };
  /** 条件が変わっていれば送る */
  const send = async (sub) => {
    const body = { subscription: sub.toJSON(), target: target(), favs: target() === 'fav' ? favs() : [], quiet: prefs.quietOn ? { from: prefs.from, to: prefs.to } : null };
    const sent = JSON.stringify([sub.endpoint, body.target, body.favs, body.quiet]);
    if (prefs.sent === sent) return;
    await call('POST', body);
    prefs.sent = sent;
  };

  // 処理中はボタンを押せなくし、終わったあとも少し待つ（連打よけ。受付側でも回数を制限している）
  const busy = async (fn) => {
    if (save.disabled) return;
    save.disabled = off.disabled = true;
    status.className = 'push-status';
    status.textContent = '処理しています…';
    try { status.textContent = await fn(); }
    catch (e) { status.className = 'push-status bad'; status.textContent = e.name === 'NotAllowedError' ? '通知が許可されませんでした。' : e.message; }
    paint();
    setTimeout(() => { save.disabled = off.disabled = false; }, 2000);
  };

  bell.addEventListener('click', () => { status.textContent = ''; paint(); dialog.showModal(); });
  $('#pushClose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  form.addEventListener('change', hints);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if ($('#pushQuiet').checked && $('#pushFrom').value === $('#pushTo').value) {
      status.className = 'push-status bad'; status.textContent = '開始と終了を別の時刻にしてください。'; return;
    }
    // 許可の確認は、押した直後でないと出せないブラウザがあるため最初に行う
    const allowed = Notification.requestPermission();
    const next = { target: form.elements.target.value, quietOn: $('#pushQuiet').checked, from: $('#pushFrom').value || prefs.from, to: $('#pushTo').value || prefs.to };
    busy(async () => {
      if ((await allowed) !== 'granted') throw new Error('通知が許可されませんでした。');
      const before = prefs;
      prefs = { ...prefs, ...next };
      try { await send(await subscribe()); } catch (err) { prefs = before; throw err; }
      const first = !before.on;
      prefs.on = true;
      write(prefs);
      return first ? '登録しました。確認の通知が届きます。' : '設定を保存しました。';
    });
  });
  off.addEventListener('click', () => busy(async () => {
    const sub = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription();
    if (sub) { await call('DELETE', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
    prefs = { ...prefs, on: false, sent: '' };
    write(prefs);
    return '通知を解除しました。';
  }));

  // お気に入りの変更や、ブラウザ側で宛先が変わったときに合わせる
  const sync = async () => {
    if (!prefs.on || !supported) return;
    if (Notification.permission !== 'granted') { prefs.on = false; prefs.sent = ''; write(prefs); paint(); return; }
    try { await send(await subscribe()); write(prefs); } catch {} // 失敗したら次に開いたときにやり直す
  };
  let timer;
  document.addEventListener('favchange', () => { clearTimeout(timer); timer = setTimeout(sync, 4000); });
  paint();
  sync();
})();
