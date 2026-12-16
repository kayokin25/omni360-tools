import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('./omnilib.js');
const M = require('./masterad-core.js');

/* ── Самодостаточная проверка: «% выполнения» (E3/F3 свода) — проценты 0.0% ── */
{
  const assert = (await import('node:assert/strict')).default;
  const day = new Date(2026, 6, 15);
  const facts = [{ city: 'Москва', type: 'CITYBOARD', gid: 'g1', address: 'a', day, contacts: 100, spent: 50 }];
  const plan = { days: 1, cityOrder: ['Москва'], byCity: new Map([['Москва', { budget: 200, ots: 400 }]]) };
  const withPlan = M.buildReport(facts, plan, { campaignName: 'T' }).sheets[0].rows[2];
  assert.equal(withPlan[3], '% выполнения');
  for (const i of [4, 5]) {
    assert.equal(withPlan[i].s, L.S.PCT, 'стиль процента на ячейке ' + i);
    assert.ok(withPlan[i].v > 0 && withPlan[i].v < 1, 'значение — доля, не процент');
  }
  // Сверяем с самим STYLES_XML (он вшит в writeXlsx): процент — последний xf, старый последний (INT) не сдвинут.
  const blob = await L.writeXlsx([{ name: 'a', rows: [['x']] }]);
  const zip = await L.zipOpen(L.blobSource(blob));
  const stylesEntry = zip.entries.find(e => e.name.replace(/^\/+/, '') === 'xl/styles.xml');
  const styles = new TextDecoder().decode(await L.zipRead(zip, stylesEntry));
  const xfs = /<cellXfs count="(\d+)">(.*?)<\/cellXfs>/s.exec(styles);
  const list = xfs[2].match(/<xf [^>]*>/g);
  assert.equal(Number(xfs[1]), list.length, 'count cellXfs совпадает с числом xf');
  assert.equal(L.S.PCT, list.length - 1, 'процент — последний xf');
  assert.match(list[L.S.PCT], /numFmtId="168"/);
  assert.match(list[L.S.INT], /numFmtId="167"/);
  assert.match(styles, /<numFmt numFmtId="168" formatCode="0\.0%"\/>/);
  // Нулевой план: ячеек E3/F3 нет вовсе.
  const zero = M.buildReport(facts, { days: 1, cityOrder: ['Москва'], byCity: new Map([['Москва', { budget: 0, ots: 0 }]]) }, { campaignName: 'T' }).sheets[0].rows[2];
  assert.ok(zero[4] == null && zero[5] == null, 'при нулевом плане ячейки процента не пишутся');
  const noPlan = M.buildReport(facts, null, { campaignName: 'T' }).sheets[0].rows;
  assert.ok(noPlan.every(r => r.length <= 4), 'без плана колонок плана нет');
  console.log('[0] % выполнения: ок');
}

/* ── Общий план: строка «Москва и Московская область» покрывает города региона (№179) ── */
{
  const assert = (await import('node:assert/strict')).default;
  require('./city-regions.js'); require('./ssk-core.js');
  const f = (city, d, contacts) => ({ city, type: 'BILLBOARD', gid: city, address: 'a', day: new Date(2026, 11, d),
    hour: 8, timeStr: '  08:00:00', timeMinStr: '  08:00', contacts, spent: 50 });
  const facts = [f('Москва', 12, 100), f('Реутов', 12, 10), f('Химки', 13, 1), f('Казань', 13, 5)];
  const planOf = (...rows) => ({ days: 20, cityOrder: rows, byCity: new Map(rows.map(r => [r, { budget: 2000, ots: 4000 }])) });
  const run = plan => M.buildReport(facts, plan, { campaignName: 'T' });
  const heads = rep => rep.sheets[0].rows.slice(4).filter(r => typeof r[0].v === 'string').map(r => r[0].v);
  for (const row of ['Москва и Московская область', 'Москва и МО', 'Московская область, Москва']) {
    const rep = run(planOf(row));
    assert.deepEqual(heads(rep), [row, 'Казань'], row);
    assert.equal(rep.stats.planBudget, 200, 'план суток — раз на день, а не на каждый город');
    assert.equal(rep.sheets[0].rows[5][2].v, 110, 'контакты Москвы и Реутова за 12.12 сложены');
    assert.equal(rep.sheets[0].rows[5][4].v, 100);
    assert.deepEqual(rep.stats.noPlanCities, ['Казань']);
    assert.equal(rep.stats.cities, 4);
    assert.equal(rep.sheets[3].rows[2].at(-1).v, 2, 'свод по минутам — теми же блоками');
    assert.deepEqual(rep.sheets[1].rows.slice(1).map(r => r[2]), ['Москва', 'Реутов', 'Химки', 'Казань'], 'в «Отчете» город свой');
  }
  // Как города пишет статистика DSP (РК 8876), а не лист «АП».
  const dsp = ['городской округ Реутов', 'Городское поселение Видное', 'городской округ Балашиха', 'городской округ Котельники',
    'городской округ Красногорск', 'городской округ Мытищи', 'Одинцовский городской округ', 'поселение Московский', 'Щёлково'];
  assert.deepEqual(M.buildReport(dsp.map(c => f(c, 12, 1)), planOf('Москва и Московская область'), {}).stats.noPlanCities, []);
  // План по городам — как раньше: у Реутова плана Москвы нет; свой город важнее региона.
  assert.deepEqual(heads(run(planOf('Москва', 'Казань'))), ['Москва', 'Казань', 'Реутов', 'Химки']);
  assert.deepEqual(heads(run(planOf('Московская область', 'Химки', 'Москва'))), ['Московская область', 'Химки', 'Москва', 'Казань']);
  assert.deepEqual(heads({ sheets: [{ rows: [[]].concat([[], [], []], run(null).sheets[0].rows.slice(1)) }] }), ['Казань', 'Москва', 'Реутов', 'Химки'].sort());
  console.log('[0] общий план на регион: ок');
}

async function fileSource(p) {
  const fh = await fs.open(p, 'r');
  const st = await fh.stat();
  return {
    size: st.size, name: path.basename(p),
    async slice(start, end) {
      const s = Math.max(0, start), e = Math.min(st.size, end);
      if (e <= s) return new Uint8Array(0);
      const buf = Buffer.allocUnsafe(e - s);
      const { bytesRead } = await fh.read(buf, 0, e - s, s);
      return new Uint8Array(buf.buffer, buf.byteOffset, bytesRead);
    },
    close: () => fh.close()
  };
}

const ZIP = 'C:/Users/tuefr/Downloads/Statistika_pokazov_Go_Vmiestie_update_872089725890443243.zip';
const PLAN = 'C:/Users/tuefr/OneDrive/Desktop/работа/МП_MasterAd_Яндекс_Go_вар3_15.07-31.08_2026.xlsx';

console.log('[1/4] Читаю план (МП)...');
const planSrc = await fileSource(PLAN);
const planFile = { name: 'plan.xlsx' };
const origBlobSource = L.blobSource;
L.blobSource = function (f) { return f === planFile ? planSrc : origBlobSource(f); };
const plan = await M.loadPlan(planFile);
console.log('      дней:', plan.days, 'города:', plan.cityOrder, [...plan.byCity.entries()]);
await planSrc.close();

console.log('\n[2/4] Читаю статистику из zip (45 МБ, 7 частей)...');
const t0 = Date.now();
const zipSrc = await fileSource(ZIP);
let lastTick = 0;
const { rawRows, skipped } = await M.collectStatRows({ kind: 'zip', source: zipSrc }, (done, total, name) => {
  const now = Date.now();
  if (now - lastTick > 500) { lastTick = now; process.stdout.write(`      ...${done}/${total} ${name}\r\n`); }
});
console.log(`      строк прочитано: ${rawRows.length} за ${((Date.now() - t0) / 1000).toFixed(1)}с`);
if (skipped.length) console.log('      пропущено:', skipped);
await zipSrc.close();

console.log('\n[3/4] Собираю факты...');
const t1 = Date.now();
// таблица замены нулей OTS — из переписки с клиентом
const zeroMap = new Map([
  ['казань CITYFORMAT', 16], ['казань BILLBOARD', 50],
  ['нижний новгород CITYFORMAT', 25], ['нижний новгород BILLBOARD', 33],
  ['санкт-петербург BILLBOARD', 34],
  ['химки CITYBOARD', 73]
]);
const { facts, stats } = M.buildFacts(rawRows, { zeroMap, dateFrom: null, dateTo: null });
console.log(`      факты: ${JSON.stringify(stats)} за ${((Date.now() - t1) / 1000).toFixed(1)}с`);

console.log('\n[4/4] Строю отчёт...');
const t2 = Date.now();
const rep = M.buildReport(facts, plan, { campaignName: 'Яндекс GO Тариф Вместе' });
console.log(`      статистика: ${JSON.stringify(rep.stats)} за ${((Date.now() - t2) / 1000).toFixed(1)}с`);

console.log('\n--- свод (первые 25 строк) ---');
for (const r of rep.sheets[0].rows.slice(0, 25)) {
  console.log('   ' + r.map(c => (c && typeof c === 'object' ? c.v : c)).join(' | '));
}

console.log('\n--- Отчет (первые 5 строк) ---');
for (const r of rep.sheets[1].rows.slice(0, 5)) {
  console.log('   ' + r.map(c => (c && typeof c === 'object' ? c.v : c)).join(' | '));
}

console.log('\n--- Отчет по минутам (первые 5 строк) ---');
for (const r of rep.sheets[2].rows.slice(0, 5)) {
  console.log('   ' + r.map(c => (c && typeof c === 'object' ? c.v : c)).join(' | '));
}

console.log('\n--- свод по минутам: заголовок (первые 10 и последние 5 колонок) ---');
const head4 = rep.sheets[3].rows[0];
console.log('   первые:', head4.slice(0, 10));
console.log('   последние:', head4.slice(-5));
console.log('--- свод по минутам: первая city-группа + первый день ---');
console.log('   ', rep.sheets[3].rows[1].slice(0, 5).map(c => c && c.v));
console.log('   ', rep.sheets[3].rows[2].slice(0, 5).map(c => c && (c.v instanceof Date ? c.v.toISOString() : c.v)));

console.log('\n--- Лист2 (первые 10 строк) ---');
for (const r of rep.sheets[4].rows.slice(0, 10)) {
  console.log('   ' + r.map(c => (c && typeof c === 'object' ? (c.v instanceof Date ? c.v.toISOString().slice(0,10) : c.v) : c)).join(' | '));
}

console.log('\nЗаписываю out_masterad.xlsx (со сжатием)...');
const t3 = Date.now();
let lastPct = -1;
const blob = await L.writeXlsxDeflate(rep.sheets, (i, n, name) => {
  const pct = Math.floor((i / n) * 100);
  if (pct !== lastPct) { lastPct = pct; process.stdout.write(`      ...${i}/${n} ${name}\r\n`); }
});
await fs.writeFile('./out_masterad.xlsx', Buffer.from(await blob.arrayBuffer()));
console.log(`записано за ${((Date.now() - t3) / 1000).toFixed(1)}с, размер ${(await fs.stat('./out_masterad.xlsx')).size} байт`);
