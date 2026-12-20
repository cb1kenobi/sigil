import ora from 'ora';

if (typeof ora !== 'function') {
  throw new Error('ora is not a function');
}
