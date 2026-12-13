// What `spaced-decrypt.js` gives `index.ts`: under `noImplicitAny` an import with no
// declaration is TS7016, and the module is JavaScript on purpose.
export function spacedDecrypt(): { decrypt: unknown; fail(): void };
