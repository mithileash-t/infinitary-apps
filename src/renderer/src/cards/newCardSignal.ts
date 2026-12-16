// Side channel from the card stack to the new-card chime
// (docs/new-card-sound.md), as emoteSignal.ts is to the character: the store
// announces arrivals here, and only the main window listens, so the card
// overlay, which reads the same cards, never plays the chime a second time.

const listeners = new Set<(count: number) => void>();
/**
 * Every card id the window has held since it opened, in any state: a shown
 * card not among them is new. Kept past a card's leaving, since a card the
 * window dropped before its owner did, as accepting an offer does, can come
 * back on the owner's next list, and it is not new.
 */
const held = new Set<string>();

/** Hears each list that brought cards the window never held before. Returns the unsubscribe. */
export function onNewCards(listener: (count: number) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The stack applied a list: `shown` are the cards on its stack, none for the
 * first list the window reads, and `cards` every card it holds now, in any
 * state. A shown card the window never held is new; a card revised, answered,
 * back from aside or let through by the project focus was held already.
 */
export function announceNewCards(
  shown: readonly string[],
  cards: readonly { readonly id: string }[],
): void {
  const fresh = shown.filter((id) => !held.has(id)).length;
  for (const card of cards) held.add(card.id);
  if (fresh === 0) return;
  for (const listener of listeners) listener(fresh);
}

/** Forgets every card held, as a newly opened window has none: for tests of a fresh window. */
export function forgetHeldCards(): void {
  held.clear();
}
