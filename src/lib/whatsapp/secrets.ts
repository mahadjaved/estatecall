import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const prefix = 'wa:v1:'

function encryptionKey() {
  const encoded = process.env.WHATSAPP_CREDENTIAL_KEY
  if (!encoded) return null
  const key = Buffer.from(encoded, 'base64')
  if (key.length !== 32) throw new Error('WhatsApp credential key must encode 32 bytes')
  return key
}

export function encryptWhatsappSecret(value: string | null) {
  if (!value) return null
  const key = encryptionKey()
  if (!key) return value
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return prefix + Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url')
}

export function decryptWhatsappSecret(value: string | null | undefined) {
  if (!value) return null
  if (!value.startsWith(prefix)) return value
  const key = encryptionKey()
  if (!key) throw new Error('WhatsApp credential key is missing')
  const packet = Buffer.from(value.slice(prefix.length), 'base64url')
  const decipher = createDecipheriv('aes-256-gcm', key, packet.subarray(0, 12))
  decipher.setAuthTag(packet.subarray(12, 28))
  return Buffer.concat([decipher.update(packet.subarray(28)), decipher.final()]).toString('utf8')
}
