// a replacement behind a feature that is off leaves the walked command (SIG-1490)
export default {
  commands: {
    migrate: {
      feature: 'beta',
      run() {
        console.log('replaced');
      },
    },
  },
};
