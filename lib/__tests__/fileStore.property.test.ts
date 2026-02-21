import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import fc from 'fast-check';
import { storeFile, getFileRef, removeReference, fileExists } from '../fileStore';
import { getDatabase, closeDatabase } from '../db';
import fs from 'fs';
import path from 'path';

/**
 * Property-Based Tests for FileStore
 * Feature: maker-asset-manager
 */
describe('FileStore - Property-Based Tests', () => {
  const testDbPath = path.join(__dirname, 'test-filestore-pbt.db');
  const testStoragePath = path.join(__dirname, 'test-filestore-pbt-storage');

  beforeEach(() => {
    // Set test paths
    process.env.DATABASE_PATH = testDbPath;
    process.env.STORAGE_PATH = testStoragePath;
    
    // Clean up any existing test data
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
    
    // Initialize database
    getDatabase();
  });

  afterEach(() => {
    closeDatabase();
    
    // Clean up test files
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
  });

  /**
   * **Validates: Requirements 1.4, 5.1, 5.2, 5.4**
   * Property 2: Content-Based File Deduplication
   * 
   * For any file content uploaded multiple times (regardless of filename or project associations),
   * the file store should maintain exactly one copy on disk with the same content hash.
   */
  test('Property 2: Content-Based File Deduplication', () => {
    fc.assert(
      fc.property(
        // Generate random file content
        fc.uint8Array({ minLength: 1, maxLength: 10000 }),
        // Generate number of times to store the same content (2-10 times)
        fc.integer({ min: 2, max: 10 }),
        (content, uploadCount) => {
          // Clean state for this iteration
          cleanupTestEnvironment(testDbPath, testStoragePath);
          getDatabase();
          
          const buffer = Buffer.from(content);
          const results = [];
          
          // Store the same content multiple times
          for (let i = 0; i < uploadCount; i++) {
            results.push(storeFile(buffer));
          }
          
          // Property 1: All uploads should produce the same content hash
          const uniqueHashes = new Set(results.map(r => r.contentHash));
          expect(uniqueHashes.size).toBe(1);
          
          const contentHash = results[0].contentHash;
          
          // Property 2: All uploads should point to the same file path
          const uniquePaths = new Set(results.map(r => r.filePath));
          expect(uniquePaths.size).toBe(1);
          
          // Property 3: Only the first upload should be marked as new
          expect(results[0].wasNew).toBe(true);
          for (let i = 1; i < results.length; i++) {
            expect(results[i].wasNew).toBe(false);
          }
          
          // Property 4: Reference count should match the number of uploads
          const fileRef = getFileRef(contentHash);
          expect(fileRef).not.toBeNull();
          expect(fileRef!.refCount).toBe(uploadCount);
          
          // Property 5: Only one physical file should exist on disk
          const filePath = results[0].filePath;
          expect(fs.existsSync(filePath)).toBe(true);
          
          // Verify the stored content matches the original
          const storedContent = fs.readFileSync(filePath);
          expect(Buffer.compare(storedContent, buffer)).toBe(0);
          
          // Property 6: Count actual files in storage directory
          const filesOnDisk = countFilesInDirectory(testStoragePath);
          expect(filesOnDisk).toBe(1);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property: Different content should produce different hashes and separate files
   * 
   * This complements Property 2 by ensuring that different content is NOT deduplicated
   */
  test('Property: Different content produces different files', () => {
    fc.assert(
      fc.property(
        // Generate array of different file contents
        fc.array(
          fc.uint8Array({ minLength: 1, maxLength: 1000 }),
          { minLength: 2, maxLength: 10 }
        ).filter(arr => {
          // Ensure all contents are unique
          const hashes = new Set(arr.map(buf => Buffer.from(buf).toString('hex')));
          return hashes.size === arr.length;
        }),
        (contents) => {
          // Clean state for this iteration
          cleanupTestEnvironment(testDbPath, testStoragePath);
          getDatabase();
          
          const results = contents.map(content => storeFile(Buffer.from(content)));
          
          // All should have different content hashes
          const hashes = results.map(r => r.contentHash);
          const uniqueHashes = new Set(hashes);
          expect(uniqueHashes.size).toBe(contents.length);
          
          // All should have different file paths
          const paths = results.map(r => r.filePath);
          const uniquePaths = new Set(paths);
          expect(uniquePaths.size).toBe(contents.length);
          
          // All should be marked as new
          results.forEach(result => {
            expect(result.wasNew).toBe(true);
          });
          
          // Each should have reference count of 1
          results.forEach(result => {
            const fileRef = getFileRef(result.contentHash);
            expect(fileRef?.refCount).toBe(1);
          });
          
          // Number of files on disk should match number of unique contents
          const filesOnDisk = countFilesInDirectory(testStoragePath);
          expect(filesOnDisk).toBe(contents.length);
        }
      ),
      { numRuns: 50 }
    );
  });

  /**
   * Property: Mixed scenario with some duplicate and some unique content
   * 
   * Tests deduplication in a more realistic scenario
   */
  test('Property: Mixed duplicate and unique content', () => {
    fc.assert(
      fc.property(
        // Generate a few unique contents
        fc.array(
          fc.uint8Array({ minLength: 1, maxLength: 1000 }),
          { minLength: 2, maxLength: 5 }
        ).filter(arr => {
          // Ensure all contents are unique
          const hashes = new Set(arr.map(buf => Buffer.from(buf).toString('hex')));
          return hashes.size === arr.length;
        }),
        // For each content, decide how many times to upload it
        fc.array(
          fc.integer({ min: 1, max: 5 }),
          { minLength: 2, maxLength: 5 }
        ),
        (uniqueContents, uploadCounts) => {
          // Clean state for this iteration
          cleanupTestEnvironment(testDbPath, testStoragePath);
          getDatabase();
          
          // Ensure arrays have same length
          const minLength = Math.min(uniqueContents.length, uploadCounts.length);
          const contents = uniqueContents.slice(0, minLength);
          const counts = uploadCounts.slice(0, minLength);
          
          // Store each content the specified number of times
          const allResults = [];
          for (let i = 0; i < contents.length; i++) {
            const buffer = Buffer.from(contents[i]);
            for (let j = 0; j < counts[i]; j++) {
              allResults.push({
                result: storeFile(buffer),
                contentIndex: i,
                uploadIndex: j
              });
            }
          }
          
          // Group results by content
          const resultsByContent = new Map<number, typeof allResults>();
          for (const item of allResults) {
            if (!resultsByContent.has(item.contentIndex)) {
              resultsByContent.set(item.contentIndex, []);
            }
            resultsByContent.get(item.contentIndex)!.push(item);
          }
          
          // For each unique content
          resultsByContent.forEach((items, contentIndex) => {
            const expectedCount = counts[contentIndex];
            
            // All uploads of same content should have same hash
            const hashes = items.map(item => item.result.contentHash);
            const uniqueHashes = new Set(hashes);
            expect(uniqueHashes.size).toBe(1);
            
            // Reference count should match upload count
            const fileRef = getFileRef(items[0].result.contentHash);
            expect(fileRef?.refCount).toBe(expectedCount);
            
            // Only first upload should be new
            expect(items[0].result.wasNew).toBe(true);
            for (let i = 1; i < items.length; i++) {
              expect(items[i].result.wasNew).toBe(false);
            }
          });
          
          // Total files on disk should equal number of unique contents
          const filesOnDisk = countFilesInDirectory(testStoragePath);
          expect(filesOnDisk).toBe(contents.length);
        }
      ),
      { numRuns: 50 }
    );
  });

  /**
   * Property: Reference counting and cleanup work correctly
   * 
   * Related to Property 18 but focused on the deduplication aspect
   */
  test('Property: Deduplication with reference cleanup', () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 1, maxLength: 1000 }),
        fc.integer({ min: 2, max: 10 }),
        (content, uploadCount) => {
          // Clean state for this iteration
          cleanupTestEnvironment(testDbPath, testStoragePath);
          getDatabase();
          
          const buffer = Buffer.from(content);
          
          // Store content multiple times
          const results = [];
          for (let i = 0; i < uploadCount; i++) {
            results.push(storeFile(buffer));
          }
          
          const contentHash = results[0].contentHash;
          const filePath = results[0].filePath;
          
          // Initial state: file exists with correct ref count
          expect(fs.existsSync(filePath)).toBe(true);
          expect(getFileRef(contentHash)?.refCount).toBe(uploadCount);
          
          // Remove references one by one
          for (let i = 0; i < uploadCount - 1; i++) {
            removeReference(contentHash);
            
            // File should still exist
            expect(fs.existsSync(filePath)).toBe(true);
            expect(fileExists(contentHash)).toBe(true);
            
            // Reference count should decrease
            const remaining = uploadCount - i - 1;
            expect(getFileRef(contentHash)?.refCount).toBe(remaining);
          }
          
          // Remove last reference
          removeReference(contentHash);
          
          // File should be deleted
          expect(fs.existsSync(filePath)).toBe(false);
          expect(fileExists(contentHash)).toBe(false);
          expect(getFileRef(contentHash)).toBeNull();
          
          // No files should remain in storage
          const filesOnDisk = countFilesInDirectory(testStoragePath);
          expect(filesOnDisk).toBe(0);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * **Validates: Requirements 5.3**
   * Property 18: Reference Counting and Cleanup
   * 
   * For any file in storage, when the last asset referencing that file is deleted,
   * the file should be removed from disk.
   */
  test('Property 18: Reference Counting and Cleanup', () => {
    fc.assert(
      fc.property(
        // Generate multiple unique file contents
        fc.array(
          fc.uint8Array({ minLength: 1, maxLength: 1000 }),
          { minLength: 1, maxLength: 10 }
        ).filter(arr => {
          // Ensure all contents are unique
          const hashes = new Set(arr.map(buf => Buffer.from(buf).toString('hex')));
          return hashes.size === arr.length;
        }),
        // For each file, generate number of references (1-5)
        fc.array(
          fc.integer({ min: 1, max: 5 }),
          { minLength: 1, maxLength: 10 }
        ),
        (contents, refCounts) => {
          // Clean state for this iteration
          cleanupTestEnvironment(testDbPath, testStoragePath);
          getDatabase();
          
          // Ensure arrays have same length
          const minLength = Math.min(contents.length, refCounts.length);
          const files = contents.slice(0, minLength);
          const counts = refCounts.slice(0, minLength);
          
          // Store each file with the specified number of references
          const fileInfo = files.map((content, index) => {
            const buffer = Buffer.from(content);
            const results = [];
            
            // Create multiple references by storing the same content multiple times
            for (let i = 0; i < counts[index]; i++) {
              results.push(storeFile(buffer));
            }
            
            return {
              contentHash: results[0].contentHash,
              filePath: results[0].filePath,
              refCount: counts[index],
              buffer
            };
          });
          
          // Verify initial state: all files exist with correct ref counts
          for (const file of fileInfo) {
            expect(fs.existsSync(file.filePath)).toBe(true);
            expect(fileExists(file.contentHash)).toBe(true);
            const fileRef = getFileRef(file.contentHash);
            expect(fileRef).not.toBeNull();
            expect(fileRef!.refCount).toBe(file.refCount);
          }
          
          // Initial file count should match number of unique files
          expect(countFilesInDirectory(testStoragePath)).toBe(files.length);
          
          // Remove references from each file one by one
          for (const file of fileInfo) {
            // Remove all but one reference
            for (let i = 0; i < file.refCount - 1; i++) {
              removeReference(file.contentHash);
              
              // File should still exist
              expect(fs.existsSync(file.filePath)).toBe(true);
              expect(fileExists(file.contentHash)).toBe(true);
              
              // Reference count should decrease
              const remaining = file.refCount - i - 1;
              expect(getFileRef(file.contentHash)?.refCount).toBe(remaining);
            }
            
            // Remove the last reference
            removeReference(file.contentHash);
            
            // Property: File should be deleted from disk when last reference is removed
            expect(fs.existsSync(file.filePath)).toBe(false);
            expect(fileExists(file.contentHash)).toBe(false);
            expect(getFileRef(file.contentHash)).toBeNull();
          }
          
          // Property: All files should be cleaned up
          expect(countFilesInDirectory(testStoragePath)).toBe(0);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property 18 (Edge Case): Cleanup with interleaved operations
   * 
   * Tests reference counting when files are stored and removed in a mixed order
   */
  test('Property 18: Reference cleanup with interleaved operations', () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 1, maxLength: 1000 }),
        fc.array(
          fc.constantFrom('add', 'remove'),
          { minLength: 2, maxLength: 20 }
        ),
        (content, operations) => {
          // Clean state for this iteration
          cleanupTestEnvironment(testDbPath, testStoragePath);
          getDatabase();
          
          const buffer = Buffer.from(content);
          let contentHash: string | null = null;
          let filePath: string | null = null;
          let currentRefCount = 0;
          
          // Execute operations in sequence
          for (const op of operations) {
            if (op === 'add') {
              const result = storeFile(buffer);
              if (!contentHash) {
                contentHash = result.contentHash;
                filePath = result.filePath;
              }
              currentRefCount++;
              
              // Verify file exists and ref count is correct
              expect(fs.existsSync(filePath!)).toBe(true);
              expect(fileExists(contentHash)).toBe(true);
              expect(getFileRef(contentHash)?.refCount).toBe(currentRefCount);
            } else if (op === 'remove' && currentRefCount > 0) {
              removeReference(contentHash!);
              currentRefCount--;
              
              if (currentRefCount === 0) {
                // Property: File should be deleted when ref count reaches zero
                expect(fs.existsSync(filePath!)).toBe(false);
                expect(fileExists(contentHash!)).toBe(false);
                expect(getFileRef(contentHash!)).toBeNull();
              } else {
                // File should still exist
                expect(fs.existsSync(filePath!)).toBe(true);
                expect(fileExists(contentHash!)).toBe(true);
                expect(getFileRef(contentHash!)?.refCount).toBe(currentRefCount);
              }
            }
          }
          
          // Final cleanup: remove any remaining references
          while (currentRefCount > 0) {
            removeReference(contentHash!);
            currentRefCount--;
          }
          
          // Property: All files should be cleaned up
          expect(countFilesInDirectory(testStoragePath)).toBe(0);
        }
      ),
      { numRuns: 100 }
    );
  });
});

/**
 * Helper function to clean up test environment
 */
function cleanupTestEnvironment(dbPath: string, storagePath: string): void {
  closeDatabase();
  
  if (fs.existsSync(dbPath)) {
    fs.unlinkSync(dbPath);
  }
  if (fs.existsSync(storagePath)) {
    fs.rmSync(storagePath, { recursive: true, force: true });
  }
}

/**
 * Helper function to count all files in a directory recursively
 */
function countFilesInDirectory(dir: string): number {
  if (!fs.existsSync(dir)) {
    return 0;
  }
  
  let count = 0;
  const items = fs.readdirSync(dir);
  
  for (const item of items) {
    const fullPath = path.join(dir, item);
    const stat = fs.statSync(fullPath);
    
    if (stat.isDirectory()) {
      count += countFilesInDirectory(fullPath);
    } else {
      count++;
    }
  }
  
  return count;
}
