export interface SearchPost {
  id: string;
  title: string;
  summary: string;
  tags: string[];
  body: string;
}

export interface TextPart {
  text: string;
  match: boolean;
}

/**
 * Lower case without accents, one character out for each one in, so that a
 * position in the folded text is the same position in the original.
 */
export const fold = (text: string) =>
  Array.from({ length: text.length }, (_, i) => {
    const char = text[i].normalize('NFD')[0].toLowerCase();
    if (char === '’' || char === '‘') return "'";
    if (char === '-' || char === '‑') return ' ';
    return char.length === 1 ? char : text[i];
  }).join('');

export const toTerms = (query: string) => [...new Set(fold(query).split(/\s+/).filter(Boolean))];

/** 2 where the term starts a word, 1 inside one, 0 for no match. */
const strength = (text: string, term: string) => {
  let best = 0;
  for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + 1)) {
    if (at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1])) return 2;
    best = 1;
  }
  return best;
};

/** Posts holding every term: title first, then tags, summary and full text. */
export const findPosts = <T extends SearchPost>(posts: T[], terms: string[]): T[] =>
  posts
    .map((post, index) => {
      const title = fold(post.title);
      const tags = fold(post.tags.join(' \n '));
      const summary = fold(post.summary);
      const body = fold(post.body);
      const scores = terms.map(
        (term) =>
          strength(title, term) * 20 +
          strength(tags, term) * 8 +
          strength(summary, term) * 3 +
          // One letter is inside every text, so there it has to start a word.
          (term.length > 1 || strength(body, term) === 2 ? strength(body, term) : 0),
      );
      const total = scores.every((score) => score > 0) ? scores.reduce((a, b) => a + b, 0) : 0;
      return { post, index, total };
    })
    .filter(({ total }) => total > 0)
    .sort((a, b) => b.total - a.total || a.index - b.index)
    .map(({ post }) => post);

/** The summary when it shows a match, or the first place in the text that does. */
export const snippet = (post: SearchPost, terms: string[], length = 170) => {
  const inTitleOrSummary = fold(`${post.title} ${post.summary}`);
  const missing = terms.find((term) => !inTitleOrSummary.includes(term));
  const at = missing ? fold(post.body).indexOf(missing) : -1;
  if (at < 0) return post.summary;
  let start = Math.max(0, at - 60);
  if (start > 0) start = post.body.indexOf(' ', start) + 1 || start;
  if (start > at) start = at;
  let end = Math.min(post.body.length, start + length);
  if (end < post.body.length) end = Math.max(post.body.lastIndexOf(' ', end), at + missing!.length);
  return `${start > 0 ? '…' : ''}${post.body.slice(start, end)}${end < post.body.length ? '…' : ''}`;
};

export const highlight = (text: string, terms: string[]): TextPart[] => {
  const folded = fold(text);
  const hit = new Array<boolean>(text.length).fill(false);
  for (const term of terms) {
    for (let at = folded.indexOf(term); at >= 0; at = folded.indexOf(term, at + 1)) {
      if (term.length === 1 && at > 0 && /[\p{L}\p{N}]/u.test(folded[at - 1])) continue;
      hit.fill(true, at, at + term.length);
    }
  }
  const parts: TextPart[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const last = parts.at(-1);
    if (last && last.match === hit[i]) last.text += text[i];
    else parts.push({ text: text[i], match: hit[i] });
  }
  return parts;
};
