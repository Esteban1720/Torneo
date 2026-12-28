$ErrorActionPreference = "Stop"
$root = [System.IO.Path]::GetFullPath($PSScriptRoot)
$port = 8000
$url = "http://127.0.0.1:$port/"
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($url)

$mimeTypes = @{
    ".css" = "text/css; charset=utf-8"
    ".gif" = "image/gif"
    ".html" = "text/html; charset=utf-8"
    ".ico" = "image/x-icon"
    ".jpeg" = "image/jpeg"
    ".jpg" = "image/jpeg"
    ".js" = "text/javascript; charset=utf-8"
    ".png" = "image/png"
    ".svg" = "image/svg+xml"
    ".webp" = "image/webp"
}

try {
    try {
        $listener.Start()
    }
    catch {
        Write-Host "No se pudo iniciar el servidor en $url"
        Write-Host $_.Exception.Message
        exit 1
    }

    Write-Host "Servidor activo en $url"
    Write-Host "Presiona Ctrl+C para detenerlo."
    try {
        Start-Process $url
    }
    catch {
        Write-Host "No se pudo abrir el navegador automaticamente. Abre $url manualmente."
    }

    while ($listener.IsListening) {
        try {
            $context = $listener.GetContext()
        }
        catch {
            break
        }

        try {
            $request = $context.Request
            $response = $context.Response
            $response.Headers["Cache-Control"] = "no-cache"

            if ($request.HttpMethod -ne "GET" -and $request.HttpMethod -ne "HEAD") {
                $response.StatusCode = 405
                $response.ContentLength64 = 0
                continue
            }

            $relativePath = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath.TrimStart("/"))
            if ([string]::IsNullOrWhiteSpace($relativePath)) {
                $relativePath = "index.html"
            }
            $relativePath = $relativePath.Replace("/", [System.IO.Path]::DirectorySeparatorChar)
            $filePath = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($root, $relativePath))
            $rootPrefix = $root.TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar

            if (-not $filePath.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
                $response.StatusCode = 403
                $response.ContentLength64 = 0
                continue
            }
            if (-not [System.IO.File]::Exists($filePath)) {
                $response.StatusCode = 404
                $response.ContentLength64 = 0
                continue
            }

            $extension = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
            if ($mimeTypes.ContainsKey($extension)) {
                $response.ContentType = $mimeTypes[$extension]
            }
            else {
                $response.ContentType = "application/octet-stream"
            }
            $bytes = [System.IO.File]::ReadAllBytes($filePath)
            $response.ContentLength64 = $bytes.Length
            if ($request.HttpMethod -eq "GET") {
                $response.OutputStream.Write($bytes, 0, $bytes.Length)
            }
        }
        catch {
            Write-Host "Error al atender una solicitud: $($_.Exception.Message)"
            $context.Response.StatusCode = 500
            $context.Response.ContentLength64 = 0
        }
        finally {
            $context.Response.Close()
        }
    }
}
finally {
    if ($listener.IsListening) {
        $listener.Stop()
    }
    $listener.Close()
}
