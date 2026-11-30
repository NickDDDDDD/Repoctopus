# Windows packaged Run diagnostics acceptance

The acceptance driver installs a Windows x64 NSIS candidate into a temporary directory. It runs the public CLI from a separate npm installation of the matching tarball and sends the CLI's normal local OTLP stream to the installed Desktop Receiver. It uses the existing five-repository Verify repair operator with local bare Git remotes and the current public Design decision protocol.

Run from the repository root on Windows in a signed-in interactive session with Node.js, npm, Git and PowerShell.

```powershell
$env:REPOCTOPUS_DIAGNOSTICS_E2E_ARCHIVE = (Resolve-Path '.\repoctopus-0.1.6.tgz').Path
$env:REPOCTOPUS_DESKTOP_E2E_INSTALLER = (Resolve-Path '.\dist\desktop-release\Repoctopus-Desktop-0.1.6-x64-Setup.exe').Path
$env:REPOCTOPUS_DESKTOP_E2E_EVIDENCE = Join-Path $env:TEMP 'repoctopus-run-diagnostics-receipt.json'
npm.cmd run test:desktop-package-e2e
```

Two independent workspaces use the same Change name. The first stays at the Open human decision. In the second workspace package A initially passes a presence check and fails the strict Verify content assertion. Its repair fixes the content. A second independent Verify assertion still rejects the package and emits a private command-output canary. The driver inspects both actual CLI Verify receipts and resumes the Run in a new process at both recovery boundaries.

The mouse and Enter each activate the focused Run's copy control. The driver reads native Windows Unicode text, checks it against the preview, and checks the reported phase, state, waiting reason or failed Gates against the CLI. It also checks report-local references, history size, excluded raw identifiers and the absence of renderer HTTP activity. It closes the application, reopens the installed executable with the same data directory, and repeats both clipboard reads without replaying telemetry.

A short-lived STA process duplicates the existing Windows clipboard formats in memory before each activation. If any format cannot be backed up, the driver aborts before it clicks. The scope restores its snapshot only while the installed process still owns the expected text and no subsequent clipboard write has superseded the test. It never writes original clipboard contents to the receipt.

The RED check installed the published 0.1.5 Desktop installer with SHA-256 `dbb3486131d577c1214db3d2978088ac3939ec3ff0be419edd76d1036f41da8f`. The launch and OTLP checks passed. Opening the Run details returned zero copy controls where one was required.
