# Windows-Benachrichtigung (Waechter-Alarm). Titel, Text und Link kommen Base64-kodiert von server/pc-funktionen.js.
param([string]$Titel, [string]$Text, [string]$Link)
$ErrorActionPreference = 'Stop'
function Convert-Base64([string]$s) { [Security.SecurityElement]::Escape([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s))) }
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml("<toast scenario='reminder'><visual><binding template='ToastGeneric'><text>$(Convert-Base64 $Titel)</text><text>$(Convert-Base64 $Text)</text></binding></visual><actions><action content='OK' arguments='ok' activationType='system'/><action content='Ansehen' activationType='protocol' arguments='$(Convert-Base64 $Link)'/></actions></toast>")
# Absender ist die PowerShell selbst (hat schon einen Startmenue-Eintrag, sonst zeigt Windows nichts an)
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
