# n8n: importación declarativa de workflows y credenciales

Este repo solo contiene el **mecanismo**. El contenido (workflows, credenciales y sus
secretos) lo aporta otro repo/Kustomization en el namespace `n8n`.

## Contrato

- ConfigMap `n8n-workflows` (nombre estable, sin hash): cada clave `<cualquiera>.json` es un
  export de workflow de n8n con su propio campo `id`.
- Secret `n8n-import-credentials`: cada clave `<cualquiera>.json` es una credencial completa
  (`id`, `name`, `type`, `data` en claro) para `n8n import:credentials --separate`.
- Ambos se montan con `optional: true`: si no existen, n8n arranca igual.

## Mecanismo

El `initContainer` `import-workflows` (misma imagen, mismo PVC y misma config de DB que n8n;
script en `import/import.sh`) corre antes de n8n:

1. `n8n import:credentials --separate` sobre las credenciales (si hay).
2. `n8n import:workflow --separate` sobre los workflows (si hay).
3. `n8n publish:workflow --id=<id>` por cada workflow, con los ids leídos de los JSON.
   En n8n >= 2.0 `import:workflow` deja los workflows desactivados y `update:workflow --active`
   está deprecado. Con n8n parado el cambio se aplica al arrancar, sin reinicio extra.

Cifrado: `import:credentials` cifra los datos en claro con la clave de instancia. Sin
`N8N_ENCRYPTION_KEY` en el entorno n8n usa la autogenerada en `/home/node/.n8n/config` (PVC),
por eso el init monta el mismo PVC. Si se fija por env, el init ya hereda `n8n-container-env`.
El Secret de credenciales llega por volumen (tmpfs del kubelet); el init no escribe copias.

Idempotencia: el import hace upsert por id y se repite en cada arranque del pod. Trade-off:
**las ediciones hechas en la UI sobre esos workflows/credenciales se pierden al reiniciar**;
la fuente de verdad es git. Es fail-soft: un fallo se registra
(`kubectl -n n8n logs deploy/n8n -c import-workflows`) pero no impide arrancar n8n.

## Aplicar cambios de contenido

El ConfigMap/Secret vive en otra Kustomization, así que cambiarlo no reinicia el pod. Tras un
cambio hay que ejecutar manualmente:

    kubectl -n n8n rollout restart deploy/n8n

(No hay Reloader en este repo; añadirlo sería una mejora opcional.)

## Ejemplo mínimo (falso)

ConfigMap:

    apiVersion: v1
    kind: ConfigMap
    metadata: {name: n8n-workflows, namespace: n8n}
    data:
      hello.json: |
        {"id":"helloWorkflow1","name":"hello","active":false,"nodes":[
          {"id":"n1","name":"Start","type":"n8n-nodes-base.manualTrigger","typeVersion":1,"position":[0,0],"parameters":{}}],
         "connections":{},"settings":{}}

Secret (credencial con id fijo, referenciable desde el workflow):

    {"id":"credExample1","name":"Example","type":"httpHeaderAuth","data":{"name":"X-Api-Key","value":"<valor>"}}
