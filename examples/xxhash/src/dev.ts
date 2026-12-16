#!/usr/bin/env node
// Runs the app from source, with nothing built: `sigil build` cannot inline the addon, so there is
// no `build` script here -- `sigil package` is how this app becomes something to run without
// `node_modules`, and this is how it is run before that.
import schema from './index.ts';
import { main } from '@ttylabs/sigil';

await main({ schema });
