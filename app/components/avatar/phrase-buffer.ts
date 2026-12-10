// Groups the streamed answer into phrases before it reaches the avatar's voice.
// The chat streams fragments of a few letters ("i prop", " 2020 ("); spoken one
// by one, a fragment such as a bare number has no language, and the voice reads
// it in English even inside a Spanish answer. A whole phrase keeps its language.

// A phrase ends at . ! ? ; : or a line break, once whitespace follows (so "3.5"
// and "https://" never split). Past SOFT_LIMIT characters a comma also ends
// one, and past HARD_LIMIT any space does, so a long sentence starts speaking.
const SENTENCE_END = /[.!?;:]\s+|\n+/g;
const SOFT_LIMIT = 80;
const HARD_LIMIT = 200;

function cutIndex(text: string): number {
  let cut = 0;
  for (const match of text.matchAll(SENTENCE_END)) {
    cut = match.index + match[0].length;
  }
  if (cut > 0) return cut;
  if (text.length >= SOFT_LIMIT) {
    const comma = text.lastIndexOf(', ');
    if (comma > 0) return comma + 2;
  }
  if (text.length >= HARD_LIMIT) {
    const space = text.lastIndexOf(' ', HARD_LIMIT);
    if (space > 0) return space + 1;
  }
  return 0;
}

export type PhraseBuffer = {
  push(text: string): void;
  // Speaks whatever is left: call it when the answer is complete.
  flush(): void;
  // Drops what is buffered without speaking it: call it on cancel.
  clear(): void;
};

export function createPhraseBuffer(emit: (phrase: string) => void): PhraseBuffer {
  let buffer = '';
  return {
    push(text) {
      buffer += text;
      for (let cut = cutIndex(buffer); cut > 0; cut = cutIndex(buffer)) {
        emit(buffer.slice(0, cut));
        buffer = buffer.slice(cut);
      }
    },
    flush() {
      if (buffer.trim()) emit(buffer);
      buffer = '';
    },
    clear() {
      buffer = '';
    }
  };
}
