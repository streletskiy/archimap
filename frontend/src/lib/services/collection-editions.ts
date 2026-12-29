import type { BuildingList } from '$shared/types/building-lists';

const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
const numerals: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };

function tokens(value = ''): string[] {
  return value.replaceAll('№', ' ').normalize('NFKC').toLowerCase().replaceAll('ё', 'е')
    .match(/\p{L}+|\d+/gu) ?? [];
}

function editionNumber(token: string): string | undefined {
  if (/^\d+$/.test(token)) return token.replace(/^0+(?=\d)/, '');
  const roman = token.replaceAll('х', 'x').replaceAll('і', 'i');
  if (!roman || !/^m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/.test(roman)) return undefined;
  let total = 0;
  for (let i = 0; i < roman.length; i++) {
    const value = numerals[roman[i]];
    total += value < numerals[roman[i + 1]] ? -value : value;
  }
  return String(total);
}

function periodYears(period = ''): number[] {
  const years: number[] = [];
  for (const match of period.matchAll(/\b([1-9]\d{3})(?:\s*[-–—/]\s*(\d{2})(?![-/]\d))?\b/g)) {
    const start = Number(match[1]);
    years.push(start);
    if (match[2]) {
      // Short seasons such as 2022–24 and 1999/01.
      const end = start - start % 100 + Number(match[2]);
      if (end > start) years.push(end);
      else if (start % 100 >= 90 && Number(match[2]) < 10) years.push(end + 100);
    }
  }
  return years;
}

export function sortEditions(lists: BuildingList[]): BuildingList[] {
  return lists.map(list => ({
    list,
    year: Math.max(0, ...periodYears(list.period)),
    number: tokens(list.edition).map(editionNumber).find(Boolean) ?? ''
  })).sort((a, b) =>
    b.year - a.year ||
    collator.compare(b.number, a.number) ||
    collator.compare(b.list.edition || '', a.list.edition || '') ||
    collator.compare(a.list.title, b.list.title) ||
    a.list.id.localeCompare(b.list.id, 'en')
  ).map(({ list }) => list);
}

export function matchesEdition(list: BuildingList, query: string, categoryTitle = ''): boolean {
  const terms = tokens(query);
  if (!terms.length) return true;
  const edition = tokens(list.edition);
  const numbers = new Set(edition.map(editionNumber).filter(Boolean));
  const text = tokens([list.title, categoryTitle, list.period].join(' '));
  const years = periodYears(list.period);
  return terms.every(term => {
    const number = editionNumber(term);
    if (number && numbers.has(number)) return true;
    if (/^\d+$/.test(term)) return text.includes(term) || years.includes(Number(term));
    return text.some(word => word.includes(term)) ||
      edition.some(word => number ? word === term : word.includes(term));
  });
}
