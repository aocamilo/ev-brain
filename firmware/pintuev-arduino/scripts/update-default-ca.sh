#!/usr/bin/env bash
# Reemplaza la CA embebida (src/master/default_ca.h) por el certificado dado.
#   ./scripts/update-default-ca.sh ~/Documents/pintuev-prod/ca.crt
set -euo pipefail
cd "$(dirname "$0")/.."
CRT="${1:?uso: $0 <ca.crt>}"
openssl x509 -in "$CRT" -noout >/dev/null  # valida que sea un certificado
F=src/master/default_ca.h
python3 - "$F" "$CRT" <<'PY'
import sys,re
f,crt=sys.argv[1],sys.argv[2]
s=open(f).read(); c=open(crt).read().strip()
s=re.sub(r'R"PEM\(\n.*?\)PEM"', 'R"PEM(\n'+c+'\n)PEM"', s, flags=re.S)
open(f,'w').write(s)
PY
echo "✓ CA actualizada en $F"
