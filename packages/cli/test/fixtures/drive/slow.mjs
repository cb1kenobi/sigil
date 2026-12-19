// A program that starts slowly: nothing for 800 ms, and then its screen.
setTimeout(() => process.stdout.write('drawn at last\r\n'), 800);
setTimeout(() => process.exit(0), 60_000);
