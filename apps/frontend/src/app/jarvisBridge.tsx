import type { ArtCharDatabase } from '@genshin-optimizer/gi/db'
import { useDatabase } from '@genshin-optimizer/gi/db-ui'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import SyncIcon from '@mui/icons-material/Sync'
import {
  Alert,
  Button,
  IconButton,
  Menu,
  MenuItem,
  Snackbar,
  Tooltip,
} from '@mui/material'
import { useEffect, useState } from 'react'

export const JARVIS_SYNC_KEY = 'jarvis_good_synced_date'

export const isJarvisHost = () =>
  typeof location !== 'undefined' && location.pathname.startsWith('/stellar/')

type SyncOutcome =
  | { status: 'auth' }
  | { status: 'uptodate' }
  | { status: 'empty' }
  | { status: 'synced'; chars: number; artifacts: number }
  | { status: 'pushed'; chars: number; artifacts: number }
  | { status: 'error'; message: string }

interface JarvisGoodPayload {
  format?: string
  version?: number
  characters?: unknown[]
  weapons?: unknown[]
  artifacts?: unknown[]
  jarvisDate?: string | null
  [key: string]: unknown
}

async function fetchJarvisGood(): Promise<
  | { ok: true; data: JarvisGoodPayload }
  | { ok: false; status: 'auth' | 'error'; message?: string }
> {
  try {
    const res = await fetch('/api/genshin/equipement/good', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    })
    if (res.status === 401) return { ok: false, status: 'auth' }
    if (!res.ok) {
      return {
        ok: false,
        status: 'error',
        message: `Erreur Jarvis Home (${res.status})`,
      }
    }
    return { ok: true, data: (await res.json()) as JarvisGoodPayload }
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      message: err instanceof Error ? err.message : 'Réseau indisponible',
    }
  }
}

export async function importFromJarvis(
  database: ArtCharDatabase,
  force = false
): Promise<SyncOutcome> {
  const fetched = await fetchJarvisGood()
  if (!fetched.ok) {
    return fetched.status === 'auth'
      ? { status: 'auth' }
      : { status: 'error', message: fetched.message ?? 'Erreur inconnue' }
  }
  const { data } = fetched
  const chars = Array.isArray(data.characters) ? data.characters.length : 0
  const artifacts = Array.isArray(data.artifacts) ? data.artifacts.length : 0
  if (!chars && !artifacts) return { status: 'empty' }
  const dbEmpty =
    database.chars.keys.length === 0 && database.arts.keys.length === 0
  const remoteDate = typeof data.jarvisDate === 'string' ? data.jarvisDate : ''
  const syncedDate = localStorage.getItem(JARVIS_SYNC_KEY) ?? ''
  if (!force && !dbEmpty && (!remoteDate || remoteDate === syncedDate)) {
    return { status: 'uptodate' }
  }
  database.importGOOD(
    data as Parameters<ArtCharDatabase['importGOOD']>[0],
    false,
    false,
    false,
    false
  )
  if (remoteDate) localStorage.setItem(JARVIS_SYNC_KEY, remoteDate)
  return { status: 'synced', chars, artifacts }
}

export async function pushToJarvis(
  database: ArtCharDatabase
): Promise<SyncOutcome> {
  try {
    const good = database.exportGOOD()
    const body = JSON.stringify(good)
    const previewRes = await fetch('/api/genshin/equipement', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Jarvis': '1', 'Content-Type': 'application/json' },
      body,
    })
    if (previewRes.status === 401) return { status: 'auth' }
    const preview = (await previewRes.json()) as {
      token?: string
      erreur?: string
    }
    if (!previewRes.ok || !preview.token) {
      return {
        status: 'error',
        message: preview.erreur ?? `Erreur aperçu (${previewRes.status})`,
      }
    }
    const confirmRes = await fetch('/api/genshin/equipement', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'X-Jarvis': '1',
        'X-Confirm': preview.token,
        'Content-Type': 'application/json',
      },
      body,
    })
    if (!confirmRes.ok) {
      const errBody = (await confirmRes.json().catch(() => ({}))) as {
        erreur?: string
      }
      return {
        status: 'error',
        message: errBody.erreur ?? `Erreur envoi (${confirmRes.status})`,
      }
    }
    const updated = await fetchJarvisGood()
    if (updated.ok && typeof updated.data.jarvisDate === 'string') {
      localStorage.setItem(JARVIS_SYNC_KEY, updated.data.jarvisDate)
    }
    return {
      status: 'pushed',
      chars: database.chars.keys.length,
      artifacts: database.arts.keys.length,
    }
  } catch (err) {
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Erreur d’envoi',
    }
  }
}

function noticeFromOutcome(outcome: SyncOutcome): {
  severity: 'success' | 'info' | 'warning' | 'error'
  text: string
  auth?: boolean
} | null {
  switch (outcome.status) {
    case 'synced':
      return {
        severity: 'success',
        text: `Inventaire importé depuis Jarvis Home (${outcome.chars} persos, ${outcome.artifacts} artefacts).`,
      }
    case 'pushed':
      return {
        severity: 'success',
        text: `Inventaire envoyé vers Jarvis Home (${outcome.chars} persos, ${outcome.artifacts} artefacts).`,
      }
    case 'auth':
      return {
        severity: 'warning',
        text: 'Connexion Jarvis Home requise pour synchroniser ton inventaire.',
        auth: true,
      }
    case 'empty':
      return {
        severity: 'info',
        text: 'Aucun inventaire GOOD enregistré dans Jarvis Home.',
      }
    case 'uptodate':
      return {
        severity: 'info',
        text: 'Inventaire déjà synchronisé avec Jarvis Home.',
      }
    case 'error':
      return { severity: 'error', text: outcome.message }
  }
}

export function JarvisSyncHost() {
  const database = useDatabase()
  const [notice, setNotice] = useState<ReturnType<typeof noticeFromOutcome>>(
    null
  )

  useEffect(() => {
    if (!isJarvisHost()) return
    let active = true
    void importFromJarvis(database, false).then((outcome) => {
      if (!active) return
      if (outcome.status === 'synced' || outcome.status === 'auth') {
        setNotice(noticeFromOutcome(outcome))
      }
    })
    return () => {
      active = false
    }
  }, [database])

  if (!isJarvisHost() || !notice) return null
  return (
    <Snackbar
      open
      autoHideDuration={notice.auth ? null : 6000}
      onClose={() => setNotice(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
    >
      <Alert
        severity={notice.severity}
        onClose={() => setNotice(null)}
        action={
          notice.auth ? (
            <Button color="inherit" size="small" component="a" href="/">
              Se connecter
            </Button>
          ) : undefined
        }
      >
        {notice.text}
      </Alert>
    </Snackbar>
  )
}

export function JarvisHeaderButtons({
  compact = false,
  block = false,
  onNavigate,
}: {
  compact?: boolean
  block?: boolean
  onNavigate?: () => void
}) {
  const database = useDatabase()
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<ReturnType<typeof noticeFromOutcome>>(
    null
  )

  if (!isJarvisHost()) return null

  const runSync = async (direction: 'pull' | 'push') => {
    setAnchorEl(null)
    setBusy(true)
    try {
      const outcome =
        direction === 'pull'
          ? await importFromJarvis(database, true)
          : await pushToJarvis(database)
      setNotice(noticeFromOutcome(outcome))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {compact ? (
        <Tooltip title="Retour à Jarvis Home">
          <IconButton
            component="a"
            href="/#games"
            aria-label="Retour à Jarvis Home"
            onClick={onNavigate}
            sx={{ color: 'text.primary', flexShrink: 0 }}
          >
            <ArrowBackIcon />
          </IconButton>
        </Tooltip>
      ) : (
        <Button
          component="a"
          href="/#games"
          variant="text"
          color="inherit"
          startIcon={<ArrowBackIcon />}
          onClick={onNavigate}
          sx={{
            whiteSpace: 'nowrap',
            flexShrink: 0,
            textTransform: 'none',
            fontWeight: 600,
            ...(block && { justifyContent: 'flex-start', width: '100%' }),
          }}
        >
          Jarvis
        </Button>
      )}
      {!compact && (
        <>
          <Button
            variant="text"
            color="inherit"
            startIcon={<SyncIcon />}
            disabled={busy}
            onClick={(e) => setAnchorEl(e.currentTarget)}
            aria-haspopup="menu"
            aria-expanded={anchorEl ? 'true' : undefined}
            sx={{
              whiteSpace: 'nowrap',
              flexShrink: 0,
              textTransform: 'none',
              fontWeight: 600,
              ...(block && { justifyContent: 'flex-start', width: '100%' }),
            }}
          >
            Sync
          </Button>
          <Menu
            anchorEl={anchorEl}
            open={!!anchorEl}
            onClose={() => setAnchorEl(null)}
          >
            <MenuItem onClick={() => void runSync('pull')}>
              Importer depuis Jarvis
            </MenuItem>
            <MenuItem onClick={() => void runSync('push')}>
              Envoyer vers Jarvis
            </MenuItem>
          </Menu>
        </>
      )}
      {notice && (
        <Snackbar
          open
          autoHideDuration={notice.auth ? null : 5000}
          onClose={() => setNotice(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        >
          <Alert
            severity={notice.severity}
            onClose={() => setNotice(null)}
            action={
              notice.auth ? (
                <Button color="inherit" size="small" component="a" href="/">
                  Se connecter
                </Button>
              ) : undefined
            }
          >
            {notice.text}
          </Alert>
        </Snackbar>
      )}
    </>
  )
}
