/* global atob, Blob, console, crypto, performance */
import { sourceKerningRows } from '@snowb/export-core';
import { FontkitFontAdapter } from '@snowb/font-core';

import { FontResources } from '../../../../packages/bitmap-fonts/font-engine/src/resources';

export async function verifyVariableFont(encoded) {
  const {
    pool,
    capacity: fontWorkerCount,
    sourcePairs,
    characterChunks,
    prepareFont,
    textRecords
  } = new FontResources(() => null);
  const runFontJob = pool.run.bind(pool);
  try {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)).buffer;
    const opentype = FontkitFontAdapter.create(bytes);
    const { variationAxes } = opentype;
    const axis = variationAxes.find(({ tag }) => tag === 'wght');
    if (!axis) throw new Error('Expected a variable font with a weight axis');
    const family = 'SmokeVariable';
    const source = {
      fonts: [{ font: bytes, family, opentype, variationAxes }],
      family,
      size: 36,
      sharp: 0,
      lineHeight: 1.25
    };
    const letters = [];
    for (let code = 33; code < 0x3000 && letters.length < 384; code++) {
      const letter = String.fromCodePoint(code);
      if (opentype.charToGlyphIndex(letter)) letters.push(letter);
    }
    if (!letters.includes('A')) throw new Error('Variable fixture needs Latin coverage');
    const missing = String.fromCodePoint(0x10fffd);
    if (opentype.charToGlyphIndex(missing)) throw new Error('Expected a missing glyph');
    const settings = {
      gradient: { kind: 0, angle: 0, stops: [{ offset: 0, color: new Uint8Array([255, 255, 255, 255]) }] }
    };
    let first;
    for (const wght of [axis.minValue, axis.maxValue]) {
      const start = performance.now();
      const font = await prepareFont({ ...source, variationSettings: { wght } });
      const [fallback] = await Promise.all(
        characterChunks([missing], font.size).map((chunk) => runFontJob('measure', { ...chunk, font }))
      );
      if (!Number.isFinite(fallback.get(missing)?.fontWidth)) throw new Error('Missing glyph fallback failed');
      const chunks = characterChunks(letters, font.size);
      const render = () =>
        textRecords.render(chunks, { font, settings }, async (chunk) => {
          const records = await runFontJob('text', { ...chunk, font, settings });
          return new Map(records.map((record) => [record.letter, record]));
        });
      const records = [...(await render()).values()];
      const elapsed = performance.now() - start;
      const warm = performance.now();
      const repeated = await render();
      const reused = performance.now() - warm;
      if (records.some((record) => repeated.get(record.letter) !== record))
        throw new Error('Repeated render rebuilt a glyph');
      console.log('PROFILE warm text', wght, reused.toFixed(2), 'ms');
      const glyph = records.find((record) => record.letter === 'A');
      if (!glyph || records.length < letters.length / 2) throw new Error('Incomplete variable glyphs');
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', glyph.binary)).join('.');
      const all = await new Blob(records.map((record) => record.binary)).arrayBuffer();
      const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', all)), (v) =>
        v.toString(16).padStart(2, '0')
      ).join('');
      if (first === hash) throw new Error('Weight axis was ignored');
      first = hash;
      console.log(
        'PROFILE variable',
        fontWorkerCount,
        wght,
        records.length,
        elapsed.toFixed(1),
        'ms',
        records.reduce((sum, r) => sum + r.binary.byteLength, 0),
        'bytes',
        fingerprint
      );
    }

    const group = { text: letters.slice(0, 128).join(''), size: source.size };
    const start = performance.now();
    const pairs = await sourcePairs(source.fonts[0], group);
    const cold = performance.now() - start;
    const warm = performance.now();
    if ((await sourcePairs(source.fonts[0], group)) !== pairs) throw new Error('Kerning was recomputed');
    console.log(
      'PROFILE kerning',
      pairs.length,
      cold.toFixed(1),
      'ms cold',
      (performance.now() - warm).toFixed(2),
      'ms warm'
    );
    const reference = sourceKerningRows({ ...group, font: opentype });
    const values = (rows) =>
      rows.map(({ first, target, amount, unitsPerEm, size }) => [first, target, amount, unitsPerEm, size]);
    if (JSON.stringify(values(pairs)) !== JSON.stringify(values(reference)))
      throw new Error('Worker kerning differs from fontkit');
  } finally {
    pool.close();
  }
}
