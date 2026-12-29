const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');

async function loadCollectionEditions() {
  const modulePath = path.resolve('frontend/src/lib/services/collection-editions.ts');
  return import(pathToFileURL(modulePath).href);
}

function list(id: string, edition = '', period = '', title = 'Рейтинг') {
  return { id, edition, period, title, version: 1, categoryId: 'rating', published: true, description: '' };
}

test('sortEditions orders dated seasons by end year before undated editions and preserves input', async () => {
  const { sortEditions } = await loadCollectionEditions();
  const items = [
    list('a', '№ 25'),
    list('b', 'X', '2022 – 2024'),
    list('c', 'IX', '2023'),
    list('d', '№ 8', 'сезон 2021–25'),
    list('e', 'XII', '2022-01-03'),
    list('f', 'III', '1999/01'),
    list('g', 'IV', '2000')
  ];
  assert.deepEqual(sortEditions(items), [items[3], items[1], items[2], items[4], items[5], items[6], items[0]]);
  assert.deepEqual(items.map(item => item.id), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
});

test('sortEditions handles 20 editions, mixed Roman and decimal labels, and deterministic ties', async () => {
  const { sortEditions } = await loadCollectionEditions();
  const items = Array.from({ length: 20 }, (_, index) => list(String(index + 1), '№ ' + (index + 1)));
  items[3].edition = 'Ⅳ';
  items[8].edition = 'IX выпуск';
  items[13].edition = 'Выпуск XIV';
  items[19].edition = 'XX';
  assert.deepEqual(sortEditions(items), [...items].reverse());
  const a = list('a', 'II', '2024');
  const b = list('b', 'II', '2024');
  assert.deepEqual(sortEditions([b, a]), [a, b]);
});

test('matchesEdition searches exact numbers in both notations and combines terms across fields', async () => {
  const { matchesEdition } = await loadCollectionEditions();
  const item = list('a', 'XIV', '2022—24', 'Зелёный город');
  assert.equal(matchesEdition(item, '  '), true);
  assert.equal(matchesEdition(item, '2024 ЗЕЛЕН №14 ниж', 'Нижегородский рейтинг'), true);
  assert.equal(matchesEdition(item, '2022 – 2024'), true);
  assert.equal(matchesEdition(item, 'ⅩⅣ  город'), true);
  assert.equal(matchesEdition(item, '1'), false);
  assert.equal(matchesEdition(item, 'X'), false);
  assert.equal(matchesEdition(item, '14 2026'), false);
  assert.equal(matchesEdition(list('b', '№ 014'), 'xiv'), true);
  assert.equal(matchesEdition(list('c', 'IIX'), '8'), false);
});
