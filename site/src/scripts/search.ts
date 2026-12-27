import { findPosts, highlight, snippet, toTerms, type SearchPost } from '../utils/search';

interface Card extends SearchPost {
  item: HTMLLIElement;
  titleEl: HTMLElement;
  summaryEl: HTMLElement;
}

/** Marks matches with text nodes only: post text never becomes HTML. */
const render = (element: HTMLElement, text: string, terms: string[]) => {
  element.replaceChildren(
    ...highlight(text, terms).map((part) => {
      if (!part.match) return document.createTextNode(part.text);
      const mark = document.createElement('mark');
      mark.textContent = part.text;
      return mark;
    }),
  );
};

export const startSearch = () => {
  const form = document.querySelector<HTMLFormElement>('#search')!;
  const input = form.querySelector<HTMLInputElement>('input')!;
  const status = document.querySelector<HTMLElement>('#search-status')!;
  const list = document.querySelector<HTMLUListElement>('#post-list')!;

  const cards: Card[] = [...list.querySelectorAll<HTMLLIElement>('[data-post]')].map((item) => {
    const titleEl = item.querySelector<HTMLElement>('[data-title]')!;
    const summaryEl = item.querySelector<HTMLElement>('[data-summary]')!;
    return {
      item,
      titleEl,
      summaryEl,
      id: item.dataset.post!,
      title: titleEl.textContent!.trim(),
      summary: summaryEl.textContent!.trim(),
      tags: [...item.querySelectorAll('[data-tag]')].map((tag) => tag.textContent!),
      body: '',
    };
  });

  let loading: Promise<void> | undefined;
  let failed = false;
  const loadBodies = () =>
    (loading ??= fetch(form.dataset.index!)
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json() as Promise<Record<string, string>>;
      })
      .then((bodies) => {
        failed = false;
        for (const card of cards) card.body = bodies[card.id] ?? '';
      })
      .catch(() => {
        failed = true;
        loading = undefined; // try again on the next search
      }));

  const show = () => {
    const query = input.value.trim();
    const terms = toTerms(query);
    const found = terms.length ? findPosts(cards, terms) : cards;
    const shown = new Set(found);

    list.classList.toggle('searching', terms.length > 0);
    for (const card of cards) card.item.hidden = !shown.has(card);
    // Moving the cards keeps the reading and tab order equal to what is shown.
    list.append(...found.map((card) => card.item));
    for (const card of found) {
      render(card.titleEl, card.title, terms);
      render(card.summaryEl, terms.length ? snippet(card, terms) : card.summary, terms);
    }

    const count = found.length === 1 ? '1 post matches' : `${found.length} posts match`;
    status.textContent = !terms.length
      ? ''
      : `${found.length ? count : 'No posts match'} “${query}”.${
          failed ? ' Only titles, summaries and tags were searched, because the full text did not load.' : ''
        }`;
  };

  const search = async () => {
    const url = new URL(location.href);
    const query = input.value.trim();
    if (query) url.searchParams.set('q', query);
    else url.searchParams.delete('q');
    history.replaceState(history.state, '', url);
    show();
    if (query) {
      await loadBodies();
      show();
    }
  };

  let timer = 0;
  input.addEventListener('focus', () => void loadBodies());
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(search, 120);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !input.value) return;
    event.preventDefault();
    input.value = '';
    void search();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    clearTimeout(timer);
    void search();
  });
  document.addEventListener('keydown', (event) => {
    const typing = (event.target as HTMLElement).closest('input, textarea, select, [contenteditable]');
    if (event.key !== '/' || typing || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    input.focus();
  });

  form.hidden = false;
  const focusFromLink = () => {
    if (location.hash !== '#search') return;
    input.focus({ preventScroll: true });
    form.scrollIntoView({ block: 'center' });
  };
  window.addEventListener('hashchange', focusFromLink);
  // The hash is already set when the link is pressed a second time.
  document.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[href$="#search"]');
    if (target) setTimeout(focusFromLink);
  });

  const query = new URLSearchParams(location.search).get('q');
  if (query) {
    input.value = query.slice(0, 100);
    void search();
    document.querySelector('#posts')!.scrollIntoView();
  }
  focusFromLink();
  // Arriving from another page, the browser moves the focus once more on load.
  window.addEventListener('load', () => setTimeout(focusFromLink));
};
