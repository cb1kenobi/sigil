// the list spelling of `gated-map`
export default {
  commands: [
    {
      name: 'migrate',
      feature: 'beta',
      run() {
        console.log('replaced');
      },
    },
  ],
};
