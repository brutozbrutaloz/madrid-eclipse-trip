import { applyCommand, formatDay, helpText, parseCommand } from './commands.js';

const jsonHeaders = { 'content-type': 'application/json; charset=utf-8' };

function allowed(env, userId) {
  return String(env.TELEGRAM_ALLOWED_USER_IDS || '').split(',').map(value => value.trim()).filter(Boolean).includes(String(userId));
}

function decodeBase64(value) {
  const bytes = Uint8Array.from(atob(value.replace(/\n/g, '')), char => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function encodeBase64(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

async function githubRequest(env, path, init = {}) {
  const response = await fetch(`https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/${path}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      'x-github-api-version': '2022-11-28',
      'user-agent': 'madrid-eclipse-telegram-bot',
      ...(init.headers || {})
    }
  });
  if (!response.ok) throw new Error(`GitHub ${response.status}: ${(await response.text()).slice(0, 220)}`);
  return response.json();
}

async function readPlan(env) {
  const branch = env.GITHUB_BRANCH || 'main';
  const file = await githubRequest(env, `contents/data/itinerary.json?ref=${encodeURIComponent(branch)}`);
  return { sha: file.sha, data: JSON.parse(decodeBase64(file.content)) };
}

async function writePlan(env, sha, data, actor) {
  const branch = env.GITHUB_BRANCH || 'main';
  return githubRequest(env, 'contents/data/itinerary.json', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      message: `Reiseplan via Telegram aktualisiert (${actor})`,
      content: encodeBase64(`${JSON.stringify(data, null, 2)}\n`),
      sha,
      branch
    })
  });
}

async function telegram(env, method, body) {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`Telegram ${response.status}: ${(await response.text()).slice(0, 180)}`);
  return response.json();
}

function normalizedText(text) {
  return String(text || '').replace(/^\/(\w+)@\w+/, '/$1');
}

async function answerMessage(env, message) {
  if (!message?.chat?.id || !message.text) return;
  const chatId = message.chat.id;
  const text = normalizedText(message.text);
  let command;
  try {
    command = parseCommand(text);
  } catch (error) {
    await telegram(env, 'sendMessage', { chat_id: chatId, text: `Fehler: ${error.message}\n\n${helpText}` });
    return;
  }

  if (command.kind === 'plan') {
    await telegram(env, 'sendMessage', { chat_id: chatId, text: `Euer aktueller Madrid-Plan:\n${env.SITE_URL}`, disable_web_page_preview: false });
    return;
  }
  if (command.kind === 'help' || command.kind === 'start') {
    await telegram(env, 'sendMessage', { chat_id: chatId, text: helpText });
    return;
  }

  const { sha, data } = await readPlan(env);
  if (command.kind === 'today' || command.kind === 'list') {
    const date = command.kind === 'today'
      ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
      : (command.date || data.days[0]?.date);
    await telegram(env, 'sendMessage', { chat_id: chatId, text: formatDay(data.days.find(day => day.date === date)) });
    return;
  }

  if (!allowed(env, message.from?.id)) {
    await telegram(env, 'sendMessage', { chat_id: chatId, text: 'Du darfst den Reiseplan ansehen, aber nicht ändern. Deine Telegram-ID muss in TELEGRAM_ALLOWED_USER_IDS stehen.' });
    return;
  }

  try {
    const next = applyCommand(data, command);
    await writePlan(env, sha, next, message.from?.username || message.from?.id || 'Telegram');
    const responseText = command.kind === 'delete'
      ? `Gelöscht: ${command.id}`
      : `Gespeichert: ${command.kind === 'add' ? command.event.title : command.id}\nDie Website wird jetzt über GitHub Pages aktualisiert: ${env.SITE_URL}`;
    await telegram(env, 'sendMessage', { chat_id: chatId, text: responseText, disable_web_page_preview: true });
  } catch (error) {
    await telegram(env, 'sendMessage', { chat_id: chatId, text: `Änderung fehlgeschlagen: ${error.message}` });
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return new Response(JSON.stringify({ ok: true, service: 'madrid-eclipse-bot' }), { headers: jsonHeaders });
    if (url.pathname !== '/telegram' || request.method !== 'POST') return new Response('Not found', { status: 404 });
    if (!env.TELEGRAM_WEBHOOK_SECRET || request.headers.get('x-telegram-bot-api-secret-token') !== env.TELEGRAM_WEBHOOK_SECRET) {
      return new Response('Forbidden', { status: 403 });
    }
    const update = await request.json();
    ctx.waitUntil(answerMessage(env, update.message || update.edited_message).catch(error => console.error(error)));
    return new Response(JSON.stringify({ ok: true }), { headers: jsonHeaders });
  }
};

export { answerMessage, readPlan, writePlan };
