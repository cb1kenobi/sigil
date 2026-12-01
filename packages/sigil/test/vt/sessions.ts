/**
 * Sessions recorded from real programs, as the bytes they wrote to a terminal.
 *
 * Each one is what \`scripts/record-vt-session.py\` captured from a program run
 * under a pty of the stated size, with \`TERM=xterm-256color\`, after the stated
 * keys were typed at it. They are the evidence the parser was written against
 * programs rather than against the author's idea of them: \`vim\`, \`less\`,
 * \`nano\` and \`top\` are full-screen applications that move the cursor, clear
 * and scroll regions, switch screens and ask the terminal questions, and \`ls\`
 * and \`git log\` are the plain coloured output that is most of what a terminal
 * ever shows. Replaying them is deterministic whatever the program would print
 * today -- the bytes are fixed here.
 *
 * Generated, so a recording is replaced by running the script again and not edited.
 */

export interface Session {
  readonly cols: number;
  /** The command and its arguments. */
  readonly command: readonly string[];
  readonly rows: number;
  /** The keys typed, in order, as the recorder was given them. */
  readonly steps: readonly string[];
  /** Everything the program wrote, decoded as UTF-8. */
  readonly text: string;
}

export const SESSIONS: Record<string, Session> = {
  vim: {
    cols: 60,
    command: ['vim', '-n', '-u', 'NONE', '-N', 'sample.txt'],
    rows: 12,
    steps: ['send:jjAappended', 'send:\\x1b', 'wait:0.5'],
    text: '\u001b[?1049h\u001b[>4;2m\u001b[?1h\u001b=\u001b[?2004h\u001b[?1004h\u001b[1;12r\u001b[?12h\u001b[?12l\u001b[22;2t\u001b[22;1t\u001b[27m\u001b[23m\u001b[29m\u001b[m\u001b[H\u001b[2J\u001b[?25l\u001b[12;1H"sample.txt" 3L, 44B\u001b[2;1H\u25bd\u001b[6n\u001b[2;1H  \u001b[3;1H\u001bPzz\u001b\\\u001b[0%m\u001b[6n\u001b[3;1H           \u001b[1;1H\u001b[>c\u001b[1;1Hline one\r\nline two has a tab      here\u001b[2;29H\u001b[K\u001b[3;1Hthird line\u001b[3;11H\u001b[K\u001b[4;1H\u001b[94m~                                                           \u001b[5;1H~                                                           \u001b[6;1H~                                                           \u001b[7;1H~                                                           \u001b[8;1H~                                                           \u001b[9;1H~                                                           \u001b[10;1H~                                                           \u001b[11;1H~                                                           \u001b[1;1H\u001b[?25h\u001b[?4m\r\n\r\n\u001b[?25l\u001b[m\u001b[12;1H\u001b[1m-- INSERT --\u001b[m\u001b[12;14H\u001b[K\u001b[3;11Happended\u001b[?25h\u001b[12;1H\u001b[K\u001b[3;18H\u001b[?25l\u001b[12;50H^[\u001b[3;18H\u001b[?25h\u001b[?25l\u001b[12;50H  \u001b[3;19H\b\u001b[?25h',
  },
  vimscroll: {
    cols: 60,
    command: ['vim', '-n', '-u', 'NONE', '-N', 'long.txt'],
    rows: 12,
    steps: ['send:G', 'send:Ofresh line\\x1b', 'send:3\\x05', 'wait:0.3'],
    text: '\u001b[?1049h\u001b[>4;2m\u001b[?1h\u001b=\u001b[?2004h\u001b[?1004h\u001b[1;12r\u001b[?12h\u001b[?12l\u001b[22;2t\u001b[22;1t\u001b[27m\u001b[23m\u001b[29m\u001b[m\u001b[H\u001b[2J\u001b[?25l\u001b[12;1H"long.txt" 40L, 1720B\u001b[2;1H\u25bd\u001b[6n\u001b[2;1H  \u001b[3;1H\u001bPzz\u001b\\\u001b[0%m\u001b[6n\u001b[3;1H           \u001b[1;1H\u001b[>c\u001b[1;1Hline 01 of the file, long enough to matter\r\nline 02 of the file, long enough to matter\u001b[2;43H\u001b[K\u001b[3;1Hline 03 of the file, long enough to matter\u001b[3;43H\u001b[K\u001b[4;1Hline 04 of the file, long enough to matter\r\nline 05 of the file, long enough to matter\r\nline 06 of the file, long enough to matter\r\nline 07 of the file, long enough to matter\r\nline 08 of the file, long enough to matter\r\nline 09 of the file, long enough to matter\r\nline 10 of the file, long enough to matter\r\nline 11 of the file, long enough to matter\u001b[1;1H\u001b[?25h\u001b[?4m\u001b[?25l\u001b[12;50HG\u001b[1;1H\u001b[12;50H \u001b[11;1H\u001b[1;6H30\u001b[2;6H31\u001b[3;6H32\u001b[4;6H33\u001b[5;6H34\u001b[6;6H35\u001b[7;6H36\u001b[8;6H37\u001b[9;6H38\u001b[10;6H39\u001b[11;6H40\r\u001b[?25h\u001b[?25l\r\n\u001b[1m-- INSERT --\u001b[m\u001b[12;13H\u001b[K\u001b[12;1H\u001b[K\u001b[11;10H\rfresh line\u001b[11;12H\u001b[K\u001b[12;1H\u001b[1m-- INSERT --\u001b[11;11H\u001b[m\u001b[12;50H^[\u001b[11;10H\u001b[?25h\u001b[?25l\u001b[12;50H  \u001b[11;11H\u001b[12;1H\u001b[K\u001b[11;10H\u001b[?25h\u001b[?25l\u001b[12;50H3^E\u001b[11;10H\u001b[12;50H   \u001b[8;10H\u001b[1;11r\u001b[1;1H\u001b[3M\u001b[1;12r\u001b[9;1Hline 40 of the file, long enough to matter\r\n\u001b[94m~                                                           \u001b[11;1H~                                                           \u001b[8;10H\u001b[?25h',
  },
  less: {
    cols: 60,
    command: ['less', '-N', 'long.txt'],
    rows: 12,
    steps: ['send:jjj', 'wait:0.3'],
    text: '\u001b[?1h\u001b=\r      \u001b[1m1\u001b[0m line 01 of the file, long enough to matter\u001b[m\r\n      \u001b[1m2\u001b[0m line 02 of the file, long enough to matter\u001b[m\r\n      \u001b[1m3\u001b[0m line 03 of the file, long enough to matter\u001b[m\r\n      \u001b[1m4\u001b[0m line 04 of the file, long enough to matter\u001b[m\r\n      \u001b[1m5\u001b[0m line 05 of the file, long enough to matter\u001b[m\r\n      \u001b[1m6\u001b[0m line 06 of the file, long enough to matter\u001b[m\r\n      \u001b[1m7\u001b[0m line 07 of the file, long enough to matter\u001b[m\r\n      \u001b[1m8\u001b[0m line 08 of the file, long enough to matter\u001b[m\r\n      \u001b[1m9\u001b[0m line 09 of the file, long enough to matter\u001b[m\r\n     \u001b[1m10\u001b[0m line 10 of the file, long enough to matter\u001b[m\r\n     \u001b[1m11\u001b[0m line 11 of the file, long enough to matter\u001b[m\r\n\u001b[7mlong.txt\u001b[27m\u001b[K\r\u001b[K     \u001b[1m12\u001b[0m line 12 of the file, long enough to matter\u001b[m\r\n:\u001b[K\r\u001b[K     \u001b[1m13\u001b[0m line 13 of the file, long enough to matter\u001b[m\r\n:\u001b[K\r\u001b[K     \u001b[1m14\u001b[0m line 14 of the file, long enough to matter\u001b[m\r\n:\u001b[K',
  },
  nano: {
    cols: 60,
    command: ['nano', '--nonewlines', 'sample.txt'],
    rows: 12,
    steps: ['send:hello nano', 'send:\\x18', 'wait:0.3'],
    text: '\u001b[?1049h\u001b[1;12r\u001b[1;1H\u001b[J\u001b[7m  UW PICO 5.09                 New Buffer                   \u001b[27m\u001b[11;1H\u001b[K\u001b[12;1H\u001b[K\u001b[11;1H\u001b[7m^\u001b[27m\u001b[7mG\u001b[27m Get Hel\u001b[7m^\u001b[27m\u001b[7mO\u001b[27m WriteOu\u001b[7m^\u001b[27m\u001b[7mR\u001b[27m Read Fi\u001b[7m^\u001b[27m\u001b[7mY\u001b[27m Prev Pg\u001b[7m^\u001b[27m\u001b[7mK\u001b[27m Cut Tex\u001b[7m^\u001b[27m\u001b[7mC\u001b[27m Cur Pos\u001b[12;1H\u001b[7m^\u001b[27m\u001b[7mX\u001b[27m Exit   \u001b[7m^\u001b[27m\u001b[7mJ\u001b[27m Justify\u001b[7m^\u001b[27m\u001b[7mW\u001b[27m Where i\u001b[7m^\u001b[27m\u001b[7mV\u001b[27m Next Pg\u001b[7m^\u001b[27m\u001b[7mU\u001b[27m UnCut T\u001b[7m^\u001b[27m\u001b[7mT\u001b[27m To Spe\u001b[K\u001b[3;1H\u001b[10;1H                                                            \u001b[10;23H\u001b[7m[ Reading file ]\u001b[27m\u001b[10;1H                                                            \u001b[10;23H\u001b[7m[ Read 3 lines ]\u001b[27m\u001b[1;1H\u001b[J\u001b[7m  UW PICO 5.09              File: sample.txt                \u001b[27m\u001b[3;1Hline one\u001b[4;1Hline two has a tab      here\u001b[5;1Hthird line\u001b[11;1H\u001b[K\u001b[12;1H\u001b[K\u001b[11;1H\u001b[7m^\u001b[27m\u001b[7mG\u001b[27m Get Hel\u001b[7m^\u001b[27m\u001b[7mO\u001b[27m WriteOu\u001b[7m^\u001b[27m\u001b[7mR\u001b[27m Read Fi\u001b[7m^\u001b[27m\u001b[7mY\u001b[27m Prev Pg\u001b[7m^\u001b[27m\u001b[7mK\u001b[27m Cut Tex\u001b[7m^\u001b[27m\u001b[7mC\u001b[27m Cur Pos\u001b[12;1H\u001b[7m^\u001b[27m\u001b[7mX\u001b[27m Exit   \u001b[7m^\u001b[27m\u001b[7mJ\u001b[27m Justify\u001b[7m^\u001b[27m\u001b[7mW\u001b[27m Where i\u001b[7m^\u001b[27m\u001b[7mV\u001b[27m Next Pg\u001b[7m^\u001b[27m\u001b[7mU\u001b[27m UnCut T\u001b[7m^\u001b[27m\u001b[7mT\u001b[27m To Spe\u001b[K\u001b[3;1H\u001b[1;25H\u001b[7mFile: sample.txt          Modified\u001b[27m\u001b[3;1H\u001b[4hh\u001b[4l\u001b[3;2H\u001b[4he\u001b[4l\u001b[3;3H\u001b[3;4H\u001b[4hl\u001b[4l\u001b[3;4H\u001b[3;5H\u001b[4hl\u001b[4l\u001b[3;5H\u001b[4ho\u001b[4l\u001b[3;6H\u001b[4h \u001b[4l\u001b[3;7H\u001b[4hn\u001b[4l\u001b[3;8H\u001b[4ha\u001b[4l\u001b[3;9H\u001b[4hn\u001b[4l\u001b[3;10H\u001b[4ho\u001b[4l\u001b[3;11H\u001b[11;1H          \u001b[7mY\u001b[27m Yes                                             \u001b[12;2H\u001b[7mC\u001b[27m Cancel \u001b[7mN\u001b[27m No                                             \u001b[K\u001b[10;1H                                                            \u001b[10;1H\u001b[7mSave modified buffer (ANSWERING "No" WILL DESTROY CHANGES) ?\u001b[27m\u001b[7m',
  },
  top: {
    cols: 80,
    command: ['top', '-n', '4', '-o', 'cpu'],
    rows: 14,
    steps: ['wait:2.5'],
    text: '\u001b[?1049h\u001b[1;14r\u001b(B\u001b[m\u001b[4l\u001b[?7h\u001b[?1034h\u001b[?1h\u001b=\u001b[H\u001b[2JProcesses: 1013 total, 3 running, 1 stuck, 1009 sleeping, 8301 threads\r\u001b[2d02:50:36 Load Avg: 17.01, 26.21, 16.86\r\u001b[3dCPU usage: 20.0% user, 11.13% sys, 68.86% idle\r\u001b[4dSharedLibs: 1045M resident, 171M data, 126M linkedit.\r\u001b[5dMemRegions: 2213837 total, 13G resident, 174M private, 3862M shared.\r\u001b[6dPhysMem: 39G used (4859M wired, 11G compressor), 8158M unused.\r\u001b[7dVM: 586T vsize, 57G framework vsize, 31760960(0) swapins, 34898534(0) swapouts.\r\u001b[8dNetworks: packets: 41916416/67G in, 20697961/47G out.\r\u001b[9dDisks: 94863235/3204G read, 187435782/5036G written.\r\u001b[11dPID    COMMAND\u001b[21G\u001b(B\u001b[0;7m%CPU\u001b(B\u001b[m TIME     #TH  #WQ  #POR MEM   PURG CMPRS PGRP  PPID\r\u001b[12d99548  VTDecoderXPC 0.0  00:01.08 2    1    67   5665K 0B   4816K 99548 1\r\u001b[13d99538  stickersd    0.0  00:05.71 2    1    113  9168K 0B   8592K 99538 1\r\u001b[14d99139  plugin-conta 0.0  00:01.43 25   1    105  26M   0B   24M   53102 53102\b\u001b[2;13r\u001b[13;1H\n\u001b[1;14r\u001b[1;15H5\u001b[1;24H4\u001b[1;36H011 sleeping, 8337 threads          02:50:37\r\u001b[2dLoad Avg: 15.73, 25.79, 16.77  CPU usage: 16.76% user, 5.10% sys, 78.12% idle\u001b[4;14H417 total, 647M resident, 174M private, 3873\u001b[2P\u001b[5;10H40\u001b[5;20H5052\u001b[5;50H7454\u001b[6;7H7\u001b[7;25H554\u001b[7;41H8094\u001b[8;15H6\u001b[8;37H5\u001b[10d     #WQ  #POR MEM    PURG CMPRS PGRP\u001b[K\r\u001b[11d616    WindowServer 33.5 45:31:29 27      4    9325 988M+  0B-  369M- 616\r\u001b[12d1406   Magnet       13.3 06:16:08 5       3    356  96M    0B   82M   1406\r\u001b[13d0\u001b[8Gkernel_task  8.8  29:44:04 1094/19 0    4    31M+   0B   0B    0\r\u001b[14d66215  top          8.3\u001b[14;32H89 1/1     0    29+  8720K+ 0B   0B    66215\u001b[K\b',
  },
  ls: {
    cols: 60,
    command: ['ls', '-G', '-F', 'repo'],
    rows: 12,
    steps: [],
    text: '\u001b[1m\u001b[36mbin\u001b[39;49m\u001b[0m/        \u001b[1m\u001b[36mlibexec\u001b[39;49m\u001b[0m/    \u001b[1m\u001b[36msbin\u001b[39;49m\u001b[0m/       \u001b[1m\u001b[36mstandalone\u001b[39;49m\u001b[0m/ \u001b[35mX11R6\u001b[39;49m\u001b[0m@\r\n\u001b[1m\u001b[36mlib\u001b[39;49m\u001b[0m/        \u001b[1m\u001b[36mlocal\u001b[39;49m\u001b[0m/      \u001b[1m\u001b[36mshare\u001b[39;49m\u001b[0m/      \u001b[35mX11\u001b[39;49m\u001b[0m@\r\n',
  },
  gitlog: {
    cols: 50,
    command: [
      'git',
      '-C',
      'repo',
      '-c',
      'color.ui=always',
      '-c',
      'core.pager=cat',
      'log',
      '--oneline',
      '--decorate',
      '--graph',
    ],
    rows: 8,
    steps: [],
    text: '* \u001b[33me238a3d\u001b[m\u001b[33m (\u001b[m\u001b[1;36mHEAD\u001b[m\u001b[33m -> \u001b[m\u001b[1;32mmain\u001b[m\u001b[33m)\u001b[m fix a bug in the parser\r\n* \u001b[33m843762f\u001b[m\u001b[33m (\u001b[m\u001b[1;33mtag: \u001b[m\u001b[1;33mv1.0\u001b[m\u001b[33m)\u001b[m add the parser\r\n* \u001b[33m767880c\u001b[m first commit\r\n',
  },
};
