/**
 * The command tree every framework is given: the one description the generator
 * writes each app from.
 *
 * Three levels, `group group leaf`: 4 top-level groups, 5 groups in each of them,
 * 3 leaf commands in each of those. **60 commands run something**, and there are
 * 24 groups on the way to them that only hold others. A leaf has the same two
 * options everywhere (a flag and a value) and runs by printing one line.
 *
 * Plain data and no framework, so a test can pin its shape and a generator can
 * read it without importing anything it is about to measure.
 */

export const APP = Object.freeze({
  name: 'bench-app',
  version: '1.0.0',
  desc: 'A benchmark app with sixty commands in three levels',
});

/** What every leaf takes. `value` is the name its value is shown as. */
export const LEAF_OPTIONS = Object.freeze({
  flag: Object.freeze({ short: 'f', long: 'force', desc: 'Skip the confirmation' }),
  value: Object.freeze({ long: 'env', value: 'name', desc: 'Which environment to use' }),
});

const LEAVES = ['create', 'list', 'remove'];

const GROUPS = {
  db: ['migrate', 'seed', 'backup', 'index', 'replica'],
  cloud: ['bucket', 'queue', 'cache', 'domain', 'secret'],
  project: ['task', 'label', 'member', 'release', 'webhook'],
  user: ['token', 'team', 'invite', 'session', 'profile'],
};

const upper = (word) => word[0].toUpperCase() + word.slice(1);

/**
 * @typedef {object} Leaf
 * @property {string} name
 * @property {string[]} path - Every name from the root, the leaf's last.
 * @property {string} desc
 * @property {string} id - Two digits, unique: what a stand-in module is called.
 *
 * @typedef {object} Group
 * @property {string} name
 * @property {string[]} path
 * @property {string} desc
 * @property {(Group | Leaf)[]} children
 */

/** @returns {Group} The root, whose children are the four top-level groups. */
export function buildTree() {
  let n = 0;
  const top = Object.entries(GROUPS).map(([name, seconds]) => ({
    name,
    path: [name],
    desc: `Manage ${name} resources`,
    children: seconds.map((second) => ({
      name: second,
      path: [name, second],
      desc: `Work with ${name} ${second}`,
      children: LEAVES.map((leaf) => ({
        name: leaf,
        path: [name, second, leaf],
        desc: `${upper(leaf)} a ${second} in ${name}`,
        id: String(n++).padStart(2, '0'),
      })),
    })),
  }));
  return { name: APP.name, path: [], desc: APP.desc, children: top };
}

/**
 * @param {Group | Leaf} node
 * @returns {node is Leaf}
 */
export function isLeaf(node) {
  return !('children' in node);
}

/**
 * Every leaf under a node, in the order the tree lists them.
 *
 * @param {Group | Leaf} node
 * @returns {Leaf[]}
 */
export function leaves(node) {
  return isLeaf(node) ? [node] : node.children.flatMap(leaves);
}

/**
 * Every group under a node, the node included when it is one, parents first.
 *
 * @param {Group | Leaf} node
 * @returns {Group[]}
 */
export function groups(node) {
  return isLeaf(node) ? [] : [node, ...node.children.flatMap(groups)];
}

/** The line a leaf prints, which is what a run is checked against. */
export function ranLine(leaf) {
  return `ran ${leaf.path.join(' ')}`;
}
