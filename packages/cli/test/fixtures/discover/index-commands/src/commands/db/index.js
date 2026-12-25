// an index declaring `commands` of its own adds to the walked ones (SIG-1460)
export default {
  commands: {
    status: {
      run() {
        console.log('status');
      },
    },
  },
};
