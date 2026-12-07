export default {
  desc: 'Starts, inside the call, a decrypt that was made before any call',
  run() {
    // made by `index.ts`, before `main()` opened its slot
    const { decrypt, fail } = globalThis.crashAppDecrypt;
    decrypt.start();
    fail();
  },
};
