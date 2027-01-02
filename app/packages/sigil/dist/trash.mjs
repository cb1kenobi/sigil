import{t as X}from"./i18n-8beed278.mjs";import{baseDir as Z,cache as ue}from"./paths.mjs";import{lstat as r,mkdir as i,open as a,readFile as o,readdir as s,realpath as c,rename as l,unlink as u}from"node:fs/promises";import{basename as d,dirname as f,extname as p,isAbsolute as m,join as h,relative as ee,resolve as g,sep as te}from"node:path";import{system32 as ne}from"./which.mjs";import{execFile as _}from"node:child_process";async function v(e){try{return await r(e),!0}catch{return!1}}async function y(e,t){if(await r(e),await v(t))throw Object.assign(Error(X`something is already there`),{code:`EEXIST`});await i(f(t),{recursive:!0}),await l(e,t)}async function re(e,t){let n=t.device??ie;await r(e);let a=await c(f(e)),o=h(a,d(e)),s=await n(o);if(await n(a)!==s)throw Error(X`it is the top of a mount`);let l=h(t.dataHome,`Trash`);if(await n(await ae(l))===s){if(await i(h(l,`files`),{mode:448,recursive:!0}),await i(h(l,`info`),{mode:448,recursive:!0}),(await r(l)).isSymbolicLink()||!await T(l))throw Error(X`its trash at ${l} holds a link where a directory should be`);return E(o,l,o,t.now)}let u=t.uid??process.getuid?.();if(u===void 0)throw Error(X`it is on another device, and there is no user id to name a trash there`);let p=await b(a,s,n),m=await x(p,u);if(m===void 0)throw Error(X`it is on another device, whose trash at ${p} cannot be used`);return E(o,m,ee(p,o),t.now)}async function ie(e){return String((await r(e,{bigint:!0})).dev)}async function ae(e){let t=e;for(;;)try{return await r(t),t}catch{let e=f(t);if(e===t)return t;t=e}}async function b(e,t,n){let r=e;for(;;){let e=f(r);if(e===r||await n(e)!==t)return r;r=e}}async function x(e,t){if(await S(e,t)){let n=await C(h(e,`.Trash`,String(t)),t);if(n)return n}return C(h(e,`.Trash-${t}`),t)}async function S(e,t){let n=await r(h(e,`.Trash`)).catch(()=>void 0);return n?.isDirectory()===!0&&!!(n.mode&512)&&await oe(e,n.uid,t)}async function oe(e,t,n){if(t===0||t===n)return!0;let i=await r(e).catch(()=>void 0);return i!==void 0&&!(i.mode&2)}async function C(e,t){try{await i(e,{mode:448})}catch(e){if(e.code!==`EEXIST`)return}if(await w(e,t)){try{await i(h(e,`files`),{mode:448,recursive:!0}),await i(h(e,`info`),{mode:448,recursive:!0})}catch{return}return await T(e)?e:void 0}}async function w(e,t){let n=await r(e).catch(()=>void 0);return n?.isDirectory()===!0&&n.uid===t}async function T(e){for(let t of[`files`,`info`])if(!(await r(h(e,t)).catch(()=>void 0))?.isDirectory())return!1;return!0}async function E(e,t,n,r=/* @__PURE__ */ new Date){let i=d(e),o=`[Trash Info]
Path=${n.split(te).map(encodeURIComponent).join(`/`)}
DeletionDate=${function(e){let t=e=>String(e).padStart(2,`0`);return`${String(e.getFullYear()).padStart(4,`0`)}-${t(e.getMonth()+1)}-${t(e.getDate())}T${t(e.getHours())}:${t(e.getMinutes())}:${t(e.getSeconds())}`}(r)}
`;for(let n=1;;n++){let r=D(i,n),s=h(t,`info`,`${r}.trashinfo`),c=h(t,`files`,r),d;try{d=await a(s,`wx`,384)}catch(e){if(e.code===`EEXIST`)continue;throw e}try{await d.writeFile(o)}finally{await d.close()}try{if(await v(c)){await u(s);continue}await l(e,c)}catch(e){throw await u(s).catch(()=>{}),e}return{info:s,path:c}}}function D(e,t){if(t===1)return e;let n=p(e);return`${e.slice(0,e.length-n.length)}.${t}${n}`}async function O(e){let t=[],n=h(e.dataHome,`Trash`);(await r(n).catch(()=>void 0))?.isDirectory()&&await T(n)&&t.push({base:e.dataHome,dir:n});let i=e.uid??process.getuid?.();if(i!==void 0){let n=await(e.mounts??F)(),r=await Promise.all(n.map(async e=>{let t=[],n=h(e,`.Trash`,String(i));await S(e,i)&&await k(n,i)&&t.push({base:e,dir:n});let r=h(e,`.Trash-${i}`);return await k(r,i)&&t.push({base:e,dir:r}),t}));t.push(...r.flat())}let a=/* @__PURE__ */ new Set,o=[];for(let e of t){let{dev:t,ino:n}=await r(e.dir,{bigint:!0});a.has(`${t}:${n}`)||(a.add(`${t}:${n}`),o.push(...await j(e.dir,e.base)))}return o.sort(A)}async function k(e,t){return await w(e,t)&&await T(e)}function A(e,t){let n=e.deleted?.getTime()??-1/0,r=t.deleted?.getTime()??-1/0;return n===r?e.path<t.path?-1:+(e.path>t.path):n<r?1:-1}async function j(e,t){let n=[];for(let r of await s(h(e,`info`))){let i=r.endsWith(`.trashinfo`)?r.slice(0,-10):``;if(i===``)continue;let a=h(e,`files`,i),s;if(!await v(a))continue;try{s=await o(h(e,`info`,r),`utf8`)}catch(e){if(e.code===`ENOENT`)continue;throw e}let c=M(s);c!==void 0&&n.push({deleted:c.deleted,original:m(c.path)?c.path:h(t,c.path),path:a})}return n}function M(e){let t=``,n,r,i;for(let i of e.split(`
`)){let e=i.replace(/\r$/,``);e.startsWith(`[`)?t=e:t===`[Trash Info]`&&(n===void 0&&e.startsWith(`Path=`)?n=e.slice(5):r===void 0&&e.startsWith(`DeletionDate=`)&&(r=e.slice(13)))}if(n===void 0||n===``)return;try{i=decodeURIComponent(n)}catch{return}let a=r===void 0?void 0:function(e){let t=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(e);if(!t)return;let[n,r,i,a,o,s]=t.slice(1).map(Number);if(r<1||r>12||i<1||a>23||o>59||s>59)return;let c=/* @__PURE__ */ new Date(0);return c.setFullYear(n,r-1,i),c.setHours(a,o,s,0),c.getMonth()===r-1&&c.getDate()===i?c:void 0}(r);return a===void 0?{path:i}:{deleted:a,path:i}}const N=/* @__PURE__ */ new Set([`autofs`,`binfmt_misc`,`bpf`,`cgroup`,`cgroup2`,`configfs`,`debugfs`,`devpts`,`devtmpfs`,`efivarfs`,`fusectl`,`hugetlbfs`,`mqueue`,`nsfs`,`proc`,`pstore`,`rpc_pipefs`,`securityfs`,`selinuxfs`,`sysfs`,`tracefs`]),P=/* @__PURE__ */ new Set([`afs`,`ceph`,`cifs`,`coda`,`davfs`,`fuse.davfs2`,`fuse.gcsfuse`,`fuse.glusterfs`,`fuse.rclone`,`fuse.s3fs`,`fuse.sshfs`,`glusterfs`,`gpfs`,`lustre`,`ncpfs`,`nfs`,`nfs4`,`smb3`,`smbfs`]);async function F(){let e;try{e=await o(`/proc/self/mounts`,`utf8`)}catch{return[]}return function(e){let t=/* @__PURE__ */ new Set;for(let n of e.split(`
`)){let[,e,r]=n.split(` `);e&&r&&!N.has(r)&&!P.has(r)&&t.add(e.replace(/\\([0-7]{3})/g,(e,t)=>String.fromCharCode(parseInt(t,8))))}return[...t]}(e)}async function I(e,t){let n=f(e),r=h(f(n),`info`,`${d(e)}.trashinfo`);if(d(n)!==`files`||!await v(r))throw Error(X`the trash has no record of it`);await y(e,t),await u(r).catch(()=>{})}function L(e,t,n){return new Promise((r,i)=>{_(e,t,{encoding:`utf8`,env:n?{...process.env,...n}:process.env,windowsHide:!0},(t,n,a)=>{if(t){let r=t.code,o=a.trim()||n.trim()||X`exited with ${String(r)}`;i(Error(X`${e} failed: ${o}`,{cause:t}))}else r(n)})})}function R(){return ne(`WindowsPowerShell`,`v1.0`,`powershell.exe`)}async function z(e){let t=await L(`/usr/bin/osascript`,[`-l`,`JavaScript`,`-e`,`ObjC.import('Foundation');
function run(argv) {
  const url = $.NSURL.fileURLWithPath(argv[0]);
  const moved = $();
  const error = $();
  const ok = $.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError(url, moved, error);
  const answer = ok ? { path: moved.path.js } : { error: error.localizedDescription.js };
  return JSON.stringify(answer).replace(/[\\u007f-\\uffff]/g, (c) => '\\\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}`,e]),n;try{n=JSON.parse(t)}catch{throw Error(X`osascript answered ${JSON.stringify(t.trim())}`)}if(n.path===void 0)throw Error(n.error??X`osascript gave no reason`);return n.path}function B(){throw Object.assign(Error(X`macOS lets a program read the Trash only with Full Disk Access, and even then keeps where each item came from in Finder's own records, which are not read here`),{code:`ENOTSUP`})}async function V(e,t){let n=f(e);if(!(d(n)===`.Trash`||d(f(n))===`.Trashes`&&d(n)===String(process.getuid?.())))throw Error(X`it is not in a trash`);await y(e,t)}function H(e){if(e.length<24)return;let t=e.readBigUInt64LE(0),n;if(t===1n){if(e.length<544)return;n=e.subarray(24,544)}else if(t===2n){if(e.length<28)return;let t=e.readUInt32LE(24);if(e.length<28+t*2)return;n=e.subarray(28,28+t*2)}else return;let r=n.toString(`utf16le`),i=r.indexOf(`\0`),a=i===-1?r:r.slice(0,i);if(a!==``)return{deleted:/* @__PURE__ */ new Date(Number(e.readBigUInt64LE(16)/10000n)-116444736e5),original:a}}async function U(e){let t=[];for(let n of e){let e;try{e=await s(n)}catch(e){let t=e.code;if(t===`ENOENT`||t===`ENOTDIR`)continue;throw e}for(let r of e){if(!/^\$I/i.test(r))continue;let e=h(n,`$R${r.slice(2)}`),i;if(!await v(e))continue;try{i=await o(h(n,r))}catch(e){if(e.code===`ENOENT`)continue;throw e}let a=H(i);a!==void 0&&t.push({deleted:a.deleted,original:a.original,path:e})}}return t}async function W(){return function(e){let t=/S-1-\d+(?:-\d+)+/.exec(e)?.[0];if(t===void 0)throw Error(X`Windows did not say who the user is`);return e.split(/\r?\n/).map(e=>e.trim()).filter(e=>/^[A-Za-z]:\\$/.test(e)).map(e=>`${e}$Recycle.Bin\\${t}`)}(await L(R(),[`-NoProfile`,`-NonInteractive`,`-ExecutionPolicy`,`Bypass`,`-EncodedCommand`,Buffer.from(`$ErrorActionPreference = 'Stop'
& (Join-Path $env:SystemRoot 'System32\\whoami.exe') /user /fo csv /nh
[IO.DriveInfo]::GetDrives() | Where-Object { ($_.DriveType -eq 'Fixed' -or $_.DriveType -eq 'Removable') -and $_.IsReady } | ForEach-Object { $_.RootDirectory.FullName }
`,`utf16le`).toString(`base64`)]))}async function G(e,t){let n=d(e),r=h(f(e),`$I${n.slice(2)}`);if(!/^\$R/i.test(n)||!await v(r))throw Error(X`the Recycle Bin has no record of it`);await y(e,t),await u(r).catch(()=>{})}const K=`using System;
using System.Runtime.InteropServices;
using System.Text;

namespace SigilTrash {
  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IShellItem {
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem ppsi);
    void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
    void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
    void Compare(IShellItem psi, uint hint, out int piOrder);
  }

  [ComImport, Guid("04b0f1a7-9490-44bc-96e1-4296a31252e2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IFileOperationProgressSink {
    [PreserveSig] int StartOperations();
    [PreserveSig] int FinishOperations(int hrResult);
    [PreserveSig] int PreRenameItem(uint dwFlags, IShellItem psiItem, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName);
    [PreserveSig] int PostRenameItem(uint dwFlags, IShellItem psiItem, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName, int hrRename, IShellItem psiNewlyCreated);
    [PreserveSig] int PreMoveItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName);
    [PreserveSig] int PostMoveItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName, int hrMove, IShellItem psiNewlyCreated);
    [PreserveSig] int PreCopyItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName);
    [PreserveSig] int PostCopyItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName, int hrCopy, IShellItem psiNewlyCreated);
    [PreserveSig] int PreDeleteItem(uint dwFlags, IShellItem psiItem);
    [PreserveSig] int PostDeleteItem(uint dwFlags, IShellItem psiItem, int hrDelete, IShellItem psiNewlyCreated);
    [PreserveSig] int PreNewItem(uint dwFlags, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName);
    [PreserveSig] int PostNewItem(uint dwFlags, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName, [MarshalAs(UnmanagedType.LPWStr)] string pszTemplateName, uint dwFileAttributes, int hrNew, IShellItem psiNewItem);
    [PreserveSig] int UpdateProgress(uint iWorkTotal, uint iWorkSoFar);
    [PreserveSig] int ResetTimer();
    [PreserveSig] int PauseTimer();
    [PreserveSig] int ResumeTimer();
  }

  [ComImport, Guid("947aab5f-0a5c-4c13-b4d6-4bf7836fc9f8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IFileOperation {
    uint Advise(IFileOperationProgressSink pfops);
    void Unadvise(uint dwCookie);
    void SetOperationFlags(uint dwOperationFlags);
    void SetProgressMessage([MarshalAs(UnmanagedType.LPWStr)] string pszMessage);
    void SetProgressDialog(IntPtr popd);
    void SetProperties(IntPtr pproparray);
    void SetOwnerWindow(IntPtr hwndOwner);
    void ApplyPropertiesToItem(IShellItem psiItem);
    void ApplyPropertiesToItems(IntPtr punkItems);
    void RenameItem(IShellItem psiItem, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName, IFileOperationProgressSink pfopsItem);
    void RenameItems(IntPtr pUnkItems, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName);
    void MoveItem(IShellItem psiItem, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName, IFileOperationProgressSink pfopsItem);
    void MoveItems(IntPtr punkItems, IShellItem psiDestinationFolder);
    void CopyItem(IShellItem psiItem, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszCopyName, IFileOperationProgressSink pfopsItem);
    void CopyItems(IntPtr punkItems, IShellItem psiDestinationFolder);
    void DeleteItem(IShellItem psiItem, IFileOperationProgressSink pfopsItem);
    void DeleteItems(IntPtr punkItems);
    void NewItem(IShellItem psiDestinationFolder, uint dwFileAttributes, [MarshalAs(UnmanagedType.LPWStr)] string pszName, [MarshalAs(UnmanagedType.LPWStr)] string pszTemplateName, IFileOperationProgressSink pfopsItem);
    void PerformOperations();
    [return: MarshalAs(UnmanagedType.Bool)] bool GetAnyOperationsAborted();
  }

  public class Sink : IFileOperationProgressSink {
    // TSF_DELETE_RECYCLE_IF_POSSIBLE: set when the item will go to the bin, and
    // missing when the delete would be for good
    const uint RECYCLE = 0x80;
    public bool Refused;
    public int Result;
    public string Where;
    public int PreDeleteItem(uint dwFlags, IShellItem psiItem) {
      if ((dwFlags & RECYCLE) == 0) {
        Refused = true;
        return unchecked((int)0x80004004); // E_ABORT
      }
      return 0;
    }
    public int PostDeleteItem(uint dwFlags, IShellItem psiItem, int hrDelete, IShellItem psiNewlyCreated) {
      Result = hrDelete;
      if (psiNewlyCreated != null) {
        try {
          string path;
          psiNewlyCreated.GetDisplayName(0x80058000, out path); // SIGDN_FILESYSPATH
          Where = path;
        } catch (Exception) {
        }
      }
      return 0;
    }
    public int StartOperations() { return 0; }
    public int FinishOperations(int hrResult) { return 0; }
    public int PreRenameItem(uint dwFlags, IShellItem psiItem, string pszNewName) { return 0; }
    public int PostRenameItem(uint dwFlags, IShellItem psiItem, string pszNewName, int hrRename, IShellItem psiNewlyCreated) { return 0; }
    public int PreMoveItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, string pszNewName) { return 0; }
    public int PostMoveItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, string pszNewName, int hrMove, IShellItem psiNewlyCreated) { return 0; }
    public int PreCopyItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, string pszNewName) { return 0; }
    public int PostCopyItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, string pszNewName, int hrCopy, IShellItem psiNewlyCreated) { return 0; }
    public int PreNewItem(uint dwFlags, IShellItem psiDestinationFolder, string pszNewName) { return 0; }
    public int PostNewItem(uint dwFlags, IShellItem psiDestinationFolder, string pszNewName, string pszTemplateName, uint dwFileAttributes, int hrNew, IShellItem psiNewItem) { return 0; }
    public int UpdateProgress(uint iWorkTotal, uint iWorkSoFar) { return 0; }
    public int ResetTimer() { return 0; }
    public int PauseTimer() { return 0; }
    public int ResumeTimer() { return 0; }
  }

  public static class Bin {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void SHCreateItemFromParsingName(string pszPath, IntPtr pbc, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItem ppv);

    // FOF_SILENT | FOF_NOCONFIRMATION | FOF_ALLOWUNDO | FOF_NOCONFIRMMKDIR |
    // FOF_NOERRORUI | FOFX_RECYCLEONDELETE | FOFX_EARLYFAILURE: no dialog of any
    // kind, and the bin rather than a delete
    const uint FLAGS = 0x4 | 0x10 | 0x40 | 0x200 | 0x400 | 0x80000 | 0x100000;

    public static string Recycle(string path) {
      Guid iid = new Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe");
      IShellItem item;
      SHCreateItemFromParsingName(path, IntPtr.Zero, ref iid, out item);
      IFileOperation op = (IFileOperation)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("3ad05575-8857-4850-9277-11b85bdb8e09")));
      Sink sink = new Sink();
      op.SetOperationFlags(FLAGS);
      op.DeleteItem(item, sink);
      try {
        op.PerformOperations();
      } catch (COMException err) {
        if (!sink.Refused) {
          return Answer("error", err.Message);
        }
      }
      if (sink.Refused) {
        return Answer("refused", "");
      }
      if (sink.Result < 0) {
        return Answer("error", Marshal.GetExceptionForHR(sink.Result).Message);
      }
      if (op.GetAnyOperationsAborted()) {
        return Answer("error", "the operation was cancelled");
      }
      return Answer("path", sink.Where);
    }

    // JSON with everything past ASCII escaped, so nothing rests on the console's
    // code page
    public static string Answer(string key, string value) {
      StringBuilder out_ = new StringBuilder("{\\"" + key + "\\":");
      if (value == null) {
        out_.Append("null");
      } else {
        out_.Append('"');
        foreach (char c in value) {
          if (c == '"' || c == '\\\\') {
            out_.Append('\\\\').Append(c);
          } else if (c < 0x20 || c > 0x7e) {
            out_.AppendFormat("\\\\u{0:x4}", (int)c);
          } else {
            out_.Append(c);
          }
        }
        out_.Append('"');
      }
      return out_.Append('}').ToString();
    }
  }
}`;let q;async function se(e){return q??=function(e){return process.getBuiltinModule(`node:crypto`).createHash(`sha256`).update(e).digest(`hex`)}(K),(await Y(e,function(e,t){return e?h(e,`sigil`,`trash-${t.slice(0,16)}.bin`):void 0}(ue(),q),q)).path}async function ce(e,t,n,r){let i;try{i=await L(R(),[`-NoProfile`,`-NonInteractive`,`-STA`,`-ExecutionPolicy`,`Bypass`,`-EncodedCommand`,Buffer.from(r===`compile`?`$ErrorActionPreference = 'Stop'
$state = 'none'
function Compile([string]$dir) {
  $params = New-Object CodeDom.Compiler.CompilerParameters
  $params.GenerateInMemory = $false
  $params.OutputAssembly = Join-Path $dir 'SigilTrash.dll'
  $params.TempFiles = New-Object CodeDom.Compiler.TempFileCollection $dir, $false
  $built = (New-Object Microsoft.CSharp.CSharpCodeProvider).CompileAssemblyFromSource($params, [string]$env:SIGIL_TRASH_SOURCE)
  $failed = @($built.Errors | Where-Object { -not $_.IsWarning })
  if ($failed.Count) {
    throw [string]$failed[0]
  }
  $params.OutputAssembly
}
function Escape([string]$m) {
  ($m.ToCharArray() | ForEach-Object { if ([int]$_ -lt 32 -or [int]$_ -gt 126 -or $_ -eq '"' -or $_ -eq '\\') { '\\u{0:x4}' -f [int]$_ } else { [string]$_ } }) -join ''
}
try {
  $bin = $null
  $refused = $null
  # a library that is loaded from its own file stays locked for as long as this
  # process lives, so it cannot be removed here; an earlier call's is, once it is
  # old enough that nothing can still be using it
  Get-ChildItem -LiteralPath ([IO.Path]::GetTempPath()) -Directory -Filter 'sigil-trash-*' -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^sigil-trash-[0-9a-f]{32}$' -and $_.LastWriteTime -lt (Get-Date).AddHours(-1) } |
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
  $dir = Join-Path ([IO.Path]::GetTempPath()) ('sigil-trash-' + [Guid]::NewGuid().ToString('N'))
  [void][IO.Directory]::CreateDirectory($dir)
  $library = Compile $dir
  try {
    $assembly = [Reflection.Assembly]::LoadFrom($library)
    $bin = $assembly.GetType('SigilTrash.Bin', $true)
    $state = 'compiled'
  } catch {
    $refused = [string]$_.Exception.Message
  }
  if ($null -ne $refused) {
    [Console]::Out.Write('{"cache":"' + $state + '","answer":{"loadRefused":"' + (Escape $refused) + '"}}')
  } else {
    [Console]::Out.Write('{"cache":"' + $state + '","answer":' + $bin::Recycle([string]$env:SIGIL_TRASH_PATH) + '}')
  }
} catch {
  [Console]::Out.Write('{"cache":"' + $state + '","answer":{"error":"' + (Escape ([string]$_.Exception.Message)) + '"}}')
}
`:`$ErrorActionPreference = 'Stop'
$state = 'none'
function Compile([string]$dir) {
  $params = New-Object CodeDom.Compiler.CompilerParameters
  $params.GenerateInMemory = $false
  $params.OutputAssembly = Join-Path $dir 'SigilTrash.dll'
  $params.TempFiles = New-Object CodeDom.Compiler.TempFileCollection $dir, $false
  $built = (New-Object Microsoft.CSharp.CSharpCodeProvider).CompileAssemblyFromSource($params, [string]$env:SIGIL_TRASH_SOURCE)
  $failed = @($built.Errors | Where-Object { -not $_.IsWarning })
  if ($failed.Count) {
    throw [string]$failed[0]
  }
  $params.OutputAssembly
}
function Escape([string]$m) {
  ($m.ToCharArray() | ForEach-Object { if ([int]$_ -lt 32 -or [int]$_ -gt 126 -or $_ -eq '"' -or $_ -eq '\\') { '\\u{0:x4}' -f [int]$_ } else { [string]$_ } }) -join ''
}
try {
  $bin = $null
  $refused = $null
  $cache = [string]$env:SIGIL_TRASH_CACHE
  $entropy = [Text.Encoding]::UTF8.GetBytes('sigil-trash ' + $env:SIGIL_TRASH_KEY)
  $assembly = $null
  $sealer = $false
  if ($cache) {
    try {
      Add-Type -AssemblyName System.Security
      $sealer = $true
      $sealed = $null
      $file = New-Object IO.FileInfo $cache
      if ($file.Exists -and $file.Length -lt 1048576) {
        $sealed = [IO.File]::ReadAllBytes($cache)
      }
      if ($null -ne $sealed -and $sealed.Length -ge 44 -and ([BitConverter]::ToUInt32($sealed, 40) -band 4) -eq 0) {
        $bytes = [Security.Cryptography.ProtectedData]::Unprotect($sealed, $entropy, 'CurrentUser')
        $assembly = [Reflection.Assembly]::Load($bytes)
        $state = 'hit'
      }
    } catch {
      $assembly = $null
    }
  }
  if (-not $assembly) {
    $dir = Join-Path ([IO.Path]::GetTempPath()) ('sigil-trash-' + [Guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($dir)
    try {
      $bytes = [IO.File]::ReadAllBytes((Compile $dir))
    } finally {
      Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
    }
    try {
      $assembly = [Reflection.Assembly]::Load($bytes)
    } catch {
      $refused = [string]$_.Exception.Message
    }
    if ($null -eq $refused) {
      $state = 'built'
      if ($sealer) {
        $temp = $null
        try {
          $sealed = [Security.Cryptography.ProtectedData]::Protect($bytes, $entropy, 'CurrentUser')
          [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($cache))
          $temp = $cache + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
          $stream = New-Object IO.FileStream $temp, 'CreateNew', 'Write'
          try {
            $stream.Write($sealed, 0, $sealed.Length)
          } finally {
            $stream.Dispose()
          }
          if ([IO.File]::Exists($cache)) {
            [IO.File]::Delete($cache)
          }
          [IO.File]::Move($temp, $cache)
          $temp = $null
          $state = 'saved'
        } catch {
        } finally {
          if ($temp) {
            Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue
          }
        }
      }
    }
  }
  if ($null -eq $refused) {
    $bin = $assembly.GetType('SigilTrash.Bin', $true)
  }
  if ($null -ne $refused) {
    [Console]::Out.Write('{"cache":"' + $state + '","answer":{"loadRefused":"' + (Escape $refused) + '"}}')
  } else {
    [Console]::Out.Write('{"cache":"' + $state + '","answer":' + $bin::Recycle([string]$env:SIGIL_TRASH_PATH) + '}')
  }
} catch {
  [Console]::Out.Write('{"cache":"' + $state + '","answer":{"error":"' + (Escape ([string]$_.Exception.Message)) + '"}}')
}
`,`utf16le`).toString(`base64`)],{SIGIL_TRASH_CACHE:t??``,SIGIL_TRASH_KEY:n,SIGIL_TRASH_PATH:e,SIGIL_TRASH_SOURCE:K})}catch(e){return le(e.message)?new J(X`PowerShell is in Constrained Language Mode, which cannot run the script that moves an item to the Recycle Bin`,{cause:e}):e}try{let e=JSON.parse(i.trim());if(typeof e==`object`&&e)return e}catch{}return Error(X`PowerShell answered ${JSON.stringify(i.trim())}`)}var J=class extends Error{};function le(e){let t=e.replace(/<[^>]*>/g,``).replace(/_x[0-9A-Fa-f]{4}_/g,``).replace(/\s+/g,``);return/\b(?:MethodInvocationNotSupportedIn|CannotCreateType)ConstrainedLanguage/.test(t)}async function Y(e,t,n,r=`bytes`){let i=await ce(e,t,n,r);if(i instanceof Error){if(i instanceof J)throw i;if(r===`bytes`&&await v(e))return Y(e,t,n,`compile`);throw i}let a=i.answer??{};if(a.loadRefused!==void 0){if(r===`bytes`)return Y(e,t,n,`compile`);throw Error(X`The helper could not be loaded: ${a.loadRefused}`)}if(a.refused!==void 0)throw Error(X`Windows would delete it for good rather than recycle it`);if(a.error!==void 0)throw Error(a.error);return{cache:i.cache??`none`,path:a.path||``}}async function e(e){if(typeof e!=`string`||e===``)throw TypeError(`Expected a path to move to the trash`);let t=g(e);try{return await r(t),process.platform===`darwin`?await z(t):process.platform===`win32`?await se(t):(await re(t,{dataHome:Q()})).path}catch(e){throw $(e,e=>X`Could not move ${t} to the trash: ${e}`)}}async function t(){try{return process.platform===`darwin`?B():process.platform===`win32`?(await U(await W())).sort(A):await O({dataHome:Q()})}catch(e){throw $(e,e=>X`Could not list the trash: ${e}`)}}async function n(e){let{original:t,path:n}=e??{};if(typeof n!=`string`||n===``||typeof t!=`string`||t===``)throw TypeError(`Expected an item with the path it has in the trash and its original path`);let r=g(n),i=g(t);try{return process.platform===`darwin`?await V(r,i):process.platform===`win32`?await G(r,i):await I(r,i),i}catch(e){throw $(e,e=>X`Could not restore ${i} from the trash: ${e}`)}}function Q(){let e=Z(process.env.XDG_DATA_HOME)??Z(`~/.local/share`);if(!e)throw Error(X`there is no home directory to keep a trash in`);return e}function $(e,t){let n=function(e){let t=e instanceof Error?e.message:String(e);if(e?.code&&e.syscall){let n=t.indexOf(`, ${e.syscall} `);return n===-1?t:t.slice(0,n)}return t}(e);return Error(t(n),{cause:n===e?.message?e:Error(n,{cause:e})})}export{t as listTrash,n as restoreFromTrash,e as trash};