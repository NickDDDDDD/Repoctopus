if ($args.Count -ne 2 -or $args[0] -notmatch '^[0-9a-f]{64}$') { throw 'Click requires an expected clipboard digest before backup' }
# Keep the original native handles in this short-lived STA process. No clipboard
# contents are logged. Windows owns each successfully restored duplicate.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
public class ClipboardScope {
    [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr owner);
    [DllImport("user32.dll")] static extern bool CloseClipboard();
    [DllImport("user32.dll")] static extern uint EnumClipboardFormats(uint format);
    [DllImport("user32.dll")] static extern IntPtr GetClipboardData(uint format);
    [DllImport("user32.dll")] static extern IntPtr SetClipboardData(uint format, IntPtr data);
    [DllImport("user32.dll")] static extern bool EmptyClipboard();
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern IntPtr GetClipboardOwner();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("ole32.dll")] static extern IntPtr OleDuplicateData(IntPtr data, ushort format, uint flags);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr data);
    [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr data);
    readonly List<KeyValuePair<uint, IntPtr>> saved = new List<KeyValuePair<uint, IntPtr>>();
    readonly IntPtr owner;
    uint ownedSequence;
    readonly uint originalSequence;
    readonly int electronPid;
    readonly string expectedDigest;

    void Open() {
        for(int attempt = 0; attempt < 50; attempt++) {
            if (OpenClipboard(owner)) return;
            Thread.Sleep(20);
        }
        throw new Exception("Native clipboard is unavailable");
    }
    public ClipboardScope(IntPtr window, string expected, int browserPid) {
        expectedDigest = expected;
        electronPid = browserPid;
        owner = window;
        Open();
        try {
            for (uint format = EnumClipboardFormats(0); format != 0; format = EnumClipboardFormats(format)) {

                // Owner-display and private/GDI object ranges have process-specific ownership.
                if (format == 0x80 || (format >= 0x200 && format < 0x400)) throw new Exception("Original clipboard format is owner-specific; stopping before copy");
                IntPtr handle = GetClipboardData(format);
                if (handle == IntPtr.Zero) throw new Exception("Original clipboard format cannot be materialized");
                IntPtr copy = OleDuplicateData(handle, (ushort)format, 0);
                if (copy == IntPtr.Zero) throw new Exception("Original clipboard format cannot be duplicated");
                saved.Add(new KeyValuePair<uint,IntPtr>(format,copy));
            }
            originalSequence = GetClipboardSequenceNumber();
        } finally { CloseClipboard(); }
    }
    string Text() {
        IntPtr data = GetClipboardData(13); // CF_UNICODETEXT
        if (data == IntPtr.Zero) return null;
        IntPtr buffer = GlobalLock(data);
        if (buffer == IntPtr.Zero) return null;
        try { return Marshal.PtrToStringUni(buffer).Replace("\r\n","\n"); }
        finally { GlobalUnlock(data); }
    }
    bool Owned(string text) {
        uint writer;
        GetWindowThreadProcessId(GetClipboardOwner(), out writer);
        if (writer != electronPid || text == null) return false;
        using (SHA256 sha = SHA256.Create()) {
            return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(text))).Replace("-","").ToLowerInvariant() == expectedDigest;
        }
    }
    public bool CanCopy() {
        return GetClipboardSequenceNumber() == originalSequence;
    }
    public string ReadExpected() {
        Open();
        try {
            string current = Text();
            uint sequence = GetClipboardSequenceNumber();
            if (sequence == originalSequence || !Owned(current))
                throw new Exception("Independent Windows clipboard source or report mismatch");
            ownedSequence = sequence;
            return Convert.ToBase64String(Encoding.UTF8.GetBytes(current));
        } finally { CloseClipboard(); }
    }
    public string Restore() {
        Open();
        try {
            uint sequence = GetClipboardSequenceNumber();
            if (sequence == originalSequence) return "unmodified";
            if ((ownedSequence != 0 && sequence != ownedSequence) || !Owned(Text())) return "superseded";
            if (!EmptyClipboard()) throw new Exception("Could not clear test clipboard");
            foreach (var item in saved) {
                if (SetClipboardData(item.Key, item.Value) == IntPtr.Zero) throw new Exception("Could not restore a clipboard format");
            }
            return "restored";
        } finally { CloseClipboard(); }
    }
}
"@
$ownerWindow = New-Object System.Windows.Forms.Control
$scope = [ClipboardScope]::new($ownerWindow.Handle, $args[0], [int]$args[1])
[Console]::WriteLine('ready')
try {
    while ($null -ne ($line = [Console]::ReadLine())) {
        if ($line -eq 'finish') { break }
        if ($line -eq 'check') {
            if (!$scope.CanCopy()) { throw 'Clipboard changed before copy' }
            [Console]::WriteLine('unchanged')
            continue
        }
        if ($line -ne 'read') { throw 'Invalid clipboard request' }
        [Console]::WriteLine('verified ' + $scope.ReadExpected())
    }
} finally {
    [Console]::WriteLine($scope.Restore())
    $ownerWindow.Dispose()
}
