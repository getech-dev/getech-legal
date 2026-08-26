import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { database } from '@getech/database'
import { untrustedReferenceBlock } from '@getech/research/untrusted'
import type { PilotSession } from '@/lib/auth/session'
import { AttachmentInputError, validateAttachmentKind, type AttachmentKind } from './attachment-validation'

export { AttachmentInputError } from './attachment-validation'

export const MAX_ATTACHMENTS = 4
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
export const MAX_ATTACHMENT_TEXT = 120_000

export type ResearchAttachment = {
  id: string
  name: string
  mimeType: string
  size: number
  digest: string
  text: string
}

function r2(): { client: S3Client; bucket: string } {
  const accountId = process.env.CLOUDFLARE_R2_ACCOUNT_ID
  const endpoint = process.env.CLOUDFLARE_R2_ENDPOINT || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '')
  const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID
  const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY
  const bucket = process.env.CLOUDFLARE_R2_BUCKET
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error('Private attachment storage is not configured.')
  }
  return {
    bucket,
    client: new S3Client({
      region: 'auto',
      endpoint,
      credentials: { accessKeyId, secretAccessKey },
    }),
  }
}

function storagePrefix(): string {
  const configured = (process.env.CLOUDFLARE_R2_PREFIX || 'getech-legal').replace(/^\/+|\/+$/g, '')
  return configured ? `${configured}/` : ''
}

function attachmentObjectKey(session: PilotSession, attachmentId: string, safeName: string): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(session.storageSlug) || session.storageSlug.length > 80) {
    throw new Error('Client storage is not configured safely.')
  }
  return `${storagePrefix()}clients/${session.storageSlug}/workspaces/${session.workspaceId}/users/${session.userId}/${attachmentId}/${safeName}`
}

async function extractText(kind: AttachmentKind, buffer: Buffer): Promise<string> {
  let text = ''
  if (kind === 'txt') text = buffer.toString('utf8')
  if (kind === 'docx') {
    const mammoth = await import('mammoth')
    text = (await mammoth.extractRawText({ buffer })).value
  }
  if (kind === 'pdf') {
    const { PDFParse } = await import('pdf-parse')
    const parser = new PDFParse({ data: new Uint8Array(buffer) })
    try {
      text = (await parser.getText()).text
    } finally {
      await parser.destroy()
    }
  }
  return text.replace(/\u0000/g, '').replace(/[ \t]+\n/g, '\n').trim().slice(0, MAX_ATTACHMENT_TEXT)
}

export async function saveAttachment(session: PilotSession, file: File): Promise<Omit<ResearchAttachment, 'text' | 'digest'>> {
  if (file.size < 1 || file.size > MAX_ATTACHMENT_BYTES) throw new AttachmentInputError(413, 'Each document must be between 1 byte and 10 MB.')
  const buffer = Buffer.from(await file.arrayBuffer())
  const kind = validateAttachmentKind(file, buffer)
  const text = await extractText(kind, buffer)
  if (!text) throw new AttachmentInputError(422, 'No readable text was found in that document.')

  const digest = createHash('sha256').update(buffer).digest('hex')
  const id = randomUUID()
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-120) || `document.${kind}`
  const objectKey = attachmentObjectKey(session, id, safeName)
  const store = r2()
  // Create the durable cleanup pointer before sending private bytes to R2.
  // The id is not returned to the caller until both writes succeed, so this
  // row is not user-visible during the short upload window. If R2 fails in an
  // uncertain state and cleanup also fails, the row remains discoverable by
  // the expiry worker instead of leaving an untracked private object.
  await database().query(
    `insert into research_attachments
     (id, workspace_id, user_id, object_key, original_name, mime_type, size_bytes, sha256, extracted_text, expires_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9, now() + interval '1 hour')`,
    [id, session.workspaceId, session.userId, objectKey, file.name.slice(0, 255), file.type, file.size, digest, text],
  )
  try {
    await store.client.send(new PutObjectCommand({ Bucket: store.bucket, Key: objectKey, Body: buffer, ContentType: file.type, Metadata: { sha256: digest } }))
    // Promote the provisional cleanup deadline only after the object exists.
    // A failure here enters the same object-first compensation path below and
    // the unreconciled row remains eligible for cleanup within one hour.
    const promoted = await database().query(
      `update research_attachments set expires_at=now() + interval '7 days'
        where id=$1 and workspace_id=$2 and user_id=$3`,
      [id, session.workspaceId, session.userId],
    )
    if (!promoted.rowCount) throw new Error('Attachment upload could not be committed.')
  } catch (error) {
    try {
      await store.client.send(new DeleteObjectCommand({ Bucket: store.bucket, Key: objectKey }))
      await database().query(
        `delete from research_attachments where id=$1 and workspace_id=$2 and user_id=$3`,
        [id, session.workspaceId, session.userId],
      )
    } catch {
      // Keep the row. The hourly expiry worker can retry object-first cleanup;
      // deleting it here would recreate the untracked-object privacy defect.
    }
    throw error
  }
  return { id, name: file.name.slice(0, 255), mimeType: file.type, size: file.size }
}

export async function deleteAttachment(session: PilotSession, id: string): Promise<boolean> {
  const result = await database().query<{ object_key: string }>(
    `select object_key from research_attachments where id=$1 and workspace_id=$2 and user_id=$3`,
    [id, session.workspaceId, session.userId],
  )
  if (!result.rowCount) return false
  const store = r2()
  await store.client.send(new DeleteObjectCommand({ Bucket: store.bucket, Key: result.rows[0].object_key }))
  const deleted = await database().query(
    `delete from research_attachments where id=$1 and workspace_id=$2 and user_id=$3`,
    [id, session.workspaceId, session.userId],
  )
  return Boolean(deleted.rowCount)
}

export async function loadAttachments(session: PilotSession, ids: unknown): Promise<ResearchAttachment[]> {
  if (!Array.isArray(ids)) return []
  const unique = [...new Set(ids.filter((id): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)))].slice(0, MAX_ATTACHMENTS)
  if (!unique.length) return []
  const result = await database().query<{
    id: string; original_name: string; mime_type: string; size_bytes: number; sha256: string; extracted_text: string
  }>(
    `select id, original_name, mime_type, size_bytes, sha256, extracted_text
       from research_attachments
      where id = any($1::uuid[]) and workspace_id=$2 and user_id=$3 and expires_at > now()`,
    [unique, session.workspaceId, session.userId],
  )
  if (result.rows.length !== unique.length) throw new Error('One or more attachments are unavailable.')
  const byId = new Map(result.rows.map((row) => [row.id, row]))
  return unique.map((id) => {
    const row = byId.get(id)!
    return { id, name: row.original_name, mimeType: row.mime_type, size: row.size_bytes, digest: row.sha256, text: row.extracted_text }
  })
}

// The fence itself lives in @getech/research so the readiness harness quotes
// uploads exactly the way the product does, and so its close-always property is
// covered by the deterministic check suite.
export function attachmentContext(attachments: ResearchAttachment[]): string {
  return untrustedReferenceBlock(attachments)
}
