import { useEffect, useRef, useState } from 'react'
import { Camera, Check, ChevronLeft, ChevronRight, Expand, ImageOff, Trash2, X } from 'lucide-react'
import type { Watch } from '../shared/model.ts'
import { api } from './api.ts'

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
        alt={watch.brand + ' ' + watch.model}
        src={'/api/photos/' + id + (thumbnail ? '?size=thumb' : '')}
        onError={() => setFailed(id)}
      />
    )
  if (id)
    return (
      <div className="missing">
        <ImageOff />
        Photo unavailable
      </div>
    )
  const tone = Array.from(watch.brand + watch.model).reduce((s, c) => s + c.charCodeAt(0), 0) % 4
  return (
    <div className={'placeholder tone-' + tone} aria-hidden="true">
      <svg viewBox="0 0 160 160" fill="none" stroke="currentColor">
        <g strokeWidth=".8">
          <circle cx="80" cy="80" r="72" />
          <circle cx="80" cy="80" r="68" />
          <circle cx="80" cy="80" r="55" opacity=".45" />
        </g>
        {Array.from({ length: 60 }, (_, i) => (
          <path
            key={i}
            d={i % 5 ? 'M80 15v3' : 'M80 15v10'}
            strokeWidth={i % 5 ? 0.7 : 2}
            transform={'rotate(' + i * 6 + ' 80 80)'}
          />
        ))}
        <path d="M80 81 48 59 81 79 120 51 81 81Z" strokeWidth="1.5" fill="currentColor" />
        <path d="M76 67l20 66" strokeWidth=".7" />
        <circle cx="80" cy="80" r="3" fill="currentColor" />
      </svg>
    </div>
  )
}

export function PhotoPicker({
  count,
  choose,
  disabled = false,
}: {
  count: number
  choose: (files: File[]) => void
  disabled?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  if (count >= 12) return null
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
        accept="image/jpeg,image/png,image/webp"
        multiple
        aria-label="Select photos"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length) choose(files)
        }}
      />
    </>
  )
}

export function checkFiles(files: File[], count: number) {
  if (files.length + count > 12) return 'Each watch can have up to 12 photos.'
  if (files.some((f) => !['image/jpeg', 'image/webp', 'image/png'].includes(f.type)))
    return 'Choose a JPEG, PNG or WebP photo.'
  if (files.some((f) => f.size > 20 * 1024 * 1024)) return 'Each photo must be 20 MB or smaller.'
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
  confirmRemove: (id: string) => void
}

export function Gallery({ watch, busy, change, upload, confirmRemove }: GalleryProps) {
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
          choose={(files) => {
            setChosen(undefined)
            upload(files)
          }}
        />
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
            onClick={() => confirmRemove(id)}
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
