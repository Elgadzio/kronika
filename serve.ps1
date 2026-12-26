# Maly serwer do uruchamiania aplikacji lokalnie (tylko localhost, bez instalowania czegokolwiek).
param([int]$Port = 8095)
$root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\') + '\'
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.png'='image/png'; '.webmanifest'='application/manifest+json; charset=utf-8' }
$server = New-Object System.Net.HttpListener
$server.Prefixes.Add("http://localhost:$Port/")
$server.Start()
Write-Host "Kronika: http://localhost:$Port/  (Ctrl+C konczy)"
try {
  while ($server.IsListening) {
    $task = $server.GetContextAsync()
    while (-not $task.Wait(300)) { }
    $ctx = $task.Result
    try {
      $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
      if ($path -eq '') { $path = 'index.html' }
      $file = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $path))
      $type = $types[[IO.Path]::GetExtension($file).ToLower()]
      if ($type -and $file.StartsWith($root, 'OrdinalIgnoreCase') -and [IO.File]::Exists($file)) {
        $bytes = [IO.File]::ReadAllBytes($file)
        $ctx.Response.ContentType = $type
        $ctx.Response.Headers.Add('Cache-Control', 'no-cache')
        $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
      } else { $ctx.Response.StatusCode = 404 }
    } catch { Write-Host $_ } finally { try { $ctx.Response.Close() } catch { } }
  }
} finally { $server.Stop() }
