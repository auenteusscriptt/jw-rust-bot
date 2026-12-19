import { loadEnvFile } from 'node:process'

// Resolve the environment and database relative to the project even when started by a service.
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
try {
  loadEnvFile(new URL('./.env', import.meta.url))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}

if (process.argv.includes('--migrate')) {
  const { open } = await import('./src/db.js')
  open().sql.close()
  console.log('Veritabanı hazır.')
} else await import('./src/main.js')
