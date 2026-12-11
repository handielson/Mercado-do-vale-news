# Instala o Leitor MdV (leitor-pc-v1): copia para %APPDATA%\LeitorMdV, cria o atalho que abre junto com o Windows e já abre.
$ErrorActionPreference = 'Stop'
$origem = Split-Path -Parent $MyInvocation.MyCommand.Path
$dir = Join-Path $env:APPDATA 'LeitorMdV'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
Get-Process powershell -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne $PID -and (Get-CimInstance Win32_Process -Filter "ProcessId=$($_.Id)").CommandLine -like '*LeitorMdV.ps1*' } | Stop-Process -Force -ErrorAction SilentlyContinue
Copy-Item (Join-Path $origem 'LeitorMdV.ps1') (Join-Path $dir 'LeitorMdV.ps1') -Force
$alvo = "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"
$argumentos = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$dir\LeitorMdV.ps1`""
$startup = [Environment]::GetFolderPath('Startup')
$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut((Join-Path $startup 'Leitor MdV.lnk'))
$lnk.TargetPath = $alvo; $lnk.Arguments = $argumentos; $lnk.WorkingDirectory = $dir; $lnk.Description = 'Leitor MdV: o celular lê e o PC digita'; $lnk.Save()
Start-Process -FilePath $alvo -ArgumentList $argumentos -WindowStyle Hidden
Write-Host 'Leitor MdV instalado. O ícone aparece perto do relógio e a janela mostra o código para parear.'
