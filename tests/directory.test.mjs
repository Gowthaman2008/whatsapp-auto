import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parsePDF, duplicateOf, reviewReasons } from '../public/js/directory.js';

const fixtureName = 'Business_Directory_Part1.pdf';
const fixture = new URL('../public/data/' + fixtureName, import.meta.url);

test('the uploaded directory imports all 200 rows, with their text, destination URLs and source positions intact', async () => {
  const {rows, expected} = await parsePDF(new File([await readFile(fixture)], fixtureName));
  const seeded = JSON.parse(await readFile(new URL('../public/data/directory.json', import.meta.url), 'utf8'));
  assert.deepEqual(rows, seeded);
  assert.equal(expected, 200);
  assert.equal(rows.length, expected);
  assert.deepEqual(rows.map(row => row.row), Array.from({length: 200}, (_, i) => i + 1));
  assert.equal(rows[0].page, 2);
  assert.equal(rows.at(-1).page, 18);
  assert.equal(rows[0].name, 'Khani Acupuncture Clinic');
  assert.equal(rows.at(-1).name, 'Goodlife Clinic');
  assert.equal(rows[3].name, 'badhusa readymade And jewellers');
  assert.equal(rows[3].phone, '+91 422 435 7764');
  assert.equal(rows[3].whatsapp, 'https://wa.me/914224357764');
  assert.equal(rows[5].whatsapp, '');
  assert.equal(rows[5].phone, '');
  assert.equal(rows[5].pitched, '');
  assert.deepEqual(reviewReasons(rows[5]), ['Missing contact number']);
  assert.equal(rows.filter(row => row.map).length, 200);
  assert.equal(rows.filter(row => row.whatsapp).length, 146);
  assert.equal(rows.filter(row => reviewReasons(row).length).length, 54);

  // Check each visible column against the separately embedded row transcription.
  // Meta link text is read as data; these tests never request its destination.
  for (const row of rows) {
    const note = new URL(row.meta).searchParams.get('text');
    const field = label => note.split('\n').find(line => line.startsWith(label + ': ')).slice(label.length + 2);
    assert.equal(row.name, field('Name'));
    assert.equal(row.category, field('Category'));
    assert.equal(row.address, field('Address'));
    assert.equal(row.phone, field('Phone') === 'N/A' ? '' : field('Phone'));
    assert.equal(row.map, new URL(field('Google Maps')).href);
    if (row.whatsapp) {
      assert.equal(new URL(row.whatsapp).pathname.slice(1), row.phone.replace(/\D/g, ''));
      assert.equal(row.call, 'tel:' + row.phone.replace(/[^\d+]/g, ''));
    }
    assert.equal(row.sourceFile, fixtureName);
    assert.equal(duplicateOf(row, rows.slice(0, row.row - 1)), null);
    assert.equal(duplicateOf(row, rows), row);
  }
  assert.equal(rows[157].category, 'Obstetrician-gynecologist');
  assert.match(rows[116].address, /தானுமாலயன்/);
  assert.match(rows[99].address, /चिन्नाम्मल/);
});

test('matching preserves existing records and keeps branches separate', () => {
  const saved = {
    name: 'Shop & Co', address: '1 Main Road', phone: '+91 98765 43210',
    sourceId: 'original-file', page: 2, row: 1,
    history: [{status: 'Sent', date: '2026-12-01'}]
  };
  assert.equal(duplicateOf({...saved, name: 'Corrected display name'}, [saved]), saved);
  assert.equal(duplicateOf({name: 'Shop & Co', address: '1 Main Road.'}, [saved]), saved);
  assert.equal(duplicateOf({name: 'Shop & Co', address: '2 Main Road', phone: saved.phone}, [saved]), null);
  assert.equal(duplicateOf({name: 'Shop & Co', address: '', phone: saved.phone}, [saved]), null);
  const east = {...saved, map: 'https://www.google.com/maps/search/?query_place_id=East'};
  const west = {...saved, sourceId: 'other-file', map: 'https://www.google.com/maps/search/?query_place_id=West'};
  assert.equal(duplicateOf(west, [east]), null);
  assert.equal(duplicateOf({...west, map: east.map, name: 'Shop and Company'}, [east]), east);
  assert.equal(saved.history[0].status, 'Sent');
});
