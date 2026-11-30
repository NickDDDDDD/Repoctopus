# Windows packaged Run diagnostics acceptance

Tested implementation commit: `a2b67386fe3d2b36cc0255533781bde9747d002c`

Package content SHA-256: `9a1f7f9a4077b059f38fb583778d8fdbdf480e4e131643c780e7b5ea78d74541`

Package files: `496`

Package content bytes: `6988456`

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

## Final Windows result

All ten installed-package checks passed. Each of the two workspaces had five repositories. The failed Gates were observed at source epochs 14 and 20. Fresh CLI processes continued at epochs 15 and 21. The earliest and latest failures used different report-local Attempt and Gate references. The other workspace remained at the Open human decision. All four mouse and keyboard system clipboard reads matched their previews across a Desktop restart. The renderer made zero HTTP requests during copying. The private stderr canary was emitted by the failed command and was absent from the report. The acceptance installer was uninstalled and its temporary registry entries were cleaned up.

The exact local CLI tarball SHA-256 was `b7caf8b5cc32a6f063883415991415d4db42cf696239d075146f79d67832bdab`. The local x64 installer SHA-256 was `09c8678eb3c8a3a83406a528e076a850448de49f6576324ef5721086c5f8ba32`. The generated Windows acceptance receipt SHA-256 was `4e8e0a570c2ee104294cc82b0b9b384a3105fbe5ae2622862c6e87e50ca59d46`. The package integrity check and isolated npx version, help and project-detection checks passed.
