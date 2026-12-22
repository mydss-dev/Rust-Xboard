import { writeFile } from 'node:fs/promises'
import { runtimeSettings, settingsEnvironment } from './runtime-settings.mjs'

await writeFile(
  new URL('../public/settings.js', import.meta.url),
  runtimeSettings(settingsEnvironment()),
)
