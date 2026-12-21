import { Internal, type InternalCommand } from '../../types.js';
import { escapeControls } from '../../util/escape-controls.js';
import { lockDerived } from '../../util/lock-derived.js';

/**
 * Makes what a command's build read once read-only: its own `args`, `commands` and
 * `options`, and every option `initCommand()` built for it with the locking left over.
 *
 * `cmd.args`, `cmd.commands`, and `cmd.options` echo the declaration; the parser reads the
 * normalized arguments and the registries on `Internal`, which are a different shape on
 * purpose -- an inline `<arg>` in the name, a subcommand still waiting on its module, and an
 * option's parsed spellings only exist on the internal side.
 *
 * A command built as a declared child is not locked when it is built (SIG-1345): nothing
 * can assign to a command nobody holds, and `lockDerived()` is more than half of what
 * building one costs. `CommandRegistry` calls this on every command it hands out, so a
 * command is locked before any caller can see it and the only thing that changed is when.
 * It does nothing for a command that was locked when it was built, and the second time.
 *
 * @param cmd - The command.
 */
export function lockCommand(cmd: InternalCommand): void {
  const internal = cmd[Internal];

  if (internal.unlocked) {
    internal.unlocked = false;
    lockCommandNow(cmd);
  }
}

/**
 * The locking itself, for a command that was not deferred and has no flag to clear.
 *
 * @param cmd - The command.
 */
export function lockCommandNow(cmd: InternalCommand): void {
  const internal = cmd[Internal];

  lockDerived(
    cmd,
    ['args', 'commands', 'options'],
    (prop) =>
      `Cannot set "${prop}" on the initialized "${escapeControls(cmd.name)}" command: the parser reads cmd[Internal].${prop}, so change that instead`
  );
  internal.options.lockPending();
}
