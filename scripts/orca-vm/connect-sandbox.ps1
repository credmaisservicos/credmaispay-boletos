$ErrorActionPreference = 'Stop'
$identity = Join-Path $env:USERPROFILE '.ssh/credmais-sandbox_ed25519'
if (-not (Test-Path -LiteralPath $identity)) { throw "Chave SSH ausente: $identity" }
$check = & ssh -o ConnectTimeout=15 credmais-sandbox-dev 'test -d /opt/credmais-sandbox/app/.git && test -f /opt/credmais-sandbox/SANDBOX && command -v node && command -v pnpm && command -v codex'
if ($LASTEXITCODE -ne 0) { throw 'O sandbox não passou na verificação SSH.' }
$check | ForEach-Object { [Console]::Error.WriteLine($_) }
@{
  schemaVersion = 1
  connection = @{
    type = 'ssh'
    projectRoot = '/opt/credmais-sandbox/app'
    target = @{
      label = 'CredMais Sandbox'
      host = '179.197.233.78'
      port = 22
      username = 'sandbox'
      identityFile = $identity
      identitiesOnly = $true
      portForwards = @(
        @{ localPort = 3100; remoteHost = '127.0.0.1'; remotePort = 3100; label = 'CredMais sandbox' },
        @{ localPort = 54321; remoteHost = '127.0.0.1'; remotePort = 54321; label = 'Supabase sandbox' },
        @{ localPort = 54324; remoteHost = '127.0.0.1'; remotePort = 54324; label = 'E-mails de teste' }
      )
    }
  }
} | ConvertTo-Json -Compress -Depth 8
