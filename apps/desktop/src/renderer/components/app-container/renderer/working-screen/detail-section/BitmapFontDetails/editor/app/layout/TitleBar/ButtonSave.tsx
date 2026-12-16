import Button from '@mui/material/Button'
import { SxProps, Theme } from '@mui/material/styles'
import * as Sentry from '@sentry/react'
import { saveAs } from 'file-saver'
import hotkeys from 'hotkeys-js'
import { useSnackbar } from 'notistack'
import { FunctionComponent, useCallback, useEffect } from 'react'
import { encode } from 'src/file/conversion'
import type { Project } from 'src/store'
import { serializeProject, useIsPacking, usePackFailed } from 'src/store/legend'

interface ButtonSaveProps {
  sx?: SxProps<Theme>
  onSave?: () => Promise<void>
}

const ButtonSave: FunctionComponent<ButtonSaveProps> = (
  props: ButtonSaveProps,
) => {
  const { sx, onSave } = props

  const { enqueueSnackbar } = useSnackbar()
  const isPacking = useIsPacking()
  const packFailed = usePackFailed()
  const saveDisabled = isPacking || packFailed

  const handleSaveProject = useCallback(
    async (e: { preventDefault(): void }) => {
      e.preventDefault()
      if (saveDisabled) return
      try {
        if (onSave) {
          await onSave()
          return
        }
        const project = serializeProject()
        // Type assertion needed: serializeProject() returns observable-derived type, encode() expects plain Project interface
        const buffer = encode(project as unknown as Project)
        saveAs(new Blob([buffer as BlobPart]), `${project.name}.sbf`)
      } catch (e) {
        Sentry.captureException(e)
        enqueueSnackbar((e as Error).message)
      }
    },
    [enqueueSnackbar, onSave, saveDisabled],
  )

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      void handleSaveProject(event)
    }
    hotkeys('ctrl+s,command+s', handleShortcut)
    return () => {
      hotkeys.unbind('ctrl+s,command+s', handleShortcut)
    }
  }, [handleSaveProject])

  return (
    <Button disabled={saveDisabled} sx={sx} title='Save Project (⌘ + S)' onClick={(event) => { void handleSaveProject(event) }}>
      Save
    </Button>
  )
}

export default ButtonSave
