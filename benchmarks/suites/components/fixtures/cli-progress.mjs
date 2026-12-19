import cliProgress from 'cli-progress';

if (typeof cliProgress.SingleBar !== 'function') {
  throw new Error('cli-progress has no SingleBar');
}
