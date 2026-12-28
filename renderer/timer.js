// Pomodoro and stopwatch glue. The rules (phases, logging) live in domain.js; this file starts and
// stops them, ticks the visible clocks once a second, and asks the main process to raise a
// notification when the current phase ends (the main process owns that alarm).
(function () {
  const D = window.KanbanDomain;
  const { t } = window.KanbanI18n;

  let ctx = null; // { getState, commit, api, onTick }
  let interval = null;

  function init(context) {
    ctx = context;
    // A state loaded from disk may have phases that ended while the app was closed.
    handleDue(false);
    sync();
  }

  function cardTitle(cardId) {
    const hit = D.findCard(ctx.getState(), cardId);
    return hit ? hit.card.title : '';
  }

  function alarmFor(timer) {
    if (!timer || timer.kind !== 'pomodoro' || !timer.phaseEndsAt) return null;
    const title = cardTitle(timer.cardId);
    const p = ctx.getState().settings.pomodoro;
    if (timer.phase === 'work') {
      const longNext = (timer.completed + 1) % p.longEvery === 0;
      return { at: timer.phaseEndsAt, title: t('timer.workDone', { title }), body: t('timer.takeBreak', { n: longNext ? p.long : p.short }) };
    }
    return { at: timer.phaseEndsAt, title: t('timer.breakOver'), body: t('timer.backTo', { title }) };
  }

  /** Re-arms the main-process alarm and the 1 s ticker to match the current timer. */
  function sync() {
    const timer = ctx.getState().timer;
    ctx.api.scheduleTimer(alarmFor(timer));
    if (timer && !interval) {
      interval = setInterval(() => {
        const t = ctx.getState().timer;
        if (t && t.phaseEndsAt && Date.now() >= t.phaseEndsAt) handleDue(true);
        ctx.onTick();
      }, 1000);
    } else if (!timer && interval) {
      clearInterval(interval);
      interval = null;
    }
    ctx.onTick();
    // Any start, stop or phase change redraws an open detail drawer, whoever caused it.
    if (window.KanbanDetail && window.KanbanDetail.isOpen()) window.KanbanDetail.render();
  }

  function flash() {
    const strip = document.getElementById('strip');
    strip.classList.remove('flash');
    void strip.offsetWidth;
    strip.classList.add('flash');
    setTimeout(() => strip.classList.remove('flash'), 3000);
  }

  /** Applies phase ends that are due. `notify` = this happened live (flash the strip). */
  function handleDue(notify) {
    const events = D.advanceTimer(ctx.getState(), Date.now());
    if (!events.length) return events;
    ctx.commit({ board: true, history: false }); // timer logs are not undo steps
    if (notify) flash();
    sync();
    return events;
  }

  function start(cardId, kind) {
    D.startTimer(ctx.getState(), cardId, kind, Date.now());
    ctx.commit({ board: true, history: false }); // timer logs are not undo steps
    sync();
  }

  function stop() {
    D.stopTimer(ctx.getState(), Date.now());
    ctx.commit({ board: true, history: false }); // timer logs are not undo steps
    sync();
  }

  function next() {
    D.startNextPomodoro(ctx.getState(), Date.now());
    ctx.commit({ board: true, history: false }); // timer logs are not undo steps
    sync();
  }

  /** Text for the collapsed strip and the topbar chip, or null when idle. */
  function label(now) {
    const t = ctx.getState().timer;
    if (!t) return null;
    const title = cardTitle(t.cardId);
    if (t.kind === 'stopwatch') return { text: `⏱ ${D.formatClock(D.timerDisplayMs(t, now))} · ${title}`, isBreak: false };
    if (t.phase === 'work') return { text: `🍅 ${D.formatClock(D.timerDisplayMs(t, now))} · ${title}`, isBreak: false };
    if (t.phase === 'ready') return { text: window.KanbanI18n.t('timer.readyStrip'), isBreak: true };
    return { text: window.KanbanI18n.t('timer.onBreak', { clock: D.formatClock(D.timerDisplayMs(t, now)) }), isBreak: true };
  }

  window.KanbanTimer = { init, start, stop, next, sync, handleDue, label };
})();
