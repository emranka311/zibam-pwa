param(
    [int]$Port = 8080
)

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add("http://localhost:$Port/")
$Listener.Start()

$MimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".json" = "application/manifest+json; charset=utf-8"
    ".svg"  = "image/svg+xml"
    ".png"  = "image/png"
    ".jpg"  = "image/jpeg"
    ".jpeg" = "image/jpeg"
    ".ico"  = "image/x-icon"
}

Write-Host "ZIBAM PWA yerel sunucu calisiyor: http://localhost:$Port/" -ForegroundColor Green
Write-Host "Durdurmak icin Ctrl+C tusuna basin." -ForegroundColor Yellow

try {
    while ($Listener.IsListening) {
        $Context = $Listener.GetContext()
        $Req = $Context.Request
        $Res = $Context.Response

        $RelPath = $Req.Url.AbsolutePath.TrimStart("/")
        if ([string]::IsNullOrWhiteSpace($RelPath)) {
            $RelPath = "index.html"
        }

        $SafeRelPath = $RelPath -replace "/", "\"
        $FullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $SafeRelPath))

        if (-not $FullPath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $FullPath -PathType Leaf)) {
            $Res.StatusCode = 404
            $Bytes = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found")
            $Res.OutputStream.Write($Bytes, 0, $Bytes.Length)
            $Res.Close()
            continue
        }

        $Ext = [System.IO.Path]::GetExtension($FullPath).ToLowerInvariant()
        $ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }

        $Res.StatusCode = 200
        $Res.ContentType = $ContentType
        $Res.Headers.Add("Cache-Control", "no-cache")

        $FileBytes = [System.IO.File]::ReadAllBytes($FullPath)
        $Res.ContentLength64 = $FileBytes.Length
        $Res.OutputStream.Write($FileBytes, 0, $FileBytes.Length)
        $Res.Close()
    }
} finally {
    $Listener.Stop()
    $Listener.Close()
}
