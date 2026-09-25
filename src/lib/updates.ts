import { isTauri } from '@tauri-apps/api/core'
import type { Update } from '@tauri-apps/plugin-updater'
import { useStore } from '../store/store'
import { flushDisk } from './disk'

/**
 * The Mac app asks the website for updates (see plugins.updater in
 * src-tauri/tauri.conf.json). Each update is signed; the app checks the
 * signature against the public key it was built with before installing.
 */
export async function checkForUpdates({ quiet }: { quiet: boolean }) {
  if (!isTauri()) return
  const st = useStore.getState()
  try {
    const { check } = await import('@tauri-apps/plugin-updater')
    const update = await check()
    st.set({ update })
    if (quiet) return
    if (update) st.toastMsg(`Roomy ${update.version} is ready to install`)
    else {
      const { getVersion } = await import('@tauri-apps/api/app')
      st.toastMsg(`You have the latest Roomy (${await getVersion()})`)
    }
  } catch (e) {
    console.error(e)
    if (!quiet) st.toastMsg("Couldn't check for updates. Try again when you're online.")
  }
}

/** Finishes saving, installs the update, and restarts Roomy on the new version. */
export async function installUpdate(update: Update) {
  await flushDisk()
  await update.downloadAndInstall()
  const { relaunch } = await import('@tauri-apps/plugin-process')
  await relaunch()
}
