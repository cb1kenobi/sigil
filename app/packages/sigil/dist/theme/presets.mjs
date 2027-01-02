const e=`
.sigil-accent { color: initial; font-weight: bold }
.sigil-muted { color: initial; dim: true }
.sigil-heading { color: initial; font-weight: bold; text-decoration: underline }
.sigil-success { color: initial; font-weight: bold }
.sigil-error { color: initial; bold: true; italic: true }
.sigil-warn { color: initial; text-decoration: underline }
.sigil-info { color: initial; italic: true }

@media (prefers-color-scheme: light) {
  .sigil-muted { color: gray; dim: false }
}
`,t=`
.sigil-accent { color: green }
.sigil-muted { color: gray; dim: false }
.sigil-heading { color: brightGreen }
.sigil-success { color: brightGreen }
.sigil-error { color: red }
.sigil-warn { color: yellow }
.sigil-info { color: cyan }

@media (min-color-level: 2) {
  .sigil-accent { color: palette(46) }
  .sigil-muted { color: palette(243) }
  .sigil-heading { color: palette(83) }
  .sigil-success { color: palette(46) }
  .sigil-error { color: palette(203) }
  .sigil-warn { color: palette(227) }
  .sigil-info { color: palette(51) }
}

@media (min-color-level: 2) and (prefers-color-scheme: light) {
  .sigil-accent { color: palette(28) }
  .sigil-muted { color: palette(241) }
  .sigil-heading { color: palette(22) }
  .sigil-success { color: palette(28) }
  .sigil-error { color: palette(160) }
  .sigil-warn { color: palette(130) }
  .sigil-info { color: palette(30) }
}
`,n=`
.sigil-accent { color: magenta }
.sigil-muted { color: gray; dim: false }
.sigil-heading { color: brightMagenta }
.sigil-success { color: green }
.sigil-error { color: red }
.sigil-warn { color: yellow }
.sigil-info { color: blue }

@media (min-color-level: 2) {
  .sigil-accent { color: palette(171) }
  .sigil-muted { color: palette(243) }
  .sigil-heading { color: palette(183) }
  .sigil-success { color: palette(120) }
  .sigil-error { color: palette(203) }
  .sigil-warn { color: palette(221) }
  .sigil-info { color: palette(111) }
}

@media (min-color-level: 2) and (prefers-color-scheme: light) {
  .sigil-accent { color: palette(127) }
  .sigil-muted { color: palette(241) }
  .sigil-heading { color: palette(90) }
  .sigil-success { color: palette(28) }
  .sigil-error { color: palette(160) }
  .sigil-warn { color: palette(130) }
  .sigil-info { color: palette(26) }
}
`,r=`
.sigil-accent { color: yellow }
.sigil-muted { color: gray; dim: false }
.sigil-heading { color: brightYellow }
.sigil-success { color: green }
.sigil-error { color: brightRed }
.sigil-warn { color: brightYellow }
.sigil-info { color: magenta }

@media (min-color-level: 2) {
  .sigil-accent { color: palette(214) }
  .sigil-muted { color: palette(243) }
  .sigil-heading { color: palette(222) }
  .sigil-success { color: palette(148) }
  .sigil-error { color: palette(203) }
  .sigil-warn { color: palette(220) }
  .sigil-info { color: palette(176) }
}

@media (min-color-level: 2) and (prefers-color-scheme: light) {
  .sigil-accent { color: palette(166) }
  .sigil-muted { color: palette(241) }
  .sigil-heading { color: palette(130) }
  .sigil-success { color: palette(28) }
  .sigil-error { color: palette(160) }
  .sigil-warn { color: palette(94) }
  .sigil-info { color: palette(97) }
}
`,i=`
.sigil-accent { color: brightMagenta }
.sigil-muted { color: gray; dim: false }
.sigil-heading { color: brightCyan }
.sigil-success { color: brightGreen }
.sigil-error { color: brightRed }
.sigil-warn { color: brightYellow }
.sigil-info { color: cyan }

@media (min-color-level: 2) {
  .sigil-accent { color: palette(201) }
  .sigil-muted { color: palette(243) }
  .sigil-heading { color: palette(51) }
  .sigil-success { color: palette(118) }
  .sigil-error { color: palette(203) }
  .sigil-warn { color: palette(227) }
  .sigil-info { color: palette(45) }
}

@media (min-color-level: 2) and (prefers-color-scheme: light) {
  .sigil-accent { color: palette(162) }
  .sigil-muted { color: palette(241) }
  .sigil-heading { color: palette(31) }
  .sigil-success { color: palette(28) }
  .sigil-error { color: palette(160) }
  .sigil-warn { color: palette(130) }
  .sigil-info { color: palette(24) }
}
`;export{r as AMBER,e as MONO,i as NEON,t as PHOSPHOR,n as VIOLET};