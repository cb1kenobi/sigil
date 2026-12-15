import { seeded } from '@ttylabs/sigil/canvas';
import { decrypt } from '@ttylabs/sigil/components/decrypt';

await decrypt('Setec Astronomy: too many secrets', { random: seeded(1989) });
