import { gridMultiselect } from '@ttylabs/sigil/components/grid-multiselect';

const targets = await gridMultiselect({
  message: 'Targets',
  columns: ['linux', 'macos', 'windows'],
  rows: ['x64', 'arm64'],
  disabled: [{ row: 'arm64', column: 'windows' }],
  count: true,
});

console.log(`Building ${targets.map((t) => `${t.column}-${t.row}`).join(', ')}`);
