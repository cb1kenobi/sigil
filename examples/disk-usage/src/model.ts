/**
 * Everything the visualizer does, which is everything but the tree it draws: the
 * scan, the selection both panes follow, the map's root, the keys and the delete.
 *
 * `root.tsx` builds the screen and hands the parts a key reaches back through
 * `attach()`, the arrangement every example with a model has. Here it is not for a
 * twin -- the visualizer is JSX alone -- but so that the model can be read without
 * a screen: what the panes show is a handful of signals over one immutable tree.
 */

import { DiskContext, formatCount, formatSize, isWithin, reason } from './disk.ts';
import {
  chainTo,
  countedElsewhere,
  type DiskNode,
  findNode,
  type Progress,
  removePath,
  type Scan,
  scanDisk,
  shownPath,
  startProgress,
} from './scan.ts';
import { useApp } from '@ttylabs/sigil/app';
import {
  confirmModal,
  type NoteVariant,
  showToast,
  type TreeChoice,
  treeListControl,
} from '@ttylabs/sigil/components';
import { describeTreeListView } from '@ttylabs/sigil/components/tree-list-view';
import { describeTreemap } from '@ttylabs/sigil/components/treemap';
import { type Element, printable } from '@ttylabs/sigil/element';
import type { InputRouter, KeyEvent } from '@ttylabs/sigil/input';
import {
  createEffect,
  createResource,
  onCleanup,
  onMount,
  useContext,
} from '@ttylabs/sigil/renderer';
import { Computed, State, untrack } from '@ttylabs/sigil/signals';
import { basename, dirname } from 'node:path';

/** What the root hands back once it has built the screen. */
export interface Parts {
  /** The treemap, which takes the arrows and Enter once it has the focus. */
  readonly map: Element;
  /**
   * The box both panels are in, which takes the keys for the selection --
   * Backspace, `d` and `t` -- whichever of the two has the focus.
   */
  readonly panes: Element;
  /** The tree list view. */
  readonly tree: Element;
}

/** The model, as the root reads it. */
export interface Model {
  /** Hands the model the parts of the screen its keys reach. */
  attach(parts: Parts): void;
  /** The tree's cursor: the selected path, which the map outlines. */
  readonly current: State<string | undefined>;
  /** The tree's open branches. */
  readonly expanded: State<ReadonlySet<string>>;
  /** The directory scanned, for the top line. */
  readonly path: string;
  /** The right of the top line: the total, and how far a scan that is running has got. */
  readonly totals: () => string;
  /** The line under the panes: what the pointer is over on the map, or else what the selection is. */
  readonly info: () => string;
  /** The router, which the footer reads. */
  readonly input: InputRouter;
  /** The tree, as the tree list view reads it: the root node, or nothing before the first scan. */
  readonly items: Computed<TreeChoice<string> | readonly TreeChoice<string>[]>;
  /** What the map says where there is no map. */
  readonly mapMessage: () => string;
  /** What the map draws. */
  readonly mapRoot: Computed<DiskNode | undefined>;
  /** The map's title: which directory it shows. */
  readonly mapTitle: () => string;
  /** Enter on the tree or the map, or a double click on a row: map that directory, or the one that file is in. */
  mapIt(path: string): void;
  /** The node a tree row stands for. */
  nodeOf(choice: TreeChoice<string>): DiskNode | undefined;
  /** The pointer over the map: the path of what is under it, and what a tile gathers; nothing once it is off. */
  hover(path: string | undefined, gathered?: readonly DiskNode[]): void;
  /** A tile picked on the map, by a click or an arrow: select it, and open the tree down to it. */
  pick(path: string): void;
  /** The scan the panes show. */
  readonly scan: State<Scan | undefined>;
  /** What just happened, at the left of the footer. */
  readonly status: State<string>;
}

/** What a scan that landed says: the tree, how it was asked for, and how long it took. */
interface Scanned {
  readonly again: boolean;
  readonly found: Scan;
  readonly seconds: string;
}

/** How often a running scan's counts reach the screen. */
const PROGRESS_MS = 100;

/**
 * Builds the visualizer's state and keys, and starts the first scan. Called once,
 * from the root's body, where the app and the context are there to be read.
 *
 * @returns The model.
 */
export function createModel(): Model {
  const app = useApp();
  const input = app.input;
  const disk = useContext(DiskContext);

  // -- state ------------------------------------------------------------------
  const scan = new State<Scan | undefined>(undefined);
  /** The running scan's counts, copied out of it on a timer, or `undefined` with none running. */
  const progress = new State<Progress | undefined>(undefined);
  /** Why the last scan failed, when it failed outright. */
  const failed = new State('');
  const current = new State<string | undefined>(undefined);
  const expanded = new State<ReadonlySet<string>>(new Set());
  /** The directory the map shows, by path; the scan's root while it is unset. */
  const zoom = new State<string | undefined>(undefined);
  const status = new State('');
  /** What the pointer is over on the map: a path, and for a tile of gathered files all of them. */
  const hovered = new State<{ gathered?: readonly DiskNode[]; path: string } | undefined>(
    undefined
  );

  /** One per scan asked for: a new object is a new key, so a scan is started even for the same disk. */
  const request = new State<{ again: boolean }>({ again: false });

  let disposed = false;
  /**
   * Set from the moment a delete asks until the disk has answered: a second `d`
   * or `t` opens no second confirm, and `r` scans nothing, while a delete is on its way.
   * A scan started under an `rm` would read half of what it removes and put it
   * back on screen when it ends.
   */
  let deleting = false;
  /** What to select once the next scan is in the tree: what `u` took back. */
  let reselect: string | undefined;
  /** The last item `t` moved, while `u` can take it back: one step, and only from a trash that said where it went. */
  const trashed = new State<{ name: string; original: string; path: string } | undefined>(
    undefined
  );
  onCleanup(() => {
    disposed = true;
  });

  const toast = (message: string, variant: NoteVariant = 'error'): void => {
    if (!disposed) {
      showToast(app.view, { message: printable(message), variant, width: 48 });
    }
  };

  // -- the tree, as the tree list view reads it -------------------------------
  // a node's choice is made once per node, and a node is never changed -- a
  // delete makes new ones above it and leaves the rest -- so the list keeps every
  // row it drew for a subtree the delete did not touch
  const choices = new WeakMap<DiskNode, TreeChoice<string>>();
  const nodes = new WeakMap<TreeChoice<string>, DiskNode>();
  const choiceOf = (node: DiskNode): TreeChoice<string> => {
    let choice = choices.get(node);
    if (choice === undefined) {
      if (node.children === undefined) {
        choice = { text: printable(node.name), value: node.path };
      } else {
        // the children are made into choices only when the tree reads them, the
        // first time their branch opens: a tree of a few hundred thousand names
        // costs what is open rather than what is there
        const children = node.children;
        choice = {
          items: () => children.map(choiceOf),
          text: printable(node.name),
          value: node.path,
        };
      }
      choices.set(node, choice);
      nodes.set(choice, node);
    }
    return choice;
  };

  const items = new Computed<TreeChoice<string> | readonly TreeChoice<string>[]>(() => {
    const found = scan.get();
    return found === undefined ? [] : choiceOf(found.root);
  });

  const mapRoot = new Computed<DiskNode | undefined>(() => {
    const found = scan.get();
    if (found === undefined) {
      return undefined;
    }
    const path = zoom.get();
    return (path === undefined ? undefined : findNode(found.root, path)) ?? found.root;
  });

  // the map follows the selection out: a node outside the directory it shows
  // takes it up to the nearest directory both are in, so what is selected is
  // always on the map
  createEffect(() => {
    const path = current.get();
    const top = mapRoot.get();
    if (path === undefined || top === undefined || isWithin(path, top.path)) {
      return;
    }
    let up = top.path;
    while (!isWithin(path, up)) {
      const next = dirname(up);
      if (next === up) {
        break;
      }
      up = next;
    }
    untrack(() => zoom.set(up));
  });

  // -- scanning -----------------------------------------------------------------
  /**
   * What a scan asked for is, from that moment: running, and not failed. The
   * resource starts its load a frame after the key changed, and `d` and `t` ask
   * whether a scan is running -- so this is written here, synchronously, and not
   * by the load, or a delete could be confirmed in the frame between.
   */
  const ask = (again: boolean): void => {
    progress.set(startProgress());
    failed.set('');
    status.set(again ? 'Rescanning...' : 'Scanning...');
  };

  /**
   * The scan, as a resource: a newer request aborts the walk of the one it
   * replaces, and what an overtaken walk ends with is dropped. The held value is
   * the last tree that landed, and it stays through a scan that fails.
   */
  const scanning = createResource(
    () => request.get(),
    async ({ again }, signal): Promise<Scanned> => {
      const counts = startProgress();
      const started = performance.now();
      progress.set({ ...counts });
      // the scan writes its counts into one object as it goes, and the screen is
      // told about them a few times a second rather than once per file
      const timer = setInterval(() => {
        progress.set({ ...counts });
      }, PROGRESS_MS);
      // stopped the moment the scan is thrown away, rather than once its walk next
      // looks at the signal: until then it would go on writing its own counts over
      // the scan that replaced it
      signal.addEventListener('abort', () => clearInterval(timer), { once: true });
      try {
        const found = await scanDisk(disk, { progress: counts, signal });
        return { again, found, seconds: ((performance.now() - started) / 1000).toFixed(1) };
      } catch (err) {
        // a new error for every scan that fails: the resource tells a reader the
        // error changed by `Object.is`, so a second failure with the very same
        // reason would be heard by nobody
        throw new Error(
          `Could not scan ${disk.root}: ${err instanceof Error ? err.message : String(err)}`,
          { cause: err }
        );
      } finally {
        clearInterval(timer);
      }
    }
  );

  /**
   * Scans the root, throwing away a scan still running. `again` is whether
   * somebody asked, which is what the status says once it ends -- "Rescanned"
   * for `r` even when the first scan had not finished, since that is the key
   * that was pressed.
   */
  const rescan = (again: boolean): void => {
    ask(again);
    request.set({ again });
  };

  // a scan has landed: its tree replaces the last, and says how it went
  createEffect(() => {
    const landed = scanning.latest();
    if (landed === undefined) {
      return;
    }
    untrack(() => {
      const { again, found, seconds } = landed;
      scan.set(found);
      // a scan that landed did not fail, whatever an earlier failure's effect wrote
      // after `ask()` had cleared it
      failed.set('');
      status.set(
        `${again ? 'Rescanned' : 'Scanned'} ${formatCount(found.root.files)} files in ${seconds} s` +
          (found.errors > 0 ? `, ${formatCount(found.errors)} unreadable` : '')
      );
      // the selection and the open branches stay where they were if those are
      // still there, and go to the root otherwise
      const at = current.get();
      if (at === undefined || findNode(found.root, at) === undefined) {
        current.set(found.root.path);
      }
      expanded.set(
        new Set([
          found.root.path,
          ...[...expanded.get()].filter((p) => findNode(found.root, p) !== undefined),
        ])
      );
    });
  });

  // a scan has failed: the tree before it stays, and says why where there is none
  createEffect(() => {
    const err = scanning.error();
    if (err === undefined) {
      return;
    }
    untrack(() => {
      const message = err instanceof Error ? err.message : String(err);
      failed.set(message);
      status.set('Scan failed');
      // the map says why only where there is no tree to draw; over the last
      // scan's tree, which stays, it is said here
      if (scan.get() !== undefined) {
        toast(message);
      }
    });
  });

  // nothing is counting once no scan is running
  createEffect(() => {
    if (!scanning.pending()) {
      untrack(() => progress.set(undefined));
    }
  });

  // the resource's first load has started by now, under `createEffect()`; this
  // zeroes its counts and says so
  ask(false);

  // -- what the screen says ---------------------------------------------------
  const totals = (): string => {
    const found = scan.get();
    const counts = progress.get();
    const parts: string[] = [];
    if (counts !== undefined) {
      parts.push(`scanning ${formatCount(counts.files)} files, ${formatSize(counts.bytes)}`);
    }
    if (found !== undefined) {
      parts.push(`${formatSize(found.root.bytes)} in ${formatCount(found.root.files)} files`);
    }
    return parts.join(' · ');
  };

  const mapMessage = (): string => {
    const why = failed.get();
    if (why !== '') {
      return printable(why);
    }
    const counts = progress.get();
    if (counts !== undefined) {
      return [
        'Scanning...',
        `${formatCount(counts.files)} files, ${formatSize(counts.bytes)}`,
        printable(counts.where),
      ].join('\n');
    }
    const found = scan.get();
    if (found === undefined) {
      return '';
    }
    // a directory that could not be listed is not an empty one, whether it is
    // the root or one Enter mapped
    return printable(mapRoot.get()?.note ?? 'Nothing here takes any space');
  };

  const mapTitle = (): string => {
    const found = scan.get();
    const top = mapRoot.get();
    if (found === undefined || top === undefined) {
      return 'Map';
    }
    return `Map: ${printable(shownPath(found.root, top.path))}`;
  };

  /** A size, as a share of the whole scan. */
  const shareOf = (found: Scan, bytes: number): string =>
    found.root.bytes > 0 ? ` · ${((bytes / found.root.bytes) * 100).toFixed(1)}%` : '';

  const info = (): string => {
    const found = scan.get();
    if (found === undefined) {
      return '';
    }
    // the tile under the pointer, while there is one: a small tile carries no
    // name, and this is how to learn what it is without clicking it, which would
    // move the selection. What a delete or a rescan has changed since says the
    // selection again, until the pointer next moves
    const over = hovered.get();
    if (over?.gathered !== undefined) {
      // a tile of gathered files says how many, and where -- while they are still
      // the files in the tree: a delete keeps every node it did not touch, and a
      // rescan makes them all new
      const now = new Set(findNode(found.root, dirname(over.path))?.children);
      if (over.gathered.every((node) => now.has(node))) {
        const bytes = over.gathered.reduce((sum, node) => sum + node.bytes, 0);
        const where = printable(shownPath(found.root, dirname(over.path)));
        return `${over.gathered.length} more in ${where} · ${formatSize(bytes)}${shareOf(found, bytes)}`;
      }
    }
    const path = current.get();
    const node =
      (over === undefined || over.gathered !== undefined
        ? undefined
        : findNode(found.root, over.path)) ??
      (path === undefined ? undefined : findNode(found.root, path));
    if (node === undefined) {
      return '';
    }
    const share = shareOf(found, node.bytes);
    const what =
      node.kind === 'directory'
        ? ` · ${formatCount(node.files)} files`
        : node.kind === 'link'
          ? ' · a link, not followed'
          : node.kind === 'other'
            ? ' · not a file'
            : '';
    const linked =
      node.link === undefined
        ? ''
        : node.bytes === 0
          ? ` · a hard link, counted at ${printable(shownPath(found.root, found.links.get(node.link)?.[0] ?? ''))}`
          : ' · a hard link, counted here once';
    const note =
      node.also === undefined
        ? node.note === undefined
          ? ''
          : ` · ${node.note}`
        : ` · the same directory as ${printable(shownPath(found.root, node.also))}, counted there`;
    return `${printable(shownPath(found.root, node.path))} · ${formatSize(node.bytes)}${share}${what}${linked}${note}`;
  };

  // -- actions ----------------------------------------------------------------
  const nodeAt = (path: string | undefined): DiskNode | undefined => {
    const found = untrack(() => scan.get());
    return found === undefined || path === undefined ? undefined : findNode(found.root, path);
  };

  /**
   * Enter or a double click, as the tree's `onActivate`, and Enter on the map, as
   * its own: the map shows the directory activated, or the one a file activated is
   * in.
   */
  const zoomIn = (path: string): void => {
    const node = nodeAt(path);
    if (node === undefined) {
      return;
    }
    const dir = node.children === undefined ? dirname(node.path) : node.path;
    zoom.set(dir);
    status.set(`Map: ${printable(basename(dir) || dir)}`);
  };

  const zoomOut = (): void => {
    const found = untrack(() => scan.get());
    const top = untrack(() => mapRoot.get());
    if (found === undefined || top === undefined || top === found.root) {
      return;
    }
    zoom.set(dirname(top.path));
  };

  const pick = (path: string): void => {
    const found = untrack(() => scan.get());
    if (found === undefined) {
      return;
    }
    // every directory on the way down is opened, so the row is there to be on
    const chain = chainTo(found.root, path).slice(0, -1);
    const open = new Set(untrack(() => expanded.get()));
    for (const node of chain) {
      open.add(node.path);
    }
    expanded.set(open);
    current.set(path);
  };

  /**
   * Deletes the selection for good, or moves it to the trash: one confirm, the
   * same guards, and the sizes taken down after, either way. A delete's confirm
   * starts on No and a trash's on Yes, the file manager's rule for what can be
   * taken back.
   */
  const removeSelected = async (how: 'delete' | 'trash'): Promise<void> => {
    const found = untrack(() => scan.get());
    const path = untrack(() => current.get());
    const node = nodeAt(path);
    if (found === undefined || node === undefined || deleting) {
      return;
    }
    if (untrack(() => progress.get()) !== undefined) {
      status.set('Wait for the scan to finish before deleting');
      return;
    }
    if (node === found.root) {
      status.set('The root is not deleted from here');
      return;
    }
    const twin = countedElsewhere(node);
    if (twin !== undefined) {
      status.set(
        `Not deleted: ${printable(shownPath(found.root, twin.path))} is also ${printable(shownPath(found.root, twin.also ?? ''))}`
      );
      return;
    }
    const whole =
      node.kind === 'directory'
        ? `the directory ${node.name} and everything in it (${formatSize(node.bytes)}, ${formatCount(node.files)} files)`
        : `${node.name} (${formatSize(node.bytes)})`;
    const trashing = how === 'trash';
    deleting = true;
    let failure: unknown;
    let where = '';
    try {
      const yes = await confirmModal(app.view, {
        initial: trashing ? 'yes' : 'no',
        input,
        message: printable(
          trashing
            ? `Move ${whole} to the trash? It can be taken back from there.`
            : `Delete ${whole}? It does not go to the trash: this cannot be undone.`
        ),
        title: trashing ? 'Trash' : 'Delete',
        yes: trashing ? 'Trash' : 'Delete',
      });
      if (!yes || disposed) {
        return;
      }
      if (trashing) {
        where = await disk.trash(node.path);
        // Windows can recycle an item without saying where it went, and an item
        // with no path in the trash is not one `u` can name
        trashed.set(
          where === '' ? undefined : { name: node.name, original: node.path, path: where }
        );
      } else {
        await disk.remove(node.path);
      }
    } catch (err) {
      failure = err;
    } finally {
      deleting = false;
    }
    if (disposed) {
      return;
    }
    if (failure !== undefined) {
      // a trash moves the item or leaves it, so there is nothing to read again; a
      // delete can stop part of the way, so what is left is read again rather than
      // guessed at. `trash()`'s message names the whole path, and its `cause` is
      // the reason alone, which is what fits beside the name
      if (trashing) {
        toast(`Could not move ${node.name} to the trash: ${reason(failure)}`);
        return;
      }
      toast(`Could not delete ${node.name}: ${reason(failure)}`);
      rescan(true);
      return;
    }
    // a trash inside the directory scanned -- scanning a home directory on Linux,
    // whose trash is under it -- still holds every byte, somewhere else in the
    // tree: that is read rather than worked out. So is an empty answer, which is
    // Windows not saying where; and Windows compares paths without case
    const fold = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p);
    if (trashing && (where === '' || isWithin(fold(where), fold(found.root.path)))) {
      rescan(true);
      toast(movedLine(node.name), 'success');
      return;
    }
    // the cursor goes to the next item in the same directory, or the one before
    // the last, or up to the directory once it is empty. The tree is the one the
    // confirm was asked over: `d` is refused while a scan runs, and `r` while a
    // delete does
    const parent = findNode(found.root, dirname(node.path));
    const siblings = parent?.children ?? [];
    const at = siblings.findIndex((child) => child.path === node.path);
    const next = siblings[at + 1] ?? siblings[at - 1] ?? parent;
    const after = removePath(found, node.path);
    scan.set(after);
    if (next !== undefined) {
      current.set(next.path);
    }
    const freed = found.root.bytes - after.root.bytes;
    if (trashing) {
      // nothing is freed until the trash is emptied, and the line says so
      status.set(
        `Moved ${printable(node.name)} to the trash: ${formatSize(freed)}, freed when it is emptied`
      );
      toast(movedLine(node.name), 'success');
      return;
    }
    status.set(`Deleted ${printable(node.name)}, freed ${formatSize(freed)}`);
    toast(`Deleted ${node.name}`, 'success');
  };

  /** What a trash says once it is done, and that `u` takes it back where it can. */
  const movedLine = (name: string): string =>
    untrack(() => trashed.get())
      ? `Moved ${name} to the trash: u takes it back`
      : `Moved ${name} to the trash`;

  /**
   * Takes the last item `t` moved back out of the trash: `u`. The bytes come back
   * into the tree, so it scans again, and the selection goes to what came back.
   * The delete's guard covers it, so `r`, `d` and `t` wait for the disk to answer;
   * refused, as a warning, while something has its name again, and then still
   * `u`'s to try.
   */
  const undoTrash = async (): Promise<void> => {
    const last = untrack(() => trashed.get());
    if (deleting) {
      return;
    }
    if (last === undefined) {
      toast('Nothing to take back', 'warning');
      return;
    }
    deleting = true;
    let failure: unknown;
    try {
      await disk.restore(last);
    } catch (err) {
      failure = err;
    } finally {
      deleting = false;
    }
    if (disposed) {
      return;
    }
    if (failure !== undefined) {
      const taken =
        ((failure as Error).cause as NodeJS.ErrnoException | undefined)?.code === 'EEXIST';
      toast(
        `Could not take ${last.name} back from the trash: ${reason(failure)}`,
        taken ? 'warning' : 'error'
      );
      return;
    }
    trashed.set(undefined);
    toast(`Took ${last.name} back from the trash`, 'success');
    // selected once the scan that finds it has reached the tree's rows: a
    // selection the rows do not have yet is one the list puts back on a row it has
    reselect = last.original;
    rescan(true);
  };

  // -- keys -------------------------------------------------------------------
  const selectionKey = (event: KeyEvent): void => {
    const { key } = event;
    if (key.ctrl || key.meta || event.paste) {
      return;
    }
    if (key.name === 'd' || key.name === 'delete') {
      void removeSelected('delete');
    } else if (key.name === 't') {
      void removeSelected('trash');
    } else if (key.name === 'u') {
      void undoTrash();
    } else if (key.name === 'backspace') {
      zoomOut();
    } else {
      return;
    }
    event.stop();
  };

  const attach = (given: Parts): void => {
    // the selection's keys are on the box both panels are in, so they reach it
    // from the map as well as from the tree
    given.panes.onKey = selectionKey;

    // the footer follows the focus: the tree's own moves or the map's, and the
    // selection's keys described with the box around both as the scope
    const off: (() => void)[] = [
      describeTreeListView(input, given.tree, { activate: 'map it' }),
      describeTreemap(input, given.map, { activate: 'map it' }),
    ];
    const say = (spec: string, description: string, priority = 3): void => {
      off.push(input.describe(spec, { description, priority, scope: given.panes }));
    };
    say('backspace', 'map up', 2);
    say('d', 'delete', 2);
    say('t', 'trash', 2);
    // listed only while there is something to take back, so the footer does not
    // offer a key that would only say there is nothing to do
    createEffect(() => {
      if (trashed.get()) {
        const off = input.describe('u', {
          description: 'undo trash',
          priority: 2,
          scope: given.panes,
        });
        onCleanup(off);
      }
    });
    // `r` is a fallback: it comes after the focused element, so a dialog keeps
    // it, and it runs with nothing focused. `q` is the runner's
    const askedRescan = (): void => {
      if (deleting) {
        status.set('Wait for the delete to finish before scanning again');
        return;
      }
      rescan(true);
    };
    off.push(input.fallback('r', askedRescan, { description: 'rescan', priority: 2 }));
    onCleanup(() => {
      for (const fn of off) {
        fn();
      }
    });

    // the tree keeps what each branch read until it is told otherwise, and a
    // delete or a rescan is a new tree under the same paths: every read is out of
    // date, and the open ones are read again over the tree as it is now
    createEffect(() => {
      const found = scan.get();
      untrack(() => treeListControl<string>(given.tree)?.reloadAll());
      const path = reselect;
      if (found !== undefined && path !== undefined && findNode(found.root, path) !== undefined) {
        reselect = undefined;
        untrack(() => pick(path));
      }
    });

    // a selection the tree does not show yet -- a click on the map, a rescan --
    // is scrolled to
    createEffect(() => {
      const path = current.get();
      const list = treeListControl<string>(given.tree)?.list;
      if (path !== undefined && list !== undefined) {
        untrack(() => list.reveal(path));
      }
    });

    onMount(() => {
      input.focus.focus(given.tree);
    });
  };

  return {
    attach,
    current,
    expanded,
    hover: (path, gathered) => {
      hovered.set(path === undefined ? undefined : { gathered, path });
    },
    info,
    input,
    items,
    mapIt: zoomIn,
    mapMessage,
    mapRoot,
    mapTitle,
    nodeOf: (choice) => nodes.get(choice),
    path: printable(disk.root),
    pick,
    scan,
    status,
    totals,
  };
}
