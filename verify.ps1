# Downloads the encryption code from vidlify.to and compares it with CHECKSUMS.txt
$base = "https://vidlify.to/static"
# A new address every time, so a cache cannot answer with an older release
$fresh = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
Get-Content CHECKSUMS.txt | Where-Object { $_ -and -not $_.StartsWith("#") } | ForEach-Object {
  $hash, $path = $_ -split "\s+", 2
  $name = Split-Path $path -Leaf
  $tmp = New-TemporaryFile
  Invoke-WebRequest -Uri "${base}/${name}?check=$fresh" -OutFile $tmp -UseBasicParsing
  $got = (Get-FileHash $tmp -Algorithm SHA256).Hash.ToLower()
  Remove-Item $tmp
  if ($got -eq $hash) { "OK        $name" } else { "DIFFERENT $name" }
}
