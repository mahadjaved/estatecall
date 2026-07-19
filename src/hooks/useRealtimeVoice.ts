'use client'

import { useState, useRef, useCallback, useEffect } from 'react'

interface ChatMessage {
  role: 'user' | 'model'
  parts: string
}

interface VoiceState {
  isListening: boolean
  isSpeaking: boolean
  transcript: string
  response: string
  error: string | null
}

export function useRealtimeVoice() {
  const [state, setState] = useState<VoiceState>({
    isListening: false,
    isSpeaking: false,
    transcript: '',
    response: '',
    error: null,
  })

  const messagesRef = useRef<ChatMessage[]>([])
  const recognitionRef = useRef<any>(null)
  const synthRef = useRef<SpeechSynthesis | null>(null)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      synthRef.current = window.speechSynthesis
    }
    return () => {
      recognitionRef.current?.stop()
      synthRef.current?.cancel()
    }
  }, [])

  const sendToGemini = useCallback(async (text: string) => {
    messagesRef.current.push({ role: 'user', parts: text })

    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: messagesRef.current }),
    })

    if (!res.ok) throw new Error('Failed to get AI response')

    const data = await res.json()

    if (data.functionCalls) {
      for (const fc of data.functionCalls) {
        messagesRef.current.push({
          role: 'model',
          parts: `[Called function: ${fc.name}]`,
        })
      }
    }

    const reply = data.text || 'I could not process that request.'
    messagesRef.current.push({ role: 'model', parts: reply })

    return reply
  }, [])

  const speak = useCallback((text: string) => {
    return new Promise<void>((resolve) => {
      if (!synthRef.current) { resolve(); return }

      const utterance = new SpeechSynthesisUtterance(text)
      utterance.rate = 1
      utterance.pitch = 1
      utterance.onend = () => {
        setState((s) => ({ ...s, isSpeaking: false }))
        resolve()
      }
      utterance.onerror = () => {
        setState((s) => ({ ...s, isSpeaking: false }))
        resolve()
      }

      setState((s) => ({ ...s, isSpeaking: true }))
      synthRef.current.speak(utterance)
    })
  }, [])

  const startListening = useCallback(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SpeechRecognition) {
      setState((s) => ({ ...s, error: 'Speech recognition is not supported in this browser' }))
      return
    }

    const recognition = new SpeechRecognition()
    recognition.continuous = false
    recognition.interimResults = true
    recognition.lang = 'en-US'

    recognition.onresult = async (event: any) => {
      let finalTranscript = ''
      let interimTranscript = ''

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript
        if (event.results[i].isFinal) {
          finalTranscript += transcript
        } else {
          interimTranscript += transcript
        }
      }

      setState((s) => ({ ...s, transcript: interimTranscript || finalTranscript }))

      if (finalTranscript) {
        setState((s) => ({ ...s, isListening: false }))
        try {
          const reply = await sendToGemini(finalTranscript)
          setState((s) => ({ ...s, response: reply }))
          await speak(reply)
        } catch (err) {
          setState((s) => ({
            ...s,
            error: err instanceof Error ? err.message : 'AI response failed',
          }))
        }
      }
    }

    recognition.onerror = (event: any) => {
      if (event.error !== 'aborted') {
        setState((s) => ({ ...s, error: event.error, isListening: false }))
      }
    }

    recognition.onend = () => {
      setState((s) => ({ ...s, isListening: false }))
    }

    recognitionRef.current = recognition
    recognition.start()
    setState((s) => ({ ...s, isListening: true, transcript: '', error: null }))
  }, [sendToGemini, speak])

  const stopListening = useCallback(() => {
    recognitionRef.current?.stop()
    setState((s) => ({ ...s, isListening: false }))
  }, [])

  const sendText = useCallback(async (text: string) => {
    setState((s) => ({ ...s, transcript: text, error: null }))
    try {
      const reply = await sendToGemini(text)
      setState((s) => ({ ...s, response: reply }))
      await speak(reply)
    } catch (err) {
      setState((s) => ({
        ...s,
        error: err instanceof Error ? err.message : 'AI response failed',
      }))
    }
  }, [sendToGemini, speak])

  return {
    ...state,
    startListening,
    stopListening,
    sendText,
  }
}
