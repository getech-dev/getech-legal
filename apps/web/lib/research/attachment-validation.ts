const MAX_DOCX_EXPANDED_BYTES = 50 * 1024 * 1024
const MAX_DOCX_ENTRY_BYTES = 20 * 1024 * 1024
const MAX_DOCX_ENTRIES = 2_000

const TYPES = new Map<string, AttachmentKind>([
  ['application/pdf', 'pdf'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
  ['text/plain', 'txt'],
])

export type AttachmentKind = 'pdf' | 'docx' | 'txt'

export class AttachmentInputError extends Error {
  constructor(public readonly status: 413 | 415 | 422, message: string) {
    super(message)
    this.name = 'AttachmentInputError'
  }
}

/** Reject non-DOCX ZIPs and obvious expansion bombs before any decompression. */
export function assertSafeDocxArchive(buffer: Buffer): void {
  const centralSignature = 0x02014b50
  const endSignature = 0x06054b50
  let endOffset = -1
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65_557); i -= 1) {
    if (buffer.readUInt32LE(i) === endSignature) {
      endOffset = i
      break
    }
  }
  if (endOffset < 0) throw new AttachmentInputError(415, 'Upload a genuine PDF, DOCX, or plain-text file.')
  const entries = buffer.readUInt16LE(endOffset + 10)
  const centralSize = buffer.readUInt32LE(endOffset + 12)
  let offset = buffer.readUInt32LE(endOffset + 16)
  if (entries === 0xffff || centralSize === 0xffffffff || offset === 0xffffffff || entries > MAX_DOCX_ENTRIES || offset + centralSize > endOffset) {
    throw new AttachmentInputError(413, 'The DOCX expands beyond the safe processing limit.')
  }
  let readEntries = 0
  let expandedBytes = 0
  let compressedBytes = 0
  let hasContentTypes = false
  let hasDocument = false
  while (readEntries < entries && offset <= endOffset - 46) {
    if (buffer.readUInt32LE(offset) !== centralSignature) {
      throw new AttachmentInputError(415, 'Upload a genuine PDF, DOCX, or plain-text file.')
    }
    const flags = buffer.readUInt16LE(offset + 8)
    const compressed = buffer.readUInt32LE(offset + 20)
    const expanded = buffer.readUInt32LE(offset + 24)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const end = offset + 46 + nameLength + extraLength + commentLength
    if (end > endOffset || (flags & 0x1) !== 0 || compressed === 0xffffffff || expanded === 0xffffffff) {
      throw new AttachmentInputError(415, 'Upload a genuine PDF, DOCX, or plain-text file.')
    }
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8').replace(/\\/g, '/')
    readEntries += 1
    expandedBytes += expanded
    compressedBytes += compressed
    if (expanded > MAX_DOCX_ENTRY_BYTES || expandedBytes > MAX_DOCX_EXPANDED_BYTES) {
      throw new AttachmentInputError(413, 'The DOCX expands beyond the safe processing limit.')
    }
    if (name === '[Content_Types].xml') hasContentTypes = true
    if (name === 'word/document.xml') hasDocument = true
    offset = end
  }
  if (readEntries !== entries || !hasContentTypes || !hasDocument || (compressedBytes > 0 && expandedBytes / compressedBytes > 100)) {
    throw new AttachmentInputError(415, 'Upload a genuine PDF, DOCX, or plain-text file.')
  }
}

export function validateAttachmentKind(file: File, bytes: Uint8Array): AttachmentKind {
  const declared = TYPES.get(file.type)
  const genuine = declared === 'pdf'
    ? bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46
    : declared === 'docx'
      ? bytes[0] === 0x50 && bytes[1] === 0x4b
      : declared === 'txt'
        ? !bytes.includes(0)
        : false
  if (!declared || !genuine) throw new AttachmentInputError(415, 'Upload a genuine PDF, DOCX, or plain-text file.')
  if (declared === 'docx') assertSafeDocxArchive(Buffer.from(bytes))
  return declared
}
