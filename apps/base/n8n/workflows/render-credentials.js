// Renderiza credenciales de n8n (texto plano) a un directorio efimero (emptyDir en memoria)
// desde variables de entorno inyectadas por el ExternalSecret n8n-credentials.
// `n8n import:credentials` las cifra con la clave de cifrado de la instancia al importar.
// Uso: node render-credentials.js <dir>
const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
const need = (k) => {
  if (!process.env[k]) throw new Error(`Falta la variable ${k}`);
  return process.env[k];
};

const creds = [
  { id: 'credFormOcta', name: 'Form Santander octavio', type: 'httpBasicAuth',
    data: { user: need('FORM_OCTAVIO_USER'), password: need('FORM_OCTAVIO_PASSWORD') } },
  { id: 'credFormPareja', name: 'Form Santander pareja', type: 'httpBasicAuth',
    data: { user: need('FORM_PAREJA_USER'), password: need('FORM_PAREJA_PASSWORD') } },
  { id: 'credSureApiKey', name: 'Sure API key', type: 'httpHeaderAuth',
    data: { name: 'X-Api-Key', value: need('SURE_API_KEY') } },
];

fs.mkdirSync(dir, { recursive: true });
for (const c of creds) {
  fs.writeFileSync(path.join(dir, `${c.id}.json`), JSON.stringify(c), { mode: 0o600 });
}
console.log(`Renderizadas ${creds.length} credenciales`);
