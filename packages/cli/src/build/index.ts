/**
 * The build's front half: reading an app off disk.
 *
 * The passes over a tree of source files, and the bundle they feed. Four of them read source and never
 * run it; the fifth hands the app's own compiler its own config and asks.
 *
 * - `discoverApp()` finds the app's root and entry, and `readAppCommands()`
 *   reads where its schema says its commands are -- a directory the filesystem
 *   router walks, or commands the schema wrote out. The schema is in the entry
 *   unless the entry imports it, and `schemaModule()` is what says which.
 * - `resolveCommandTree()` walks `commands/` the way the runtime would, all at
 *   once, and hands back the tree as data.
 * - `extractCommand()` reads one command module for the `desc` and `hidden`
 *   that the runtime cannot know without importing it.
 * - `findTemplates()` finds the `ui` templates in a module, which is the half
 *   `src/template/` has always been handed rather than found.
 * - `scanClassEvidence()` reads an app's own source for the classes it could
 *   name, and `shakeStyles()` rewrites a `utilitySheet()` call to hold only the
 *   rules that evidence allows.
 * - `generateCommands()` prints a resolved tree as the schema literal a built
 *   app carries, with a lazy `import()` per command.
 * - `typeCheck()` runs the app's own `tsc` over the app's own `tsconfig.json`,
 *   because a build that says an app is fine and then fails the app's `tsc` has
 *   been wrong about the one thing it was asked.
 * - `bundleApp()` feeds all of that to rolldown and writes the executable.
 * - `compileWithBun()` and `compileWithNode()` embed a runtime in that
 *   executable, which is the step `sigil package` adds and the only one here
 *   that produces something runnable on a machine with no runtime installed.
 *
 * The split between the read passes and that last one is the useful one, and it
 * is why this doc comment said for a while that the bundler was "deliberately
 * not here yet": everything above `bundleApp()` produces source, data or a
 * verdict, so every one of those passes is testable with a fixture directory and
 * no bundler at all. The bundler arrived and the sentence stayed, which is the
 * same defect `route-info.ts` was deleted for one file along -- a comment naming
 * what is not there, in a repository where nothing in a build reads a comment.
 */

export {
  byLocation,
  DiagnosticError,
  displayPath,
  diagnosticLocation,
  diagnosticMessage,
  escapeMessage,
  formatDiagnostic,
  isFatal,
  type Diagnostic,
  type Severity,
} from './diagnostic.ts';
export {
  addonName,
  addonPlugin,
  addonsBesidePlugin,
  assertAddonsFit,
  binaryKind,
  describeAddon,
  ExternalizeAddons,
  type Addon,
  type AddonExternal,
  type BesideOptions,
  type BinaryKind,
} from './addons.ts';
export {
  bundleApp,
  hash,
  inlinedDirectories,
  WORK_DIR,
  type BuiltChunk,
  type ChunkLoads,
  type BundleOptions,
  type BundleResult,
  type InlinedPackage,
  isAppsOwn,
  type ShakenStyles,
} from './bundle.ts';
export { bindingName, importBindings, reachable, unwrap, type ImportBindings } from './bindings.ts';
export {
  ARCHES,
  assertAot,
  assertAotTargets,
  BUN_BYTECODE_FROM,
  assertCompilable,
  assertToolchain,
  binaryName,
  canBuildSea,
  compileWithBun,
  compileWithNode,
  hostTarget,
  identityOf,
  isHostTarget,
  isIdentity,
  label,
  NODE_BUILD_SEA,
  outputName,
  parseTarget,
  PLATFORMS,
  RUNTIMES,
  targets,
  type CompileOptions,
  type CompileResult,
  type Runtime,
  type Target,
} from './compile.ts';
export {
  appKeys,
  checkCatalogs,
  findKeys,
  keysIn,
  readAppCatalogs,
  type AppCatalogs,
  type CatalogCheck,
  type FoundCatalog,
  type FoundKey,
  type KeysOptions,
} from './i18n.ts';
export {
  discoverApp,
  isFile,
  landsAt,
  readAppCommands,
  settleListed,
  readDeclaredFeatures,
  readManifest,
  resolveSpecifier,
  type AppCommands,
  type AppManifest,
  type DeclaredFeatures,
  type DiscoveredApp,
  type DiscoverOptions,
} from './discover.ts';
export {
  featurePlugins,
  type FeaturePlugins,
  type FeaturePluginsOptions,
} from './feature-plugins.ts';
export {
  foldDeclarations,
  type DeclarationsFold,
  type FoldedDeclarations,
} from './fold-declarations.ts';
export { foldReads, type FoldedReads, type ReadsFold } from './fold-reads.ts';
export {
  checkSettled,
  featuresDefine,
  readSettled,
  settledNote,
  settledOut,
  settleTree,
  type SettledFeatures,
} from './features.ts';
export {
  planExtensions,
  type BundledCommand,
  type BundledExtension,
  type ExtensionPlan,
} from './bundled-extensions.ts';
export { checkRuntime, ownRuntimeRange, type RuntimeRange } from './runtime-range.ts';
export {
  checkExtension,
  EXTENSION_FILE,
  SHARED_EXTENSION_FILE,
  wantsExtension,
  wantsShared,
} from './extension.ts';
export { appFile, compileCacheIgnored, generateLauncher } from './launcher.ts';
export { checkMainSettings, mainSettingsIn, type MainSettingsCall } from './main-settings.ts';
export {
  checkRelativeExtensions,
  commandExtensionsIn,
  extensionsIn,
  isRelativeExtensionPath,
  readCommandExtensions,
  readSchemaExtensions,
  settledKey,
  type SchemaExtension,
  type SchemaExtensions,
} from './schema-extensions.ts';
export { extractCommand, factsOf, type CommandFacts, type Extracted } from './extract.ts';
export {
  generateBin,
  generateCommands,
  generateExtension,
  specifier,
  type GenerateBinOptions,
  type GenerateOptions,
} from './generate.ts';
export {
  forgetParsedModules,
  formatPosition,
  MODULE_RE,
  parseModule,
  position,
  type ParsedModule,
  type Position,
} from './parse-module.ts';
export {
  createShaker,
  scanClassEvidence,
  shakeStyles,
  shakeUtilities,
  SHEET_EXPORT,
  STYLE_MODULE,
  type ClassEvidence,
  type ScanOptions,
  type Shaker,
  type ShakenModule,
  type ShakenSheet,
} from './shake.ts';
export {
  compileTemplates,
  TemplateCompileError,
  templateDiagnostics,
  type TemplateFailure,
} from './compile-templates.ts';
export {
  findTemplates,
  templatesIn,
  type FoundTemplate,
  type TemplatesOptions,
} from './templates.ts';
export {
  resolveCommandTree,
  walkTree,
  type ResolvedCommand,
  type CommandKind,
  type ResolvedTree,
  type ResolveOptions,
} from './tree.ts';
export { exportsNoSchema, findSchema, schemaModule, type FoundSchema } from './schema-module.ts';
export { typeCheck, type TypeCheckOptions, type TypeCheckResult } from './typecheck.ts';
export {
  assertUpdateCheckDeclared,
  bakedUpdateCheck,
  checkSchemaUpdateCheck,
  handCalledCheckWarning,
  importsCheckFunction,
  readSchemaUpdateCheck,
  schemaWantsUpdateCheck,
  updateCheckDefine,
  updateCheckVerdict,
  UPDATE_CHECK_DEFINE,
  UPDATE_CHECK_SPECIFIER,
  wrappedCheckWarning,
  type BakedUpdateCheckOptions,
  type UpdateCheckUse,
  type UpdateCheckVerdict,
} from './update-check.ts';
export {
  assertAotVersion,
  bunTargetRuntime,
  bunTriple,
  bunVersion,
  canBytecode,
  canEmbed,
  choices,
  compare,
  fetchNote,
  holding,
  installed,
  latest,
  local,
  parseSpec,
  resolve,
  type Choice,
  type Found,
  type Lease,
  type Release,
  type Spec,
} from './runtimes.ts';
