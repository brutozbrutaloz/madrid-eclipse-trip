import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, applyCommand } from '../src/commands.js';

const fixture = {
  trip: { title: 'Madrid' },
  days: [{ date: '2026-08-12', events: [{ id: 'old', start: '10:00', end: '11:00', title: 'Alt', place: 'Madrid', note: '', cost: 0, lat: 40.4, lon: -3.7, type: 'activity', durationMinutes: 60 }] }]
};

test('parses an add command with German pipe syntax', () => {
  const command = parseCommand('/add 2026-08-12|12:00|13:00|Picknick|Guadalajara|Wasser mitnehmen|4|40.63|-3.16');
  assert.equal(command.kind, 'add');
  assert.equal(command.event.title, 'Picknick');
  assert.equal(command.event.cost, 4);
});

test('add produces a new immutable event with a stable id', () => {
  const command = parseCommand('/add 2026-08-12|12:00|13:00|Picknick|Guadalajara|Wasser|4|40.63|-3.16');
  const updated = applyCommand(fixture, command);
  assert.equal(fixture.days[0].events.length, 1);
  assert.equal(updated.days[0].events.length, 2);
  assert.match(updated.days[0].events[1].id, /^telegram-/);
});

test('edit updates an existing event and recalculates duration', () => {
  const command = parseCommand('/edit old|09:30|10:45|Neu|Retiro|Früh los|0|40.41|-3.68');
  const updated = applyCommand(fixture, command);
  const event = updated.days[0].events[0];
  assert.equal(event.title, 'Neu');
  assert.equal(event.durationMinutes, 75);
});

test('delete removes only the addressed event', () => {
  const updated = applyCommand(fixture, parseCommand('/delete old'));
  assert.equal(updated.days[0].events.length, 0);
});

test('rejects invalid time windows', () => {
  assert.throws(() => parseCommand('/add 2026-08-12|13:00|12:00|Falsch|Madrid|x|0|40|-3'), /Zeitfenster/);
});
