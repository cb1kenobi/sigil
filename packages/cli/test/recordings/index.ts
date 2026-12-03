import { chat } from './chat.ts';
import { cloudShell } from './cloud-shell.ts';
import { dashboard } from './dashboard.ts';
import { diskUsage } from './disk-usage.ts';
import { editor } from './editor.ts';
import { fileManager } from './file-manager.ts';
import { gitClient } from './git-client.ts';
import { hello } from './hello.ts';
import { logBrowser } from './log-browser.ts';
import { type Script } from './recorder.ts';
import { settings } from './settings.ts';
import { systemMonitor } from './system-monitor.ts';
import { tsRepl } from './ts-repl.ts';

/** Every recording, in the order the website lists them. */
export const SCRIPTS: readonly Script[] = [
  hello,
  settings,
  dashboard,
  systemMonitor,
  gitClient,
  logBrowser,
  fileManager,
  editor,
  diskUsage,
  cloudShell,
  tsRepl,
  chat,
];
