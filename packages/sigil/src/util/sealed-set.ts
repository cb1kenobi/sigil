/**
 * An empty set that stays empty, for an answer that is the same every time.
 *
 * A function whose usual answer is "nothing" -- a tree with nothing marked, a
 * restyler with nothing to restyle -- can hand back one shared object instead of
 * building eight sets to say it (SIG-1338). What that costs is that the object is
 * shared, and a caller who wrote to it would be writing to every later answer: the
 * quiet failure is a mark that appears out of nowhere on the next frame. So the
 * set refuses the write, which turns that into the failure it should have been.
 *
 * Only `add()` has anything to refuse: deleting from an empty set and clearing one
 * change nothing.
 */
export class SealedSet<T> extends Set<T> {
  /**
   * @param _value - What was to be added.
   * @throws Always.
   */
  override add(_value: T): never {
    throw new TypeError('Cannot add to the shared empty set that an answer of nothing is');
  }
}
