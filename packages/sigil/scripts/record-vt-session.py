#!/usr/bin/env python3
"""Records what a program writes to a pty of a fixed size, as JSON.

usage: record.py COLS ROWS OUT.json -- command [args...] < steps

Steps (argv after --steps): each is `wait:SECONDS` or `send:TEXT` with C-style escapes.
"""
import fcntl, json, os, pty, select, struct, sys, termios, time, codecs

def main():
    cols, rows, out = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
    rest = sys.argv[4:]
    i = rest.index('--')
    cmd = rest[i + 1:]
    steps = rest[:i]
    env = dict(os.environ, TERM='xterm-256color', LANG='en_US.UTF-8', COLUMNS=str(cols), LINES=str(rows))
    pid, fd = pty.fork()
    if pid == 0:
        os.execvpe(cmd[0], cmd, env)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))
    chunks = []
    def drain(seconds):
        end = time.time() + seconds
        while time.time() < end:
            r, _, _ = select.select([fd], [], [], 0.05)
            if r:
                try:
                    data = os.read(fd, 65536)
                except OSError:
                    return False
                if not data:
                    return False
                chunks.append(data)
        return True
    alive = drain(float(os.environ.get('WARM', '0.6')))
    for step in steps:
        kind, _, arg = step.partition(':')
        if kind == 'wait':
            alive = drain(float(arg))
        elif kind == 'send':
            os.write(fd, codecs.decode(arg, 'unicode_escape').encode('latin-1'))
            alive = drain(0.4)
        if not alive:
            break
    drain(0.5)
    try:
        os.kill(pid, 9)
    except OSError:
        pass
    data = b''.join(chunks)
    json.dump({'cols': cols, 'rows': rows, 'command': cmd, 'steps': steps, 'text': data.decode('utf-8', 'replace')}, open(out, 'w'))
    print(out, len(data), 'bytes')
main()
