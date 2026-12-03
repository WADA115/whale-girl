$root = Split-Path -Parent $PSScriptRoot
Start-Process -FilePath 'node.exe' -ArgumentList @('src\index.js') -WorkingDirectory $root -WindowStyle Hidden
