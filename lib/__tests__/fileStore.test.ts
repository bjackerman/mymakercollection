import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import {
  storeFile,
  getFilePath,
  removeReference,
  fileExists,
  getFileRef,
  calculateHash,
  getStoragePath,
} from '../fileStore';
import { getDatabase, closeDatabase } from '../db';

/**
 * Unit tests for FileStore edge cases
 * Requirements: 1.4, 5.3
 * 
 * Tests cover:
 * - Empty files
 * - Large files
 * - Concurrent uploads
 * - Cleanup on errors
 */
describe('FileStore - Edge Cases', () => {
  const testDbPath = path.join(__dirname, 'test-filestore-edge.db');
  const testStoragePath = path.join(__dirname, 'test-filestore-edge-storage');

  beforeEach(() => {
    process.env.DATABASE_PATH = testDbPath;
    process.env.STORAGE_PATH = testStoragePath;

    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }

    getDatabase();
  });

  afterEach(() => {
    closeDatabase();

    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
  });

  describe('Empty Files', () => {
    test('should handle empty file (zero bytes)', () => {
      const emptyBuffer = Buffer.alloc(0);
      const result = storeFile(emptyBuffer);

      expect(result.wasNew).toBe(true);
      expect(result.contentHash).toBeDefined();
      expect(result.contentHash).toHaveLength(64); // SHA-256 hex length
      expect(fs.existsSync(result.filePath)).toBe(true);

      // Verify file is actually empty
      const storedContent = fs.readFileSync(result.filePath);
      expect(storedContent.length).toBe(0);
    });

    test('should deduplicate empty files', () => {
      const empty1 = Buffer.alloc(0);
      const empty2 = Buffer.alloc(0);

      const result1 = storeFile(empty1);
      const result2 = storeFile(empty2);

      expect(result1.contentHash).toBe(result2.contentHash);
      expect(result1.filePath).toBe(result2.filePath);
      expect(result1.wasNew).toBe(true);
      expect(result2.wasNew).toBe(false);

      const fileRef = getFileRef(result1.contentHash);
      expect(fileRef?.refCount).toBe(2);
    });

    test('should clean up empty file when references removed', () => {
      const emptyBuffer = Buffer.alloc(0);
      const result = storeFile(emptyBuffer);

      expect(fs.existsSync(result.filePath)).toBe(true);

      removeReference(result.contentHash);

      expect(fs.existsSync(result.filePath)).toBe(false);
      expect(fileExists(result.contentHash)).toBe(false);
    });
  });

  describe('Large Files', () => {
    test('should handle 1MB file', () => {
      // Create 1MB buffer with random data
      const largeBuffer = Buffer.alloc(1024 * 1024);
      for (let i = 0; i < largeBuffer.length; i++) {
        largeBuffer[i] = i % 256;
      }

      const result = storeFile(largeBuffer);

      expect(result.wasNew).toBe(true);
      expect(fs.existsSync(result.filePath)).toBe(true);

      // Verify content integrity
      const storedContent = fs.readFileSync(result.filePath);
      expect(storedContent.length).toBe(1024 * 1024);
      expect(Buffer.compare(storedContent, largeBuffer)).toBe(0);
    });

    test('should handle 10MB file', () => {
      // Create 10MB buffer
      const largeBuffer = Buffer.alloc(10 * 1024 * 1024);
      // Fill with pattern to ensure it's not all zeros
      for (let i = 0; i < largeBuffer.length; i += 1024) {
        largeBuffer[i] = (i / 1024) % 256;
      }

      const result = storeFile(largeBuffer);

      expect(result.wasNew).toBe(true);
      expect(fs.existsSync(result.filePath)).toBe(true);

      // Verify size
      const stats = fs.statSync(result.filePath);
      expect(stats.size).toBe(10 * 1024 * 1024);
    });

    test('should deduplicate large identical files', () => {
      const largeBuffer = Buffer.alloc(5 * 1024 * 1024);
      for (let i = 0; i < largeBuffer.length; i += 1024) {
        largeBuffer[i] = (i / 1024) % 256;
      }

      const result1 = storeFile(largeBuffer);
      const result2 = storeFile(largeBuffer);

      expect(result1.contentHash).toBe(result2.contentHash);
      expect(result1.filePath).toBe(result2.filePath);
      expect(result2.wasNew).toBe(false);

      // Only one file on disk
      const files = getAllFilesInDirectory(testStoragePath);
      expect(files.length).toBe(1);
    });

    test('should handle large file cleanup', () => {
      const largeBuffer = Buffer.alloc(5 * 1024 * 1024);
      const result = storeFile(largeBuffer);

      expect(fs.existsSync(result.filePath)).toBe(true);

      removeReference(result.contentHash);

      expect(fs.existsSync(result.filePath)).toBe(false);
      expect(fileExists(result.contentHash)).toBe(false);
    });
  });

  describe('Concurrent Uploads', () => {
    test('should handle concurrent uploads of same content', async () => {
      const content = Buffer.from('Concurrent test content');

      // Simulate concurrent uploads
      const promises = Array(10)
        .fill(null)
        .map(() => Promise.resolve(storeFile(content)));

      const results = await Promise.all(promises);

      // All should have same hash
      const hashes = results.map((r) => r.contentHash);
      const uniqueHashes = new Set(hashes);
      expect(uniqueHashes.size).toBe(1);

      // Reference count should be 10
      const fileRef = getFileRef(results[0].contentHash);
      expect(fileRef?.refCount).toBe(10);

      // Only one file on disk
      const files = getAllFilesInDirectory(testStoragePath);
      expect(files.length).toBe(1);
    });

    test('should handle concurrent uploads of different content', async () => {
      // Create 5 different contents
      const contents = Array(5)
        .fill(null)
        .map((_, i) => Buffer.from(`Content ${i}`));

      // Upload each content twice concurrently
      const promises = contents.flatMap((content) => [
        Promise.resolve(storeFile(content)),
        Promise.resolve(storeFile(content)),
      ]);

      const results = await Promise.all(promises);

      // Should have 5 unique hashes
      const uniqueHashes = new Set(results.map((r) => r.contentHash));
      expect(uniqueHashes.size).toBe(5);

      // Each should have ref count of 2
      for (const hash of uniqueHashes) {
        const fileRef = getFileRef(hash);
        expect(fileRef?.refCount).toBe(2);
      }

      // Should have 5 files on disk
      const files = getAllFilesInDirectory(testStoragePath);
      expect(files.length).toBe(5);
    });

    test('should handle concurrent add and remove operations', async () => {
      const content = Buffer.from('Concurrent add/remove test');

      // First, create some initial references
      const initial = storeFile(content);
      storeFile(content);
      storeFile(content);

      const contentHash = initial.contentHash;

      // Now do concurrent operations
      const operations = [
        Promise.resolve(storeFile(content)), // add
        Promise.resolve(removeReference(contentHash)), // remove
        Promise.resolve(storeFile(content)), // add
        Promise.resolve(removeReference(contentHash)), // remove
        Promise.resolve(storeFile(content)), // add
      ];

      await Promise.all(operations);

      // File should still exist (started with 3, added 3, removed 2 = 4 refs)
      expect(fileExists(contentHash)).toBe(true);
      const fileRef = getFileRef(contentHash);
      expect(fileRef?.refCount).toBe(4);
    });
  });

  describe('Error Handling and Cleanup', () => {
    test('should handle removeReference on non-existent file gracefully', () => {
      const fakeHash = 'a'.repeat(64);

      // Should not throw
      expect(() => removeReference(fakeHash)).not.toThrow();

      // Should not create any files
      const files = getAllFilesInDirectory(testStoragePath);
      expect(files.length).toBe(0);
    });

    test('should handle getFilePath on non-existent file', () => {
      const fakeHash = 'b'.repeat(64);

      const result = getFilePath(fakeHash);

      expect(result).toBeNull();
    });

    test('should handle fileExists on non-existent file', () => {
      const fakeHash = 'c'.repeat(64);

      const exists = fileExists(fakeHash);

      expect(exists).toBe(false);
    });

    test('should handle getFileRef on non-existent file', () => {
      const fakeHash = 'd'.repeat(64);

      const fileRef = getFileRef(fakeHash);

      expect(fileRef).toBeNull();
    });

    test('should handle multiple removeReference calls on same file', () => {
      const content = Buffer.from('Multiple remove test');
      const result = storeFile(content);

      removeReference(result.contentHash);

      // File should be deleted
      expect(fileExists(result.contentHash)).toBe(false);

      // Additional removes should not throw
      expect(() => removeReference(result.contentHash)).not.toThrow();
      expect(() => removeReference(result.contentHash)).not.toThrow();
    });

    test('should clean up when file is deleted but database record remains', () => {
      const content = Buffer.from('Cleanup test');
      const result = storeFile(content);

      // Manually delete the file (simulating corruption)
      fs.unlinkSync(result.filePath);

      // removeReference should still clean up database record
      removeReference(result.contentHash);

      expect(fileExists(result.contentHash)).toBe(false);
      expect(getFileRef(result.contentHash)).toBeNull();
    });

    test('should handle directory creation when parent directories exist', () => {
      const content = Buffer.from('Directory test');
      const result1 = storeFile(content);

      // Store another file that will share some directory structure
      const content2 = Buffer.from('Another file');
      const result2 = storeFile(content2);

      expect(fs.existsSync(result1.filePath)).toBe(true);
      expect(fs.existsSync(result2.filePath)).toBe(true);
    });
  });

  describe('Hash and Path Functions', () => {
    test('calculateHash should produce consistent results', () => {
      const content = Buffer.from('Hash consistency test');

      const hash1 = calculateHash(content);
      const hash2 = calculateHash(content);

      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64);
      expect(hash1).toMatch(/^[a-f0-9]{64}$/);
    });

    test('calculateHash should produce different hashes for different content', () => {
      const content1 = Buffer.from('Content A');
      const content2 = Buffer.from('Content B');

      const hash1 = calculateHash(content1);
      const hash2 = calculateHash(content2);

      expect(hash1).not.toBe(hash2);
    });

    test('getStoragePath should create correct directory structure', () => {
      const hash = 'abcd1234567890abcdef1234567890abcdef1234567890abcdef1234567890';

      const storagePath = getStoragePath(hash);

      expect(storagePath).toContain(path.join('ab', 'cd', hash));
      expect(storagePath).toContain('storage');
      expect(storagePath).toContain('files');
    });

    test('getStoragePath should handle different hashes correctly', () => {
      const hash1 = 'aa11' + 'x'.repeat(60);
      const hash2 = 'bb22' + 'y'.repeat(60);

      const path1 = getStoragePath(hash1);
      const path2 = getStoragePath(hash2);

      expect(path1).toContain(path.join('aa', '11'));
      expect(path2).toContain(path.join('bb', '22'));
      expect(path1).not.toBe(path2);
    });
  });

  describe('Special Content Cases', () => {
    test('should handle binary content with null bytes', () => {
      const binaryContent = Buffer.from([0x00, 0x01, 0x02, 0x00, 0xff, 0xfe, 0x00]);
      const result = storeFile(binaryContent);

      expect(fs.existsSync(result.filePath)).toBe(true);

      const storedContent = fs.readFileSync(result.filePath);
      expect(Buffer.compare(storedContent, binaryContent)).toBe(0);
    });

    test('should handle content with all same bytes', () => {
      const uniformContent = Buffer.alloc(1000, 0xff);
      const result = storeFile(uniformContent);

      expect(fs.existsSync(result.filePath)).toBe(true);

      const storedContent = fs.readFileSync(result.filePath);
      expect(Buffer.compare(storedContent, uniformContent)).toBe(0);
    });

    test('should handle UTF-8 text content', () => {
      const textContent = Buffer.from('Hello 世界 🌍 Ñoño', 'utf-8');
      const result = storeFile(textContent);

      expect(fs.existsSync(result.filePath)).toBe(true);

      const storedContent = fs.readFileSync(result.filePath);
      expect(storedContent.toString('utf-8')).toBe('Hello 世界 🌍 Ñoño');
    });

    test('should handle single byte file', () => {
      const singleByte = Buffer.from([0x42]);
      const result = storeFile(singleByte);

      expect(fs.existsSync(result.filePath)).toBe(true);

      const storedContent = fs.readFileSync(result.filePath);
      expect(storedContent.length).toBe(1);
      expect(storedContent[0]).toBe(0x42);
    });
  });

  describe('Reference Counting Edge Cases', () => {
    test('should handle reference count of 1 correctly', () => {
      const content = Buffer.from('Single reference');
      const result = storeFile(content);

      const fileRef = getFileRef(result.contentHash);
      expect(fileRef?.refCount).toBe(1);

      removeReference(result.contentHash);

      expect(fileExists(result.contentHash)).toBe(false);
    });

    test('should handle high reference counts', () => {
      const content = Buffer.from('Many references');
      const result = storeFile(content);

      // Add 99 more references (total 100)
      for (let i = 0; i < 99; i++) {
        storeFile(content);
      }

      const fileRef = getFileRef(result.contentHash);
      expect(fileRef?.refCount).toBe(100);

      // Remove 99 references
      for (let i = 0; i < 99; i++) {
        removeReference(result.contentHash);
      }

      // File should still exist
      expect(fileExists(result.contentHash)).toBe(true);
      expect(getFileRef(result.contentHash)?.refCount).toBe(1);

      // Remove last reference
      removeReference(result.contentHash);
      expect(fileExists(result.contentHash)).toBe(false);
    });

    test('should maintain correct ref count after mixed operations', () => {
      const content = Buffer.from('Mixed operations');
      const result = storeFile(content); // ref count: 1

      storeFile(content); // ref count: 2
      storeFile(content); // ref count: 3
      removeReference(result.contentHash); // ref count: 2
      storeFile(content); // ref count: 3
      storeFile(content); // ref count: 4
      removeReference(result.contentHash); // ref count: 3
      removeReference(result.contentHash); // ref count: 2

      const fileRef = getFileRef(result.contentHash);
      expect(fileRef?.refCount).toBe(2);
      expect(fileExists(result.contentHash)).toBe(true);
    });
  });
});

/**
 * Helper function to recursively get all files in a directory
 */
function getAllFilesInDirectory(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }

  const files: string[] = [];
  const items = fs.readdirSync(dir);

  for (const item of items) {
    const fullPath = path.join(dir, item);
    const stat = fs.statSync(fullPath);

    if (stat.isDirectory()) {
      files.push(...getAllFilesInDirectory(fullPath));
    } else {
      files.push(fullPath);
    }
  }

  return files;
}
