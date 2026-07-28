const PIPE_HELP = {
  add: '/add DATUM|START|ENDE|TITEL|ORT|NOTIZ|KOSTEN|LAT|LON',
  edit: '/edit ID|START|ENDE|TITEL|ORT|NOTIZ|KOSTEN|LAT|LON'
};

function minutes(value) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error(`Ungültige Uhrzeit: ${value}`);
  const [hours, mins] = value.split(':').map(Number);
  return hours * 60 + mins;
}

function validateWindow(start, end) {
  const durationMinutes = minutes(end) - minutes(start);
  if (durationMinutes <= 0) throw new Error('Das Zeitfenster muss vorwärts laufen.');
  return durationMinutes;
}

function number(value, label) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`${label} muss eine Zahl sein.`);
  return parsed;
}

function slug(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'termin';
}

function parseEvent(parts, offset = 0) {
  const [start, end, title, place, note, cost, lat, lon] = parts.slice(offset, offset + 8).map(value => value?.trim());
  if ([start, end, title, place, note, cost, lat, lon].some(value => value === undefined || value === '')) {
    throw new Error('Alle Felder werden benötigt. Nutze: ' + (offset ? PIPE_HELP.edit : PIPE_HELP.add));
  }
  return {
    start,
    end,
    title,
    place,
    note,
    cost: number(cost, 'Kosten'),
    lat: number(lat, 'Breitengrad'),
    lon: number(lon, 'Längengrad'),
    type: 'activity',
    durationMinutes: validateWindow(start, end)
  };
}

export function parseCommand(text) {
  const input = String(text || '').trim();
  const [name, ...rest] = input.split(/\s+/);
  const payload = rest.join(' ').trim();

  if (name === '/add') {
    const parts = payload.split('|');
    if (parts.length !== 9 || !/^\d{4}-\d{2}-\d{2}$/.test(parts[0].trim())) throw new Error(PIPE_HELP.add);
    const date = parts[0].trim();
    return { kind: 'add', date, event: parseEvent(parts, 1) };
  }

  if (name === '/edit') {
    const parts = payload.split('|');
    if (parts.length !== 9 || !parts[0].trim()) throw new Error(PIPE_HELP.edit);
    return { kind: 'edit', id: parts[0].trim(), event: parseEvent(parts, 1) };
  }

  if (name === '/delete') {
    if (!payload || payload.includes('|')) throw new Error('/delete ID');
    return { kind: 'delete', id: payload };
  }

  if (name === '/plan' || name === '/today' || name === '/help' || name === '/start') return { kind: name.slice(1) };
  if (name === '/list') return { kind: 'list', date: payload || null };
  throw new Error('Unbekannter Befehl. Nutze /help.');
}

function clone(data) {
  return JSON.parse(JSON.stringify(data));
}

export function applyCommand(data, command) {
  const next = clone(data);

  if (command.kind === 'add') {
    const day = next.days.find(item => item.date === command.date);
    if (!day) throw new Error(`Kein Reisetag für ${command.date}.`);
    const base = `telegram-${command.date}-${command.event.start.replace(':', '')}-${slug(command.event.title)}`;
    let id = base;
    let suffix = 2;
    const ids = new Set(next.days.flatMap(item => item.events.map(event => event.id)));
    while (ids.has(id)) id = `${base}-${suffix++}`;
    day.events.push({ id, ...command.event });
    day.events.sort((a, b) => a.start.localeCompare(b.start));
    next.updatedAt = new Date().toISOString();
    return next;
  }

  if (command.kind === 'edit') {
    for (const day of next.days) {
      const index = day.events.findIndex(event => event.id === command.id);
      if (index >= 0) {
        day.events[index] = { ...day.events[index], ...command.event, id: command.id };
        day.events.sort((a, b) => a.start.localeCompare(b.start));
        next.updatedAt = new Date().toISOString();
        return next;
      }
    }
    throw new Error(`Termin ${command.id} wurde nicht gefunden.`);
  }

  if (command.kind === 'delete') {
    for (const day of next.days) {
      const before = day.events.length;
      day.events = day.events.filter(event => event.id !== command.id);
      if (day.events.length !== before) {
        next.updatedAt = new Date().toISOString();
        return next;
      }
    }
    throw new Error(`Termin ${command.id} wurde nicht gefunden.`);
  }

  return next;
}

export function formatDay(day) {
  if (!day) return 'Für dieses Datum gibt es keinen Reisetag.';
  return [`${day.label} · ${day.date}`, ...day.events.map(event => `${event.start}–${event.end}  ${event.title} (${event.id})`)].join('\n');
}

export const helpText = [
  'Madrid-Plan aktualisieren:',
  '/plan – Website öffnen',
  '/today – heutiger Plan',
  '/list 2026-08-12 – Tag anzeigen',
  PIPE_HELP.add,
  PIPE_HELP.edit,
  '/delete ID',
  'Änderungen werden direkt in itinerary.json gespeichert und danach über GitHub Pages veröffentlicht.'
].join('\n');
