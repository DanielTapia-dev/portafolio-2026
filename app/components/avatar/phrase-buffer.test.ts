import {describe, expect, it} from 'vitest';
import {createPhraseBuffer} from './phrase-buffer';

function run(chunks: string[], end: 'flush' | 'clear' = 'flush') {
  const phrases: string[] = [];
  const buffer = createPhraseBuffer((phrase) => phrases.push(phrase));
  for (const chunk of chunks) buffer.push(chunk);
  buffer[end]();
  return phrases;
}

describe('createPhraseBuffer', () => {
  it('keeps a number together with the words of its sentence', () => {
    // The fragments the chat really streams for a FactuPro answer.
    const phrases = run([
      'FactuPro es m', 'i prop', 'io producto:', ' una plataforma de factur',
      'ación electrónica. La v', '1 está en producción desde', ' 2020 (',
      'Angular y Node.js', ').'
    ]);
    expect(phrases).toEqual([
      'FactuPro es mi propio producto: ',
      'una plataforma de facturación electrónica. ',
      'La v1 está en producción desde 2020 (Angular y Node.js).'
    ]);
  });

  it('never splits decimals, versions or links', () => {
    expect(run(['Next.js 15.2 en https://example.com/a.b sin cortes'])).toEqual([
      'Next.js 15.2 en https://example.com/a.b sin cortes'
    ]);
  });

  it('ends a phrase at a line break', () => {
    expect(run(['Primera línea\nSegunda'])).toEqual(['Primera línea\n', 'Segunda']);
  });

  it('cuts a long sentence at a comma so the voice starts sooner', () => {
    const long = 'Trabajé con Angular, React, Node.js, Express y PostgreSQL en varios proyectos, ';
    const phrases = run([long, 'y también con AWS'], 'flush');
    expect(phrases[0]).toBe(long);
    expect(phrases.join('')).toBe(long + 'y también con AWS');
  });

  it('cuts at a space when a sentence has no punctuation at all', () => {
    const words = Array.from({length: 60}, (_, i) => `palabra${i}`).join(' ');
    const phrases = run([words]);
    expect(phrases.length).toBeGreaterThan(1);
    expect(phrases.join('')).toBe(words);
    expect(phrases.every((phrase) => phrase.length <= 220)).toBe(true);
  });

  it('drops the buffered text on clear', () => {
    expect(run(['Esto no se dice'], 'clear')).toEqual([]);
  });

  it('does not emit an empty phrase on flush', () => {
    expect(run(['Hola. '])).toEqual(['Hola. ']);
  });
});
