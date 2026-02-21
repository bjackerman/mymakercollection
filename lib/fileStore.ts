import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getDatabase } from './db';
import type { FileRef, FileRefRow } from './types';
import { fileRefRowToFileRef } from './types';

export interface FileStoreResult {
  contentHash: string;
  filePath: string;
  wasNew: boolean;
}

/**
 * Calculate SHA-256 hash of file content
 */
export function calculateHash(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Get storage path for a given content hash
 * Creates directory structure: storage/files/{aa}/{bb}/{hash}
 */
export function getStoragePath(contentHash: string): string {
  const storageRoot = process.env.STORAGE_PATH || path.join(process.cwd(), 'storage', 'files');
  const firstTwo = contentHash.substring(0, 2);
  const nextTwo = contentHash.substring(2, 4);
  return path.join(storageRoot, firstTwo, nextTwo, contentHash);
}

/**
 * Store file with content-based addressing and deduplication
 * Returns the content hash, file path, and whether the file was newly stored
 */
export function storeFile(buffer: Buffer): FileStoreResult {
  const db = getDatabase();
  const contentHash = calculateHash(buffer);
  const filePath = getStoragePath(contentHash);

  // Check if file already exists in database
  const existingRef = db
    .prepare('SELECT * FROM file_refs WHERE content_hash = ?')
    .get(contentHash) as FileRefRow | undefined;

  if (existingRef) {
    // File already exists, increment reference count
    db.prepare('UPDATE file_refs SET ref_count = ref_count + 1 WHERE content_hash = ?')
      .run(contentHash);

    return {
      contentHash,
      filePath: existingRef.file_path,
      wasNew: false,
    };
  }

  // File doesn't exist, create directory structure and write file
  const directory = path.dirname(filePath);
  if (!fs.existsSync(directory)) {
    fs.mkdirSync(directory, { recursive: true });
  }

  // Write file to disk
  fs.writeFileSync(filePath, buffer);

  // Create file reference in database
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO file_refs (content_hash, file_path, ref_count, created_at)
    VALUES (?, ?, 1, ?)
  `).run(contentHash, filePath, now);

  return {
    contentHash,
    filePath,
    wasNew: true,
  };
}

/**
 * Get file path by content hash
 * Returns null if file doesn't exist
 */
export function getFilePath(contentHash: string): string | null {
  const db = getDatabase();
  const ref = db
    .prepare('SELECT file_path FROM file_refs WHERE content_hash = ?')
    .get(contentHash) as { file_path: string } | undefined;

  return ref?.file_path || null;
}

/**
 * Increment reference count for a file
 */
export function addReference(contentHash: string): void {
  const db = getDatabase();
  db.prepare('UPDATE file_refs SET ref_count = ref_count + 1 WHERE content_hash = ?')
    .run(contentHash);
}

/**
 * Decrement reference count and delete file if count reaches zero
 */
export function removeReference(contentHash: string): void {
  const db = getDatabase();
  
  // Get current reference
  const ref = db
    .prepare('SELECT * FROM file_refs WHERE content_hash = ?')
    .get(contentHash) as FileRefRow | undefined;

  if (!ref) {
    return; // File reference doesn't exist
  }

  if (ref.ref_count <= 1) {
    // Last reference, delete file and database record
    try {
      if (fs.existsSync(ref.file_path)) {
        fs.unlinkSync(ref.file_path);
      }
    } catch (error) {
      // Log error but continue with database cleanup
      console.error(`Failed to delete file ${ref.file_path}:`, error);
    }

    db.prepare('DELETE FROM file_refs WHERE content_hash = ?').run(contentHash);
  } else {
    // Decrement reference count
    db.prepare('UPDATE file_refs SET ref_count = ref_count - 1 WHERE content_hash = ?')
      .run(contentHash);
  }
}

/**
 * Check if file exists in storage
 */
export function fileExists(contentHash: string): boolean {
  const db = getDatabase();
  const ref = db
    .prepare('SELECT 1 FROM file_refs WHERE content_hash = ?')
    .get(contentHash);

  return ref !== undefined;
}

/**
 * Get file reference information
 */
export function getFileRef(contentHash: string): FileRef | null {
  const db = getDatabase();
  const row = db
    .prepare('SELECT * FROM file_refs WHERE content_hash = ?')
    .get(contentHash) as FileRefRow | undefined;

  return row ? fileRefRowToFileRef(row) : null;
}
