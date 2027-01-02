module.exports=[88549,a=>{"use strict";var b=a.i(79558),c=a.i(42352),d=a.i(53510),e=a.i(2157),f=a.i(50227);let g=(0,f.join)(process.cwd(),"src","reference"),h=`## Built-in commands

The framework adds these commands to every sigil app, \`sigil\` included, unless the app turns one off or declares its own. The reference is written from what an app declares, so they have no page of their own.

| Command | What it does | Documented in |
| --- | --- | --- |
| \`sigil completion\` | Print a shell completion script, or install one | [The completion command](${c.B}/docs/parser#the-completion-command) |
| \`sigil help\` | Show help for a command, as \`--help\` does | [Help](${c.B}/docs/parser#help) |
| \`sigil schema\` | Print each command's input as JSON Schema | [The \`schema\` command](${c.B}/docs/agent-friendly#describe-the-input-the-schema-command) |
`;function i(){let a;try{a=(0,e.readdirSync)(g)}catch(a){if(a?.code==="ENOENT")return[];throw a}return a.filter(a=>a.endsWith(".md")).map(a=>{var c;let i,j,k;return c=a.slice(0,-3),k=-1===(j=(i=(0,e.readFileSync)((0,f.join)(g,a),"utf-8").replaceAll("\r\n","\n")).startsWith("---\n")?i.indexOf("\n---\n",3):-1)?{}:function(a){let b={};for(let c of a.split("\n")){let a=c.indexOf(":");if(!(a<1))try{b[c.slice(0,a).trim()]=JSON.parse(c.slice(a+1).trim())}catch{}}return b}(i.slice(4,j)),{body:function(a,c){if("index"===a)return`${c.trimEnd()}

${h}`;let e=c.indexOf("\n## Usage\n");if(-1===e)return c;let f=c.indexOf("\n## Examples\n"),g=c.slice(e,-1===f?void 0:f).trim(),i=(0,b.Q)(a),j=-1===f?void 0:c.slice(f).trim().replaceAll(/^```\n(.+)\n```$/gmu,(a,b)=>(function(a,b){let c=b.find(b=>b.command===a);if(void 0===c)return`\`\`\`sh cwd=""
${a}
\`\`\``;let e=(0,d.f)(c.output),f=Math.max(2,...[...e.matchAll(/`{3,}/gu)].map(a=>a[0].length)),g="`".repeat(f+1);return`${g}console cwd=${c.cwd}
$ ${a}
${e}
${g}`})(b,i));return`${[c.slice(0,e).trim(),(0,b.X)(a),j,g].filter(a=>void 0!==a).join("\n\n")}
`}(c,-1===j?i:i.slice(j+5).trimStart()),description:"string"==typeof k.description?k.description:void 0,path:Array.isArray(k.path)?k.path:[],slug:c,title:"string"==typeof k.title?k.title:c}}).sort((a,b)=>(function(a,b){for(let c=0;c<Math.min(a.length,b.length);c++){let d=a[c],e=b[c];if(d!==e)return d<e?-1:1}return a.length-b.length})(a.path,b.path))}function j(a){return"index"===a?"/reference":`/reference/${encodeURIComponent(a)}`}a.s(["A",0,function(a){return i().find(b=>b.slug===a)},"D",0,j,"I",0,"Every sigil command, with its arguments and options.","K",0,function(a){return`website/src/reference/${a}.md`},"O",0,function(a){return(0,f.join)(g,`${a}.md`)},"W",0,function(a){return a?.startsWith(`${c.B}/docs/`)?a.slice(c.B.length):void 0===a||!a.endsWith(".md")||/^[a-z]+:|^\//iu.test(a)?a:j(decodeURIComponent(a.slice(0,-3)))},"c",0,i])}];

//# sourceMappingURL=website_src_lib_reference_ts_0v658w4hc0xzw._.js.map