'use client'

import { useEffect, useRef, useState } from 'react'

const mime = 'audio/ogg;codecs=opus'
const maxSeconds = 60

export default function VoiceRecorder({ onAttach }: { onAttach: (file: File) => void }) {
  const media = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const alive = useRef(true)
  const [seconds, setSeconds] = useState(0)
  const [recording, setRecording] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)

  function release() {
    if (timer.current) clearInterval(timer.current)
    timer.current = null
    stream.current?.getTracks().forEach((track) => track.stop())
    stream.current = null
  }

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (media.current?.state === 'recording') media.current.stop()
      release()
    }
  }, [])
  useEffect(() => {
    if (!draft) { setPreview(null); return }
    const url = URL.createObjectURL(draft)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [draft])

  const start = async () => {
    setError('')
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported(mime) || !navigator.mediaDevices) {
      setError('This browser does not record WhatsApp-compatible audio. Attach an audio file instead.')
      return
    }
    setWaiting(true)
    setDraft(null)
    setSeconds(0)
    try {
      const input = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!alive.current) { input.getTracks().forEach((track) => track.stop()); return }
      stream.current = input
      const recorder = new MediaRecorder(input, { mimeType: mime })
      const chunks: Blob[] = []
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data) }
      recorder.onstop = () => {
        release()
        if (!alive.current) return
        setRecording(false)
        if (chunks.length) setDraft(new File(chunks, 'voice-note.ogg', { type: 'audio/ogg' }))
      }
      media.current = recorder
      recorder.start()
      setRecording(true)
      const started = Date.now()
      timer.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - started) / 1000)
        setSeconds(Math.min(maxSeconds, elapsed))
        if (elapsed >= maxSeconds && recorder.state === 'recording') recorder.stop()
      }, 250)
    } catch {
      release()
      if (alive.current) setError('Could not record. Check microphone access.')
    } finally {
      if (alive.current) setWaiting(false)
    }
  }

  return (
    <div className="space-y-2 text-sm">
      {recording ? <button type="button" onClick={() => {
        if (media.current?.state === 'recording') media.current.stop()
      }}>Stop recording ({seconds}s)</button> : !draft && (
        <button type="button" disabled={waiting} className="btn-primary" onClick={() => void start()}>
          {waiting ? 'Waiting for microphone' : 'Start recording'}
        </button>
      )}
      {draft && preview && <>
        <audio controls src={preview} className="w-full" />
        <div className="flex gap-3">
          <button type="button" className="btn-primary" onClick={() => onAttach(draft)}>Attach recording</button>
          <button type="button" className="underline" onClick={() => setDraft(null)}>Discard</button>
        </div>
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
