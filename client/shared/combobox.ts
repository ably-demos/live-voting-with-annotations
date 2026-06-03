// A small type-to-filter combobox: a text input plus our own dropdown of
// matching options. Built because native <datalist> isn't rendered by
// Firefox for Android. Purely local — the caller hands it the full item list
// and we filter in memory. Prefix matches rank above substring matches, and
// the visible list is capped so very long city lists stay manageable.

export interface ComboItem {
  value: string;
  label: string;
}

export interface ComboboxOptions {
  /** id for the <input>, so an external <label for> can target it. */
  id: string;
  placeholder?: string;
  /** Max options shown at once (default 50). */
  maxResults?: number;
  /** Fires when the committed selection changes, including to null when the
   *  user edits a previously-valid value into something unmatched. */
  onChange: (value: string | null) => void;
}

export interface Combobox {
  readonly input: HTMLInputElement;
  setItems(items: ComboItem[]): void;
  /** Select by value programmatically. Does NOT fire onChange. null clears. */
  setValue(value: string | null): void;
  getValue(): string | null;
}

const DEFAULT_MAX = 50;

export function createCombobox(mount: HTMLElement, opts: ComboboxOptions): Combobox {
  const maxResults = opts.maxResults ?? DEFAULT_MAX;

  mount.innerHTML = `
    <div class="combobox">
      <input type="text" class="combobox-input" autocomplete="off" spellcheck="false"
             role="combobox" aria-autocomplete="list" aria-expanded="false">
      <ul class="combobox-list hidden" role="listbox"></ul>
    </div>`;
  const input = mount.querySelector<HTMLInputElement>('.combobox-input')!;
  const list = mount.querySelector<HTMLUListElement>('.combobox-list')!;
  input.id = opts.id;
  list.id = `${opts.id}-list`;
  if (opts.placeholder) input.placeholder = opts.placeholder;

  let items: ComboItem[] = [];
  let filtered: ComboItem[] = [];
  let truncated = false;
  let selected: ComboItem | null = null;
  let activeIndex = -1;
  let open = false;

  function matchAll(query: string): ComboItem[] {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    const prefix: ComboItem[] = [];
    const substr: ComboItem[] = [];
    for (const it of items) {
      const idx = it.label.toLowerCase().indexOf(q);
      if (idx === 0) prefix.push(it);
      else if (idx > 0) substr.push(it);
    }
    return prefix.concat(substr);
  }

  function setQuery(query: string) {
    const all = matchAll(query);
    filtered = all.slice(0, maxResults);
    truncated = all.length > filtered.length;
    activeIndex = -1;
    renderList();
  }

  function renderList() {
    list.innerHTML = '';
    if (filtered.length === 0) {
      const li = document.createElement('li');
      li.className = 'combobox-note';
      li.textContent = 'No matches';
      list.appendChild(li);
      return;
    }
    filtered.forEach((it, i) => {
      const li = document.createElement('li');
      li.className = 'combobox-option';
      li.id = `${opts.id}-opt-${i}`;
      li.setAttribute('role', 'option');
      li.textContent = it.label;
      // mousedown, not click, so it lands before the input's blur.
      li.addEventListener('mousedown', (e) => {
        e.preventDefault();
        choose(it);
      });
      list.appendChild(li);
    });
    if (truncated) {
      const li = document.createElement('li');
      li.className = 'combobox-note';
      li.textContent = 'Keep typing to narrow…';
      list.appendChild(li);
    }
  }

  function openList() {
    if (open) return;
    open = true;
    list.classList.remove('hidden');
    input.setAttribute('aria-expanded', 'true');
  }

  function closeList() {
    if (!open) return;
    open = false;
    list.classList.add('hidden');
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    activeIndex = -1;
  }

  function setSelected(next: ComboItem | null, fire: boolean) {
    const changed = (selected?.value ?? null) !== (next?.value ?? null);
    selected = next;
    if (fire && changed) opts.onChange(next?.value ?? null);
  }

  function choose(it: ComboItem) {
    input.value = it.label;
    setSelected(it, true);
    closeList();
  }

  function moveActive(delta: number) {
    if (filtered.length === 0) return;
    activeIndex = (activeIndex + delta + filtered.length) % filtered.length;
    const optionEls = list.querySelectorAll<HTMLElement>('.combobox-option');
    optionEls.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
    input.setAttribute('aria-activedescendant', `${opts.id}-opt-${activeIndex}`);
    optionEls[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }

  input.addEventListener('input', () => {
    setSelected(null, true);
    setQuery(input.value);
    openList();
  });

  input.addEventListener('focus', () => {
    setQuery(input.value);
    openList();
  });

  input.addEventListener('blur', () => {
    // Adopt an exact text match the user typed without picking from the list.
    if (!selected) {
      const typed = input.value.trim().toLowerCase();
      const exact = typed ? items.find((i) => i.label.toLowerCase() === typed) ?? null : null;
      if (exact) setSelected(exact, true);
    }
    // Always reflect the committed selection; drop any unmatched leftover text.
    input.value = selected ? selected.label : '';
    closeList();
  });

  input.addEventListener('keydown', (e) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) { setQuery(input.value); openList(); }
        moveActive(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (open) moveActive(-1);
        break;
      case 'Enter': {
        if (!open) break;
        let pick: ComboItem | null = null;
        if (activeIndex >= 0) {
          pick = filtered[activeIndex] ?? null;
        } else {
          // No arrow navigation: commit an exactly-typed label if there is one.
          const typed = input.value.trim().toLowerCase();
          pick = filtered.find((i) => i.label.toLowerCase() === typed) ?? null;
        }
        if (pick) {
          e.preventDefault();
          choose(pick);
        }
        break;
      }
      case 'Escape':
        if (open) {
          e.preventDefault();
          input.value = selected ? selected.label : '';
          closeList();
        }
        break;
    }
  });

  return {
    input,
    setItems(next: ComboItem[]) {
      items = next;
      selected = null;
      input.value = '';
      if (open) setQuery('');
    },
    setValue(value: string | null) {
      selected = value === null ? null : items.find((i) => i.value === value) ?? null;
      input.value = selected ? selected.label : '';
    },
    getValue() {
      return selected?.value ?? null;
    },
  };
}
