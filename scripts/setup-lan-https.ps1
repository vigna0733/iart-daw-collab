[CmdletBinding()]
param(
  [switch]$Force
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$certDir = Join-Path $root ".cert"
$publicDir = Join-Path $root "client\public"
New-Item -ItemType Directory -Force -Path $certDir, $publicDir | Out-Null

$opensslCandidates = @()
if ($env:IART_OPENSSL) { $opensslCandidates += $env:IART_OPENSSL }
$onPath = Get-Command openssl -ErrorAction SilentlyContinue
if ($onPath) { $opensslCandidates += $onPath.Source }
$opensslCandidates += @(
  "C:\msys64\ucrt64\bin\openssl.exe",
  "C:\Program Files\Git\usr\bin\openssl.exe",
  "C:\Program Files\OpenSSL-Win64\bin\openssl.exe"
)
$openssl = $opensslCandidates | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $openssl) {
  throw "OpenSSL was not found. Install OpenSSL or set IART_OPENSSL to openssl.exe."
}

function Invoke-OpenSSL {
  param([string[]]$Arguments)
  $previousPreference = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    $output = & $openssl @Arguments 2>&1
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previousPreference
  }
  if ($code -ne 0) {
    throw "OpenSSL failed ($LASTEXITCODE): $($Arguments -join ' ')`n$($output -join "`n")"
  }
}

# Every active interface address is added to the leaf certificate. The primary
# route address is the one printed as the phone URL; virtual adapters are kept
# too so alternate adapters (Hyper-V, VMware, USB tethering) also verify.
$addresses = New-Object System.Collections.Generic.List[string]
foreach ($nic in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
  if ($nic.OperationalStatus -ne [System.Net.NetworkInformation.OperationalStatus]::Up) { continue }
  if ($nic.NetworkInterfaceType -eq [System.Net.NetworkInformation.NetworkInterfaceType]::Loopback) { continue }
  foreach ($unicast in $nic.GetIPProperties().UnicastAddresses) {
    if ($unicast.Address.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { continue }
    $ip = $unicast.Address.IPAddressToString
    if ($ip -match "^(127\.|169\.254\.)" -or $addresses.Contains($ip)) { continue }
    $addresses.Add($ip)
  }
}

$primaryIp = $null
try {
  $probe = New-Object System.Net.Sockets.UdpClient
  $probe.Connect("8.8.8.8", 65534)
  $primaryIp = $probe.Client.LocalEndPoint.Address.IPAddressToString
  $probe.Close()
} catch {
  $primaryIp = $null
}
if (-not $primaryIp -or $primaryIp -match "^127\.") {
  $primaryIp = $addresses | Select-Object -First 1
}
if (-not $primaryIp) { throw "No active non-loopback IPv4 address was found. Connect Wi-Fi or Ethernet first." }
if (-not $addresses.Contains($primaryIp)) { $addresses.Insert(0, $primaryIp) }

$hostName = [System.Net.Dns]::GetHostName()
$dnsNames = @("localhost", $hostName, "$hostName.local") | Select-Object -Unique
$sanParts = @()
foreach ($dns in $dnsNames) { $sanParts += "DNS:$dns" }
$sanParts += "IP:127.0.0.1"
foreach ($ip in $addresses) { $sanParts += "IP:$ip" }
$subjectAltName = $sanParts -join ","

$caKey = Join-Path $certDir "iart-local-ca.key"
$caCrt = Join-Path $certDir "iart-local-ca.crt"
$serial = Join-Path $certDir "iart-local-ca.srl"
$lanKey = Join-Path $certDir "iart-lan.key"
$lanCsr = Join-Path $certDir "iart-lan.csr"
$lanCrt = Join-Path $certDir "iart-lan.crt"
$extFile = Join-Path $certDir "iart-lan.ext"
$metaFile = Join-Path $certDir "lan-cert.json"
$publicCa = Join-Path $publicDir "iart-local-ca.crt"

$needCa = $Force -or -not (Test-Path -LiteralPath $caKey) -or -not (Test-Path -LiteralPath $caCrt)
if (-not $needCa) {
  & $openssl x509 -in $caCrt -noout -checkend 2592000 *> $null
  $needCa = $LASTEXITCODE -ne 0
}
if ($needCa) {
  Write-Host "Creating local iart development CA (keep .cert\iart-local-ca.key private)..."
  Invoke-OpenSSL @("genrsa", "-out", $caKey, "3072")
  Invoke-OpenSSL @(
    "req", "-x509", "-new", "-key", $caKey, "-sha256", "-days", "3650",
    "-out", $caCrt, "-subj", "/CN=iart Local Dev CA/O=iart-daw-collab",
    "-addext", "basicConstraints=critical,CA:TRUE,pathlen:0",
    "-addext", "keyUsage=critical,keyCertSign,cRLSign",
    "-addext", "subjectKeyIdentifier=hash"
  )
  if (Test-Path -LiteralPath $serial) { Remove-Item -LiteralPath $serial -Force }
}

Write-Host "Signing LAN server certificate for: $subjectAltName"
Invoke-OpenSSL @("genrsa", "-out", $lanKey, "2048")
Invoke-OpenSSL @(
  "req", "-new", "-key", $lanKey, "-out", $lanCsr,
  "-subj", "/CN=iart-daw-collab LAN/O=iart-daw-collab"
)
$extensions = @(
  "basicConstraints=critical,CA:FALSE",
  "keyUsage=critical,digitalSignature,keyEncipherment",
  "extendedKeyUsage=serverAuth",
  "subjectAltName=$subjectAltName"
) -join "`n"
Set-Content -LiteralPath $extFile -Value $extensions -Encoding Ascii
if (Test-Path -LiteralPath $serial) { Remove-Item -LiteralPath $serial -Force }
Invoke-OpenSSL @(
  "x509", "-req", "-in", $lanCsr, "-CA", $caCrt, "-CAkey", $caKey,
  "-CAcreateserial", "-out", $lanCrt, "-days", "397", "-sha256", "-extfile", $extFile
)

# The public half of the CA is intentionally downloadable from the dev server.
# The private CA key stays in .cert/ and must never be copied into client/public.
Copy-Item -LiteralPath $caCrt -Destination $publicCa -Force
$fingerprint = ((& $openssl x509 -in $caCrt -noout -fingerprint -sha256) -join "").Trim()
$url = "https://${primaryIp}:5173/"
$caUrl = "https://${primaryIp}:5173/iart-local-ca.crt"
$meta = [ordered]@{
  generatedAt = (Get-Date).ToString("o")
  primaryIp = $primaryIp
  addresses = @($addresses)
  dnsNames = @($dnsNames)
  url = $url
  caUrl = $caUrl
  caSha256 = $fingerprint
  openssl = $openssl
}
$meta | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $metaFile -Encoding UTF8

Write-Host ""
Write-Host "HTTPS LAN certificate is ready."
Write-Host "  App URL (same Wi-Fi):  $url"
Write-Host "  CA certificate URL:    $caUrl"
Write-Host "  CA certificate file:   $publicCa"
Write-Host "  CA SHA-256:            $fingerprint"
Write-Host "  SAN:                   $subjectAltName"
Write-Host ""
Write-Host "Next terminals:  pnpm dev:server  &&  pnpm dev:lan:https"
