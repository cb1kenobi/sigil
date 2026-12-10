import schema from './index.js';
// The host run from source: nothing built, so `main()` is called here and the
// extension is mounted from the directory the environment names.
import { main } from '@ttylabs/sigil';

await main({ schema });
