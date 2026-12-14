#!/bin/sh
# Importa credenciales y workflows aportados por otro repo (ConfigMap/Secret opcionales)
# y publica cada workflow importado. Fail-soft: nunca bloquea el arranque de n8n.
set -u
CRED_DIR=/import/credentials
WF_DIR=/import/workflows

has_json() { ls "$1"/*.json >/dev/null 2>&1; }

if has_json "$CRED_DIR"; then
  n8n import:credentials --separate --input="$CRED_DIR" || echo "WARN: import:credentials failed"
else
  echo "No credentials to import"
fi

if has_json "$WF_DIR"; then
  if n8n import:workflow --separate --input="$WF_DIR"; then
    # Ids leidos de los propios JSON (nada hardcodeado)
    ids=$(node -e '
      const fs=require("fs"),p=require("path"),d=process.argv[1];
      for (const f of fs.readdirSync(d).filter(f=>f.endsWith(".json")))
        console.log(JSON.parse(fs.readFileSync(p.join(d,f),"utf8")).id);
    ' "$WF_DIR") || ids=""
    for id in $ids; do
      n8n publish:workflow --id="$id" || echo "WARN: publish:workflow failed for $id"
    done
  else
    echo "WARN: import:workflow failed"
  fi
else
  echo "No workflows to import"
fi
exit 0
