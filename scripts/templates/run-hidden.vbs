Option Explicit

Dim fso, shell, baseDir, cmdPath, rc
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
cmdPath = fso.BuildPath(baseDir, "run-service.bat")

shell.CurrentDirectory = baseDir
rc = shell.Run("cmd.exe /d /c """"" & cmdPath & """""", 0, True)
WScript.Quit rc
