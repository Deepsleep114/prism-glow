# Wallpaper Codex Engine - GPL-3.0-only - Modified 2026-12-30.
# Codex Prism - GPL-3.0-only. Shared by setup, the dock and the portable repair tool.
param(
  [ValidateSet('Inspect','Install','Repair','Remove')][string]$Mode = 'Repair',
  [string]$DataRoot = (Join-Path $env:USERPROFILE '.codex-prism'),
  [string]$ShortcutPath = (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Codex (Prism).lnk'),
  [string]$PackageRoot
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

function Read-ApplicationIcon {
  param([string]$Root)
  if (!$Root) { return }
  Add-Type -AssemblyName System.Drawing
  foreach ($name in 'app\resources\icon-chatgpt.ico','app\resources\app.ico','app\ChatGPT.exe','app\Codex.exe') {
    $file = Join-Path $Root $name
    if (![IO.File]::Exists($file)) { continue }
    $stream = $null
    $image = $null
    try {
      $stream = [IO.MemoryStream]::new()
      if ($name.EndsWith('.ico')) {
        if ([IO.FileInfo]::new($file).Length -gt 4194304) { continue }
        $bytes = [IO.File]::ReadAllBytes($file)
        $stream.Write($bytes,0,$bytes.Length)
        $stream.Position = 0
        $image = [Drawing.Icon]::new($stream)
      } else {
        $image = [Drawing.Icon]::ExtractAssociatedIcon($file)
        $image.Save($stream)
      }
      if ($image.Width -gt 0) { return ,$stream.ToArray() }
    } catch {
      # A later package layout may still offer the executable's embedded icon.
    } finally {
      if ($image) { $image.Dispose() }
      if ($stream) { $stream.Dispose() }
    }
  }
}

function Save-Icon([string]$Path, [byte[]]$Bytes) {
  $temp = "$Path.$([guid]::NewGuid().ToString('N')).tmp"
  try {
    [IO.File]::WriteAllBytes($temp,$Bytes)
    if ([IO.File]::Exists($Path)) {
      [IO.File]::Replace($temp,$Path,"$temp.bak")
    } else {
      [IO.File]::Move($temp,$Path)
    }
  } finally {
    [IO.File]::Delete($temp)
    [IO.File]::Delete("$temp.bak")
  }
}

# WScript.Shell converts both the file name and its fields through the system
# ANSI code page. Use the wide shell interface for all reads and writes. Keep
# this adapter here so the offline repair CMD can carry the same implementation.
function Open-PrismShortcut([string]$Path, [bool]$Exists) {
  if (!('PrismShellLink' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;

public sealed class PrismShellLink {
    [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
    class ShellLink {}

    // COM method slots must follow IShellLinkW in shobjidl_core.h.
    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellLinkW {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int size, IntPtr data, uint flags);
        void GetIDList(out IntPtr id);
        void SetIDList(IntPtr id);
        void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder text, int size);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string text);
        void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int size);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string path);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder args, int size);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
        void GetHotkey(out ushort key);
        void SetHotkey(ushort key);
        void GetShowCmd(out int cmd);
        void SetShowCmd(int cmd);
        void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int size, out int index);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved);
        void Resolve(IntPtr window, uint flags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
    }

    readonly IShellLinkW link = (IShellLinkW)new ShellLink();
    readonly string file;
    readonly StringBuilder buffer = new StringBuilder(32768);
    public PrismShellLink(string path, bool exists) {
        file = path;
        if (exists) ((IPersistFile)link).Load(file, 0);
    }
    public string TargetPath {
        get { buffer.Clear(); link.GetPath(buffer, buffer.Capacity, IntPtr.Zero, 0); return buffer.ToString(); }
    }
    public string Arguments {
        get { buffer.Clear(); link.GetArguments(buffer, buffer.Capacity); return buffer.ToString(); }
    }
    public string IconLocation {
        get {
            int index;
            buffer.Clear();
            link.GetIconLocation(buffer, buffer.Capacity, out index);
            return buffer.ToString() + "," + index;
        }
    }
    public void Configure(string target, string arguments, string directory, string description) {
        link.SetPath(target);
        link.SetArguments(arguments);
        link.SetWorkingDirectory(directory);
        link.SetDescription(description);
    }
    public void SetIcon(string path) { link.SetIconLocation(path, 0); }
    public void Save() { ((IPersistFile)link).Save(file, true); }
}
'@
  }
  return [PrismShellLink]::new($Path, $Exists)
}

function Set-PrismShortcut {
  $launcher = Join-Path $DataRoot 'LaunchCodexPrism.vbs'
  $icon = Join-Path $DataRoot 'CodexPrism.ico'
  $exe = Join-Path $env:SystemRoot 'System32\wscript.exe'
  $arguments = '//B //NoLogo "' + $launcher + '"'
  # Treat a changed target, arguments or redirected parent as someone else's entry.
  # A missing VBS after a partial uninstall must not prevent checking the shortcut.
  $exists = $false
  foreach ($file in $ShortcutPath,$launcher,$icon) {
    for ($path = $file; $path; $path = [IO.Path]::GetDirectoryName($path)) {
      try { $item = Get-Item -LiteralPath $path -Force -ErrorAction Stop }
      catch [System.Management.Automation.ItemNotFoundException] { continue }
      if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { return 'foreign' }
      if ($path -eq $file -and $item.PSIsContainer) { return 'foreign' }
      if ($path -eq $ShortcutPath) { $exists = $true }
    }
  }
  if (!$exists -and $Mode -ne 'Install') { return 'missing' }
  if ($Mode -in 'Repair','Install' -and ![IO.File]::Exists($launcher)) { return 'missing' }
  try { $link = Open-PrismShortcut $ShortcutPath $exists }
  catch [Runtime.InteropServices.COMException] {
    # Preserve unrecognized or malformed files occupying the shortcut name.
    if ($exists) { return 'foreign' }
    throw
  }
  if ($exists -and ($link.TargetPath -ne $exe -or $link.Arguments -ne $arguments)) { return 'foreign' }
  if ($Mode -eq 'Inspect') { return 'owned' }
  if ($Mode -eq 'Remove') {
    [IO.File]::Delete($ShortcutPath)
    if (Test-Path -LiteralPath $ShortcutPath) { throw 'Shortcut still present' }
    return 'removed'
  }
  $location = $link.IconLocation
  # Prism 0.1-0.3.2 stored the absolute path of the Store package at setup time.
  $legacy = '\\OpenAI\.Codex_[^\\]+\\app\\(ChatGPT\.exe|Codex\.exe|resources\\(app|icon-chatgpt)\.ico),\s*0$'
  if ($exists -and $location -and $location -ne ',0' -and $location -ne "$icon,0" -and $location -notmatch $legacy) {
    return 'custom'
  }
  if (!$PackageRoot) {
    $PackageRoot = (Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation
  }
  $bytes = Read-ApplicationIcon $PackageRoot
  if (!$bytes -and $Mode -eq 'Repair') { return 'unavailable' }
  if ($bytes) {
    $matchesSource = [IO.File]::Exists($icon) -and [IO.FileInfo]::new($icon).Length -eq $bytes.Length -and
      [Linq.Enumerable]::SequenceEqual([IO.File]::ReadAllBytes($icon),[byte[]]$bytes)
    if ($matchesSource -and $location -eq "$icon,0" -and $Mode -eq 'Repair') { return 'current' }
    if (!$matchesSource) { Save-Icon $icon $bytes }
  }
  if ($Mode -eq 'Install') {
    $link.Configure($exe, $arguments, $DataRoot, 'OpenAI Codex with Codex Prism (GPL-3.0)')
  }
  if ($bytes) { $link.SetIcon($icon) }
  $link.Save()
  $saved = Open-PrismShortcut $ShortcutPath $true
  if ($saved.TargetPath -ne $exe -or $saved.Arguments -ne $arguments) { throw 'Shortcut change not saved' }
  if (!$bytes) { return 'unavailable' }
  if ($saved.IconLocation -ne "$icon,0") { throw 'Icon change not saved' }
  return 'repaired'
}

Set-PrismShortcut
