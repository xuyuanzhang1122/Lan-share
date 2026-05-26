' LAN Share - Silent Server Startup
' Launches the Flask app without a console window

Dim objShell, appPath, pythonPath, workDir

workDir = "C:\Users\Administrator\lan-share"
pythonPath = "C:\Program Files\Python312\pythonw.exe"
appPath = workDir & "\app.py"

Set objShell = CreateObject("WScript.Shell")
objShell.CurrentDirectory = workDir
objShell.Run """" & pythonPath & """ """ & appPath & """", 0, False
Set objShell = Nothing
