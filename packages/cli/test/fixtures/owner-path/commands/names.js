import * as components from '@ttylabs/sigil/components';
import { Fragment } from '@ttylabs/sigil/jsx-runtime';
import { COMPONENT_NAMES, For, Loading, Show } from '@ttylabs/sigil/renderer';

// every framework component this app can reach, by the name it carries in this bundle
const reachable = { ...components, For, Fragment, Loading, Show };

export default {
  desc: 'Prints the framework components whose name is not the one the source gave them',
  run() {
    const wrong = COMPONENT_NAMES.filter((name) => reachable[name]?.name !== name);
    console.log(JSON.stringify(wrong));
  },
};
