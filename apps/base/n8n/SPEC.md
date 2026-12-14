# n8n: workflows y credenciales por GitOps

## Diseño

- Los workflows viven en git (`workflows/*.json`) y se montan en el pod desde un
  ConfigMap (`configMapGenerator`, con hash en el nombre: cambiar el JSON provoca rollout).
- Un `initContainer` (misma imagen que n8n, mismo PVC y misma config de DB) ejecuta la CLI
  antes de que arranque n8n:
  1. `render-credentials.js` genera el JSON de credenciales desde variables de entorno
     (ExternalSecret `n8n-credentials`, `ClusterSecretStore` `infisical`) en un `emptyDir`
     en memoria. Nada de eso va a git ni a disco.
  2. `n8n import:credentials --separate --input=/creds`
  3. `n8n import:workflow --separate --input=/workflows`
  4. `n8n publish:workflow --id=<id>` (activar). En n8n >= 2.0 `import:workflow` deja los
     workflows desactivados y `update:workflow --active` está deprecado. Con n8n parado,
     el cambio se aplica al arrancar (sin reinicio extra).
- IDs fijos: workflow `santanderSure01`; credenciales `credFormOcta`, `credFormPareja`,
  `credSureApiKey`. El JSON del workflow las referencia por ese id.
- Cifrado: `import:credentials` cifra los datos en claro con la clave de instancia. Hoy no hay
  `N8N_ENCRYPTION_KEY` en el entorno, así que n8n usa la autogenerada en
  `/home/node/.n8n/config` (PVC). Por eso el init monta el mismo PVC. Si se fija la clave por
  env, debe añadirse también al init (ya hereda `n8n-container-env`).
- Idempotencia: el import hace upsert por id; reimportar en cada arranque es seguro.
  Trade-off: **cualquier edición hecha en la UI sobre estos workflows/credenciales se
  pierde en el siguiente reinicio**. La fuente de verdad es git.
- Fail-soft: si el import falla, n8n arranca igual y el error queda en los logs de
  `import-workflows` (`kubectl -n n8n logs deploy/n8n -c import-workflows`).
- Rotar un secreto: cambiarlo en Infisical; el ExternalSecret sincroniza (1h) y hay que
  reiniciar el pod (`kubectl -n n8n rollout restart deploy/n8n`) para reimportar.

## Claves de Infisical (`/n8n/`)

`FORM_OCTAVIO_USER`, `FORM_OCTAVIO_PASSWORD`, `FORM_PAREJA_USER`, `FORM_PAREJA_PASSWORD`,
`SURE_API_KEY` (API key de Sure con scope write; se envía como cabecera `X-Api-Key`).

## Workflow `santander-to-sure`

Excel de Santander España -> CSV -> `POST /api/v1/imports` de Sure
(https://sure.dimarco-server.site). Dos Form Trigger con Basic Auth en la misma workflow
(`/form/santander-octavio`, `/form/santander-pareja`); un Set fija la persona y otro mapea
persona -> `account_id` (placeholders `REPLACE_WITH_ACCOUNT_ID_OCTAVIO` / `_PAREJA`, hay que
sustituirlos por los UUID reales de las cuentas de Sure). Flujo: Leer xlsx (sin header row)
-> Transformar (`santander-transform.js`) -> A CSV -> Importar en Sure -> ¿2xx? -> mensaje
final genérico, o error -> ntfy (`http://ntfy-external-svc.ntfy.svc.cluster.local/n8n-santander`,
sin contenido de movimientos) + mensaje de error.

Privacidad: el workflow no guarda ejecuciones (`saveDataSuccessExecution` y
`saveDataErrorExecution` en `none`); el xlsx solo vive en memoria durante la ejecución.
Sin datos reales en git: solo placeholders y fixtures falsos.

## Test

`node apps/base/n8n/workflows/santander-to-sure.test.js` ejecuta el cuerpo del nodo Code con
filas falsas y comprueba que `santander-to-sure.json` lleva exactamente el mismo código que
`santander-transform.js` (editar el .js y copiarlo al campo `jsCode` del JSON).
