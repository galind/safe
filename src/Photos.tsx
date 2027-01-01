import { useEffect, useRef, useState } from 'react'
import { Camera, Check, ChevronLeft, ChevronRight, Expand, ImageOff, Trash2, X } from 'lucide-react'
import { limits, photoTypes, type Watch } from '../shared/model.ts'
import { api } from './api.ts'
import classic from './art/classic.svg'
import gmt from './art/gmt.svg'
import regulator from './art/regulator.svg'
import sector from './art/sector.svg'

const designs = [classic, gmt, regulator, sector]

export function Portrait({
  watch,
  id = watch.photos[0],
  thumbnail = false,
}: {
  watch: Watch
  id?: string
  thumbnail?: boolean
}) {
  const [failed, setFailed] = useState('')
  if (id && failed !== id)
    return (
      <img
        loading={thumbnail ? 'lazy' : 'eager'}
        alt={thumbnail ? '' : watch.brand + ' ' + watch.model}
        src={'/api/photos/' + id + (thumbnail ? '?size=thumb' : '')}
        onError={() => setFailed(id)}
      />
    )
  if (id)
    return (
      <span className="missing">
        <ImageOff />
        Photo unavailable
      </span>
    )
  // Keep the decorative drawing consistent across the drawer and detail view.
  const hash = Array.from(watch.brand + watch.model).reduce((n, c) => n + c.charCodeAt(0), 0)
  return (
    <span className="placeholder" aria-hidden="true" title="Illustration · No photo">
      <img alt="" src={designs[hash % designs.length]} />
    </span>
  )
}

export function PhotoPicker({
  count,
  choose,
  warn,
  disabled = false,
}: {
  count: number
  choose: (files: File[]) => void
  warn: (reason: string) => void
  disabled?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  if (count >= limits.photos) return null
  return (
    <>
      <button
        type="button"
        className="outline small"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <Camera />
        Add photos
      </button>
      <input
        ref={input}
        hidden
        type="file"
        accept={photoTypes.join(',')}
        multiple
        aria-label="Select photos"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (!files.length) return
          const reason = checkFiles(files, count)
          warn(reason)
          if (!reason) choose(files)
        }}
      />
    </>
  )
}

function checkFiles(files: File[], count: number) {
  if (files.length + count > limits.photos) return `Each watch can have up to ${limits.photos} photos.`
  if (files.some((f) => !photoTypes.includes(f.type))) return 'Choose a JPEG, PNG or WebP photo.'
  if (files.some((f) => f.size > limits.photoBytes))
    return `Each photo must be ${limits.photoSize} or smaller.`
  return ''
}

export function Preview({ file, remove }: { file: File; remove: () => void }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  return (
    <span className="preview">
      {url && <img alt={file.name} src={url} />}
      <button type="button" onClick={remove} aria-label={'Remove ' + file.name}>
        <X />
      </button>
    </span>
  )
}

type GalleryProps = {
  watch: Watch
  busy: boolean
  change: (action: () => Promise<Watch>) => void
  upload: (files: File[]) => void
  warn: (reason: string) => void
}

export function Gallery({ watch, busy, change, upload, warn }: GalleryProps) {
  const { photos } = watch
  const viewer = useRef<HTMLDialogElement>(null)
  const [chosen, setChosen] = useState<string>()
  const id = chosen && photos.includes(chosen) ? chosen : photos[0]
  const index = photos.indexOf(id)
  const move = (n: number) => setChosen(photos[(index + n + photos.length) % photos.length])
  const controls = photos.length > 1 && (
    <>
      <button className="icon prev" aria-label="Previous photo" onClick={() => move(-1)}>
        <ChevronLeft />
      </button>
      <button className="icon next" aria-label="Next photo" onClick={() => move(1)}>
        <ChevronRight />
      </button>
    </>
  )
  return (
    <section className="gallery" aria-label="Photos">
      <div className="stage">
        {id ? (
          <button
            className="enlarge"
            aria-label="View full photo"
            onClick={() => viewer.current?.showModal()}
          >
            <Portrait watch={watch} id={id} />
            <Expand />
          </button>
        ) : (
          <Portrait watch={watch} />
        )}
        {controls}
      </div>
      {photos.length > 1 && (
        <div className="thumbs">
          {photos.map((p, i) => (
            <button
              key={p}
              aria-pressed={p === id}
              aria-label={'Photo ' + (i + 1) + (i ? '' : ' (cover)')}
              onClick={() => setChosen(p)}
            >
              <Portrait watch={watch} id={p} thumbnail />
            </button>
          ))}
        </div>
      )}
      <div className="rail">
        <PhotoPicker
          count={photos.length}
          disabled={busy}
          warn={warn}
          choose={(files) => {
            setChosen(undefined)
            upload(files)
          }}
        />
        {!id && <span className="cover-mark">No photo</span>}
        {id &&
          (index > 0 ? (
            <button className="plain" disabled={busy} onClick={() => change(() => api.cover(watch, id))}>
              Set as cover
            </button>
          ) : (
            <span className="cover-mark">
              <Check />
              Cover
            </span>
          ))}
        {id && (
          <button
            className="icon danger"
            disabled={busy}
            aria-label="Remove photo"
            onClick={() => {
              if (window.confirm('Permanently remove this photo?'))
                change(() => api.removePhoto(watch, id))
            }}
          >
            <Trash2 />
          </button>
        )}
      </div>
      {id && (
        <dialog
          aria-label="Full photo"
          ref={viewer}
          className="viewer"
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') move(1)
            if (e.key === 'ArrowLeft') move(-1)
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) viewer.current?.close()
          }}
        >
          <Portrait watch={watch} id={id} />
          <button
            className="icon close"
            aria-label="Close photo"
            onClick={() => viewer.current?.close()}
          >
            <X />
          </button>
          {controls}
        </dialog>
      )}
    </section>
  )
}
