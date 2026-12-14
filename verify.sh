#!/bin/sh
# Downloads the encryption code from vidlify.to and compares it with CHECKSUMS.txt
set -e
base="https://vidlify.to/static"
fail=0
grep -v '^#' CHECKSUMS.txt | while read -r hash path; do
  name=$(basename "$path")
  got=$(curl -fsS "$base/$name" | sha256sum | cut -d' ' -f1)
  if [ "$got" = "$hash" ]; then echo "OK        $name"; else echo "DIFFERENT $name"; fail=1; fi
done
