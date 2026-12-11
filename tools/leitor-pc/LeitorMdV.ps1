param([int]$Espera = 0)
# Leitor MdV 1.1.0 (leitor-pc-v1, 11/12/2026) — o celular lê o código e este programa DIGITA no PC, como um leitor USB.
# Pedido do dono: "quero que ele se transforme em um leitor como se fosse um acoplado no usb do pc".
# - Ícone perto do relógio: verde = ligado e pareado; amarelo = esperando parear; vermelho = sem conexão; cinza = pausado.
# - Na primeira vez mostra um código de 6 números: no celular, admin → Leitor do PC → Parear PC.
# - Espera os códigos em https://api.xiaomipetrolina.com.br/leitor-pc/esperar e digita onde o cursor estiver, com Enter.
# - 1.1.0 (leitor-pc-qr-v1): a janela de pareamento mostra um QR (o celular abre o admin já com o código) e o programa se atualiza
#   sozinho (confere https://www.mercadodovale.com.br/leitor-pc/versao.json ao abrir e a cada 6 h; só troca se o sha256 bater).
# - Só digita (SendKeys). Não lê arquivos e não executa nada que chega. O token fica em %APPDATA%\LeitorMdV\config.json.
$ErrorActionPreference = 'Stop'
$VERSAO = '1.1.1'
$SITE = 'https://www.mercadodovale.com.br'
$API = 'https://api.xiaomipetrolina.com.br'
$Dir = Join-Path $env:APPDATA 'LeitorMdV'
$CfgPath = Join-Path $Dir 'config.json'
$LogPath = Join-Path $Dir 'leitor.log'
New-Item -ItemType Directory -Force -Path $Dir | Out-Null

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Net.Http
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

if ($Espera -gt 0) { Start-Sleep -Milliseconds $Espera }
$criado = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\LeitorMdV', [ref]$criado)
if (-not $criado) { exit }

function Log($t) { try { Add-Content -Path $LogPath -Value ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $t) -Encoding UTF8; if ((Get-Item $LogPath).Length -gt 512KB) { Move-Item $LogPath "$LogPath.1" -Force } } catch {} }
function Ler-Config { if (Test-Path $CfgPath) { try { return Get-Content $CfgPath -Raw | ConvertFrom-Json } catch {} }; return $null }
function Salvar-Config($o) { $o | ConvertTo-Json | Set-Content -Path $CfgPath -Encoding UTF8 }

$http = New-Object System.Net.Http.HttpClient
$http.Timeout = [TimeSpan]::FromSeconds(45)
$http.DefaultRequestHeaders.Add('User-Agent', "LeitorMdV/$VERSAO")

function Pedido($metodo, $rota, $corpo) {
  $req = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::new($metodo), "$API$rota")
  if ($script:cfg -and $script:cfg.token) { $req.Headers.Add('x-leitor-token', $script:cfg.token) }
  if ($corpo) { $req.Content = New-Object System.Net.Http.StringContent(($corpo | ConvertTo-Json -Compress), [Text.Encoding]::UTF8, 'application/json') }
  return $http.SendAsync($req)
}

# ---- ícone (bolinha colorida) ----
function Icone($cor) {
  $bmp = New-Object System.Drawing.Bitmap 16, 16
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.FillEllipse((New-Object System.Drawing.SolidBrush $cor), 1, 1, 14, 14)
  $g.DrawString('L', (New-Object System.Drawing.Font('Segoe UI', 7, [System.Drawing.FontStyle]::Bold)), [System.Drawing.Brushes]::White, 3, 1)
  $g.Dispose()
  return [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}
$ICONES = @{
  ok = Icone ([System.Drawing.Color]::FromArgb(22, 163, 74)); parear = Icone ([System.Drawing.Color]::FromArgb(234, 179, 8))
  erro = Icone ([System.Drawing.Color]::FromArgb(220, 38, 38)); pausa = Icone ([System.Drawing.Color]::FromArgb(120, 120, 120))
}

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $ICONES.parear
$tray.Text = 'Leitor MdV'
$tray.Visible = $true
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$itemCodigo = $menu.Items.Add('Mostrar código de pareamento')
$itemPausa = $menu.Items.Add('Pausar')
$itemNovo = $menu.Items.Add('Parear de novo (outro celular/conta)')
[void]$menu.Items.Add('-')
$itemSair = $menu.Items.Add('Sair')
$tray.ContextMenuStrip = $menu

# ---- janela do código de pareamento ----
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Leitor MdV — parear com o celular'
$form.Size = New-Object System.Drawing.Size(460, 520)
$form.StartPosition = 'CenterScreen'
$form.TopMost = $true
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$lblInfo = New-Object System.Windows.Forms.Label
$lblInfo.Text = "Aponte a câmera do celular para o QR`n(abre o admin do MdV já com o código):"
$lblInfo.AutoSize = $false; $lblInfo.Size = New-Object System.Drawing.Size(420, 50); $lblInfo.Location = New-Object System.Drawing.Point(16, 14)
$lblInfo.Font = New-Object System.Drawing.Font('Segoe UI', 11)
$lblCodigo = New-Object System.Windows.Forms.Label
$lblCodigo.Text = '------'
$picQr = New-Object System.Windows.Forms.PictureBox
$picQr.Size = New-Object System.Drawing.Size(240, 240); $picQr.Location = New-Object System.Drawing.Point(106, 68); $picQr.SizeMode = 'Zoom'
$lblCodigo.AutoSize = $false; $lblCodigo.Size = New-Object System.Drawing.Size(420, 70); $lblCodigo.Location = New-Object System.Drawing.Point(16, 340)
$lblCodigo.Font = New-Object System.Drawing.Font('Consolas', 32, [System.Drawing.FontStyle]::Bold); $lblCodigo.TextAlign = 'MiddleCenter'
$lblOu = New-Object System.Windows.Forms.Label
$lblOu.Text = 'ou, no celular: admin → Leitor do PC → Parear PC → digite:'
$lblOu.AutoSize = $false; $lblOu.Size = New-Object System.Drawing.Size(420, 24); $lblOu.Location = New-Object System.Drawing.Point(16, 316); $lblOu.TextAlign = 'MiddleCenter'
$lblRodape = New-Object System.Windows.Forms.Label
$lblRodape.Text = 'O código muda a cada 10 minutos. Pode fechar esta janela: o ícone fica perto do relógio.'
$lblRodape.AutoSize = $false; $lblRodape.Size = New-Object System.Drawing.Size(420, 40); $lblRodape.Location = New-Object System.Drawing.Point(16, 420)
$form.Controls.AddRange(@($lblInfo, $picQr, $lblOu, $lblCodigo, $lblRodape))
$form.Add_FormClosing({ param($s, $e) if ($e.CloseReason -eq 'UserClosing') { $e.Cancel = $true; $form.Hide() } })

# ---- QR do pareamento (gerado pela API com o código atual) ----
$script:codigoQr = ''
function Mostrar-Codigo([string]$codigo) {
  if (-not $codigo -or $codigo.Length -ne 6) { return }
  $lblCodigo.Text = ($codigo.Substring(0, 3) + ' ' + $codigo.Substring(3))
  if ($script:codigoQr -eq $codigo) { return }
  try {
    $r = (Pedido 'GET' '/leitor-pc/qr.png' $null).GetAwaiter().GetResult()
    if ($r.IsSuccessStatusCode) {
      $bytes = $r.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
      $ms = New-Object System.IO.MemoryStream(, $bytes)
      $picQr.Image = [System.Drawing.Image]::FromStream($ms)
      $script:codigoQr = $codigo
    }
  } catch { Log ("qr: " + $_.Exception.Message) }
}

# ---- atualização sozinha (versão do site; só troca se o sha256 bater e o script abrir sem erro) ----
$script:proximaVerificacao = [DateTime]::MinValue
function Verificar-Atualizacao {
  $script:proximaVerificacao = (Get-Date).AddHours(6)
  try {
    $v = Invoke-RestMethod -Uri "$SITE/leitor-pc/versao.json?t=$([DateTime]::Now.Ticks)" -TimeoutSec 20
    if (-not $v.versao -or ([version]$v.versao -le [version]$VERSAO)) { return }
    $novo = Join-Path $env:TEMP 'LeitorMdV.novo.ps1'
    Invoke-WebRequest -Uri "$SITE/leitor-pc/LeitorMdV.ps1?v=$($v.versao)" -OutFile $novo -UseBasicParsing -TimeoutSec 60
    if ((Get-FileHash $novo -Algorithm SHA256).Hash.ToLower() -ne ([string]$v.sha256).ToLower()) { Log 'atualização: sha256 não bate, ignorada'; return }
    $erros = $null; [void][System.Management.Automation.Language.Parser]::ParseFile($novo, [ref]$null, [ref]$erros)
    if ($erros.Count) { Log 'atualização: script com erro, ignorada'; return }
    Copy-Item $novo $PSCommandPath -Force
    Log "atualizado para $($v.versao); reiniciando"
    $timer.Stop(); $tray.Visible = $false; $tray.Dispose(); $mutex.ReleaseMutex()
    Start-Process -FilePath "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -ArgumentList "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Espera 2500" -WindowStyle Hidden
    [System.Windows.Forms.Application]::Exit()
  } catch { Log ("atualização: " + $_.Exception.Message) }
}

# ---- digitar como leitor USB ----
function Digitar([string]$valor) {
  if ($valor -notmatch '^[\x20-\x7E]{1,80}$') { Log "recusado (caractere inválido)"; return }
  $esc = [regex]::Replace($valor, '([\+\^%~\(\)\{\}\[\]])', '{$1}')
  [System.Windows.Forms.SendKeys]::SendWait($esc + '{ENTER}')
}

# ---- estado ----
$script:cfg = Ler-Config
$script:estado = 'iniciar'   # iniciar | pareando | esperando
$script:tarefa = $null
$script:tipoTarefa = ''
$script:proximaEm = [DateTime]::MinValue
$script:pausado = $false
$script:falhas = 0
$script:avisouPareado = $false
$script:ocupado = $false
$script:vistos = New-Object 'System.Collections.Generic.HashSet[int64]'

function Mostrar($icone, $texto) { $tray.Icon = $ICONES[$icone]; $t = "Leitor MdV - $texto"; if ($t.Length -gt 63) { $t = $t.Substring(0, 63) }; $tray.Text = $t }
function Esperar-Segundos($s) { $script:proximaEm = (Get-Date).AddSeconds($s) }

function Registrar {
  $r = (Pedido 'POST' '/leitor-pc/registrar' @{ nome = $env:COMPUTERNAME }).GetAwaiter().GetResult()
  $txt = $r.Content.ReadAsStringAsync().GetAwaiter().GetResult()
  if (-not $r.IsSuccessStatusCode) { throw "registrar: $($r.StatusCode) $txt" }
  $j = $txt | ConvertFrom-Json
  $script:cfg = [pscustomobject]@{ token = $j.token; nome = $env:COMPUTERNAME }
  Salvar-Config $script:cfg
  Mostrar-Codigo ([string]$j.codigo)
  $form.Show(); $form.Activate()
  $script:estado = 'pareando'
  Log 'registrado; esperando parear'
}

function Tratar-Resposta($t) {
  $r = $t.Result
  $txt = $r.Content.ReadAsStringAsync().GetAwaiter().GetResult()
  if ([int]$r.StatusCode -eq 401) { Log 'token recusado: registrando de novo'; $script:cfg = $null; Remove-Item $CfgPath -Force -ErrorAction SilentlyContinue; $script:estado = 'iniciar'; return }
  if (-not $r.IsSuccessStatusCode) { throw "HTTP $([int]$r.StatusCode)" }
  $j = $txt | ConvertFrom-Json
  $script:falhas = 0
  if ($script:tipoTarefa -eq 'estado') {
    if ($j.pareado) {
      $script:estado = 'esperando'; $form.Hide(); Mostrar 'ok' 'pareado e ligado'
      $tray.ShowBalloonTip(4000, 'Leitor MdV', 'Pareado! O que o celular ler vai ser digitado aqui.', 'Info')
      Log 'pareado'
    } else {
      Mostrar-Codigo ([string]$j.codigo); Mostrar 'parear' 'esperando parear'; Esperar-Segundos 3
    }
  } else {
    if (-not $j.pareado) { $script:estado = 'pareando'; return }
    Mostrar 'ok' 'pareado e ligado'
    foreach ($c in @($j.codigos)) { if ($c -and $c.id -and -not $script:vistos.Add([int64]$c.id)) { continue }; if ($c -and $c.valor) { Digitar ([string]$c.valor); Log "digitado ($($c.valor.Length) caracteres)"; Start-Sleep -Milliseconds 120 } }
  }
}

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 200
$timer.Add_Tick({
  try {
    if ($script:ocupado) { return }
    if ($script:tarefa) {
      if (-not $script:tarefa.IsCompleted) { return }
      $t = $script:tarefa; $script:tarefa = $null
      if ($t.IsFaulted -or $t.IsCanceled) { throw ($t.Exception.InnerException.Message) }
      # SendKeys processa mensagens da janela: sem esta trava o timer entrava de novo e digitava o mesmo código várias vezes
      $script:ocupado = $true
      try { Tratar-Resposta $t } finally { $script:ocupado = $false }
      return
    }
    if ((Get-Date) -ge $script:proximaVerificacao) { Verificar-Atualizacao }
    if ((Get-Date) -lt $script:proximaEm) { return }
    if ($script:pausado) { return }
    if (-not $script:cfg -or -not $script:cfg.token) { Registrar; return }
    if ($script:estado -eq 'iniciar') { $script:estado = 'pareando' }
    if ($script:estado -eq 'pareando') { $script:tipoTarefa = 'estado'; $script:tarefa = Pedido 'GET' '/leitor-pc/estado' $null }
    else { $script:tipoTarefa = 'esperar'; $script:tarefa = Pedido 'GET' '/leitor-pc/esperar' $null }
  } catch {
    $script:tarefa = $null
    $script:falhas++
    Mostrar 'erro' 'sem conexão, tentando de novo'
    Log ("erro: " + $_.Exception.Message)
    Esperar-Segundos ([Math]::Min(60, 3 * $script:falhas))
  }
})

$itemCodigo.Add_Click({ if ($script:estado -eq 'esperando') { [System.Windows.Forms.MessageBox]::Show('Este PC já está pareado. Para parear com outro celular, use "Parear de novo".', 'Leitor MdV') | Out-Null } else { $form.Show(); $form.Activate() } })
$itemPausa.Add_Click({ $script:pausado = -not $script:pausado; if ($script:pausado) { $itemPausa.Text = 'Continuar'; Mostrar 'pausa' 'pausado' } else { $itemPausa.Text = 'Pausar'; Mostrar 'ok' 'ligado' } })
$itemNovo.Add_Click({ $script:cfg = $null; Remove-Item $CfgPath -Force -ErrorAction SilentlyContinue; $script:estado = 'iniciar'; Esperar-Segundos 0 })
$itemSair.Add_Click({ $timer.Stop(); $tray.Visible = $false; $tray.Dispose(); [System.Windows.Forms.Application]::Exit() })

Log "iniciado $VERSAO"
$timer.Start()
[System.Windows.Forms.Application]::Run()
$mutex.ReleaseMutex()
