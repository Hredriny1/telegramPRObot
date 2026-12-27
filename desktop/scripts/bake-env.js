const fs = require('fs');
const path = require('path');

const keys = [
  'NVIDIA_API_KEY', 'GROQ_API_KEY', 'GROQ_API_KEY2', 'APP_TOKEN', 'BOT_API_URL',
  'SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'SUPABASE_ANON_KEY', 'TLS_KEY',
  'ENCRYPTION_KEY', 'NVIDIA_MODEL', 'GROQ_MODEL'
];

const out = {};
for (const k of keys) {
  if (process.env[k]) out[k] = process.env[k];
}

const target = path.join(__dirname, '..', 'baked-env.js');
fs.writeFileSync(target, 'module.exports=' + JSON.stringify(out) + '\n');
console.log('baked keys:', Object.keys(out).join(',') || '(none)');
console.log('baked-env.js written to', target);
