# Vendored loaders

Verbatim copies of three npm packages, kept so that a test can package an app through the real
`node-gyp-build` and `bindings` without a dependency in any manifest of this repository
(`SIG-1258`). They are not modified; nothing here is ours.

| Package            | Version | License |
| ------------------ | ------- | ------- |
| `node-gyp-build`   | 4.8.4   | MIT     |
| `bindings`         | 1.5.0   | MIT     |
| `file-uri-to-path` | 1.0.0   | MIT     |

`bindings` requires `file-uri-to-path`. Each directory holds the files the package loads and its
license. The formatter and the linter ignore this directory so that the bytes stay the package's own.
