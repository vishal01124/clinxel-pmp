import fs from 'node:fs';
// Node 22+ loads local secrets without exposing them to Vite or the repository.
if (fs.existsSync('.env')) process.loadEnvFile('.env');
