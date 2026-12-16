Option Explicit
Dim fso, scriptDir, psScript, shell, psExe, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
psScript = scriptDir & "\launch-cuizuo.ps1"
If Not fso.FileExists(psScript) Then
  MsgBox "Launcher script not found: " & psScript, vbCritical, "Cuizuo"
  WScript.Quit 1
End If
Set shell = CreateObject("WScript.Shell")
psExe = shell.ExpandEnvironmentStrings("%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe")
cmd = """" & psExe & """ -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & psScript & """"
shell.Run cmd, 0, False