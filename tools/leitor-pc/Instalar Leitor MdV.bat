@echo off
rem Leitor MdV: dois cliques aqui para instalar (o celular le o codigo e o PC digita)
set "INST=%~dp0Instalar-LeitorMdV.ps1"
if not exist "%INST%" (
  set "INST=%TEMP%\Instalar-LeitorMdV.ps1"
  powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing -Uri https://www.mercadodovale.com.br/leitor-pc/Instalar-LeitorMdV.ps1 -OutFile $env:TEMP\Instalar-LeitorMdV.ps1"
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%INST%"
pause
