// Telegram commands for the owner: the PC asks Telegram for new messages itself (long polling), so no public address is needed.
// Only a private chat with the owner is answered; everyone else is ignored without a reply.
const wait = ms => new Promise(r => setTimeout(r, ms));

/** get() → { token, chatId }; call(method, body, token, { signal }); status() → HTML text */
export function createTgBot({ get, call, status, pollSec = 25, idleMs = 5000, now = Date.now }) {
  const B = { error: null, lastChat: null, running: false };
  let paused = 0, ctrl = null, token = '', offset = 0, stopped = false;
  const HELP = 'Команды:\n/status — что сейчас работает на ПК\n\nСигналы и алерты цены приходят сюда сами, пока Pandich Lab запущен.';

  async function onMessage(m, t) {
    if (!m || !m.chat || !m.from) return;
    if (m.chat.type === 'private') B.lastChat = { token: t.token, id: m.chat.id, title: [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ') || m.chat.username || String(m.chat.id) };
    // in a private chat the chat id is the person's own Telegram ID
    if (m.chat.type !== 'private' || String(m.from.id) !== String(t.chatId) || String(m.chat.id) !== String(t.chatId)) return;
    if (now() / 1000 - m.date > 120) return; // sent while the PC was off: the answer would be out of place
    const cmd = String(m.text || '').trim().split(/[\s@]/)[0].toLowerCase();
    const text = cmd === '/status' ? await status() : cmd === '/start' || cmd === '/help' ? HELP : null;
    if (text) await call('sendMessage', { chat_id: t.chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }, t.token);
  }
  async function loop() {
    let fails = 0;
    while (!stopped) {
      const t = get();
      if (paused || !t.token || !t.chatId) { B.running = false; await wait(paused ? 200 : idleMs); continue; }
      if (t.token !== token) { token = t.token; offset = 0; call('setMyCommands', { commands: [{ command: 'status', description: 'Что сейчас работает на ПК' }] }, token).catch(() => { /* only a hint in the menu */ }); }
      const c = ctrl = new AbortController();
      let late = false;
      const timer = setTimeout(() => { late = true; c.abort(); }, (pollSec + 10) * 1000); // a dead connection never answers
      try {
        const ups = await call('getUpdates', { offset, timeout: pollSec, allowed_updates: ['message'] }, token, { signal: c.signal });
        B.running = true; B.error = null; fails = 0;
        for (const u of ups) { offset = u.update_id + 1; try { await onMessage(u.message, t); } catch (e) { console.log(`telegram: ${e.message}`); } }
      } catch (e) {
        if (c.signal.aborted && !late) continue;
        B.running = false; fails++;
        const msg = /conflict/i.test(e.message) ? 'этого бота уже опрашивает другая программа' : e.message;
        if (msg !== B.error) console.log(`telegram commands: ${msg}`);
        B.error = msg; await wait(Math.min(60000, 3000 * 2 ** Math.min(5, fails)));
      } finally { clearTimeout(timer); }
    }
  }
  loop();
  return {
    state: B,
    pause() { paused++; if (ctrl) ctrl.abort(); }, // «Найти чат» reads the same queue
    resume() { paused = Math.max(0, paused - 1); },
    stop() { stopped = true; if (ctrl) ctrl.abort(); },
  };
}
