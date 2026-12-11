// Says what COLORTERM it was given, null for none, and ends by falling off the end, so
// that nothing it wrote is lost to an exit.
process.stdout.write(`${JSON.stringify({ colorterm: process.env.COLORTERM ?? null })}\n`);
