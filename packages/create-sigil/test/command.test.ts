import { detectCreate } from '../src/command.js';
import { describe, expect, it } from 'vitest';

/**
 * Which manager ran `create`. The built bin is run by
 * `packages/cli/test/create.test.ts`.
 */

const npm = 'npm create @ttylabs/sigil@latest --';

describe('detectCreate()', () => {
  it('should answer a manager it does not know with the npm command and no default', () => {
    expect(detectCreate({ npm_config_user_agent: 'yarn/1.22.0 npm/?' })).toStrictEqual({
      command: npm,
      manager: undefined,
    });
    expect(detectCreate({ npm_config_user_agent: '' })).toStrictEqual({
      command: npm,
      manager: undefined,
    });
  });

  it('should take the user agent over what vlt leaves behind', () => {
    expect(
      detectCreate({ __VLT_INTERNAL_EXPLICIT: '{}', npm_config_user_agent: 'pnpm/12.0.0' }).manager
    ).toBe('pnpm');
  });
});
