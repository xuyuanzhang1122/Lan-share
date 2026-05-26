# LAN Share - Create auto-start scheduled task
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"C:\Users\Administrator\lan-share\start-server.vbs`""
$trigger = New-ScheduledTaskTrigger -AtLogon
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERNAME" -LogonType Interactive -RunLevel Highest
Register-ScheduledTask -TaskName 'LAN Share Server' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force
Write-Host "Scheduled task created successfully."
