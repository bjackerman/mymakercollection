import { randomUUID } from 'crypto';
import { getDatabase } from './db';
import { storeFile, removeReference } from './fileStore';
import { detectCategory } from './categoryDetection';
import type { Asset, AssetRow, AssetWithRelations, ProjectRow, LabelRow } from './types';
import { assetRowToAsset, projectRowToProject, labelRowToLabel } from './types';

/**
 * Get MIME type based on file extension
 */
function getMimeType(filename: string): string {
  const ext = filename.toLowerCase().split('.').pop() || '';
  
  const mimeTypes: Record<string, string> = {
    // 3D Print files
    stl: 'model/stl',
    obj: 'model/obj',
    '3mf': 'model/3mf',
    gcode: 'text/x-gcode',
    
    // Laser cutting files
    lbm2: 'application/octet-stream',
    lbrn2: 'application/octet-stream',
    dxf: 'application/dxf',
    
    // Reference files
    svg: 'image/svg+xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    pdf: 'application/pdf',
    '3ds': 'application/x-3ds',
    blend: 'application/x-blender',
  };
  
  return mimeTypes[ext] || 'application/octet-stream';
}

/**
 * Create a new asset from uploaded file
 * Implements requirements 1.1, 1.2, 1.3, 1.4, 6.1
 * 
 * @param buffer - File content as Buffer
 * @param filename - User-provided filename
 * @returns Created asset with metadata
 */
export function createAsset(buffer: Buffer, filename: string): Asset {
  const db = getDatabase();
  
  // Validate inputs
  if (!buffer || buffer.length === 0) {
    throw new Error('File buffer cannot be empty');
  }
  
  if (!filename || filename.trim().length === 0) {
    throw new Error('Filename cannot be empty');
  }
  
  // Store file and get content hash (handles deduplication)
  const { contentHash, filePath, wasNew } = storeFile(buffer);
  
  // Detect category from filename
  const category = detectCategory(filename);
  
  // Get MIME type
  const mimeType = getMimeType(filename);
  
  // Create asset metadata
  const asset: Asset = {
    id: randomUUID(),
    filename: filename.trim(),
    originalName: filename.trim(),
    contentHash,
    category,
    fileSize: buffer.length,
    mimeType,
    uploadedAt: new Date().toISOString(),
  };
  
  try {
    // Insert asset into database
    db.prepare(`
      INSERT INTO assets (
        id, filename, original_name, content_hash, 
        category, file_size, mime_type, uploaded_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      asset.id,
      asset.filename,
      asset.originalName,
      asset.contentHash,
      asset.category,
      asset.fileSize,
      asset.mimeType,
      asset.uploadedAt
    );
    
    return asset;
  } catch (error) {
    // If database insert fails and we created a new file, clean it up
    if (wasNew) {
      removeReference(contentHash);
    }
    throw error;
  }
}

/**
 * Get asset by ID with related data (projects and labels)
 * Implements requirements 1.6, 6.5
 * 
 * @param id - Asset ID
 * @returns Asset with relations or null if not found
 */
export function getAsset(id: string): AssetWithRelations | null {
  const db = getDatabase();
  
  // Get the asset
  const assetRow = db.prepare(`
    SELECT * FROM assets WHERE id = ?
  `).get(id) as AssetRow | undefined;
  
  if (!assetRow) {
    return null;
  }
  
  const asset = assetRowToAsset(assetRow);
  
  // Get associated projects
  const projectRows = db.prepare(`
    SELECT p.* FROM projects p
    INNER JOIN project_assets pa ON p.id = pa.project_id
    WHERE pa.asset_id = ?
  `).all(id) as ProjectRow[];
  
  const projects = projectRows.map(projectRowToProject);
  
  // Get associated labels
  const labelRows = db.prepare(`
    SELECT l.* FROM labels l
    INNER JOIN asset_labels al ON l.id = al.label_id
    WHERE al.asset_id = ?
  `).all(id) as LabelRow[];
  
  const labels = labelRows.map(labelRowToLabel);
  
  return {
    ...asset,
    projects,
    labels,
  };
}

/**
 * List all assets with optional filtering
 * Implements requirements 1.6, 6.5
 * 
 * @param filters - Optional filters for category, project, labels, and search
 * @returns Array of assets matching the filters
 */
export function listAssets(filters?: AssetFilters): Asset[] {
  const db = getDatabase();
  
  let sql = 'SELECT DISTINCT a.* FROM assets a';
  const params: (string | number)[] = [];
  const whereClauses: string[] = [];
  
  // Join with project_assets if filtering by project
  if (filters?.projectId) {
    sql += ' INNER JOIN project_assets pa ON a.id = pa.asset_id';
    whereClauses.push('pa.project_id = ?');
    params.push(filters.projectId);
  }
  
  // Filter by category
  if (filters?.category) {
    whereClauses.push('a.category = ?');
    params.push(filters.category);
  }
  
  // Filter by labels (AND logic - asset must have ALL specified labels)
  if (filters?.labelIds && filters.labelIds.length > 0) {
    for (const labelId of filters.labelIds) {
      whereClauses.push(`EXISTS (
        SELECT 1 FROM asset_labels al 
        WHERE al.asset_id = a.id AND al.label_id = ?
      )`);
      params.push(labelId);
    }
  }
  
  // Search query across filename, project names, and label names
  if (filters?.searchQuery && filters.searchQuery.trim().length > 0) {
    const searchPattern = `%${filters.searchQuery.trim()}%`;
    whereClauses.push(`(
      a.filename LIKE ? OR
      EXISTS (
        SELECT 1 FROM project_assets pa2
        INNER JOIN projects p ON pa2.project_id = p.id
        WHERE pa2.asset_id = a.id AND p.name LIKE ?
      ) OR
      EXISTS (
        SELECT 1 FROM asset_labels al2
        INNER JOIN labels l ON al2.label_id = l.id
        WHERE al2.asset_id = a.id AND l.name LIKE ?
      )
    )`);
    params.push(searchPattern, searchPattern, searchPattern);
  }
  
  // Add WHERE clause if we have any conditions
  if (whereClauses.length > 0) {
    sql += ' WHERE ' + whereClauses.join(' AND ');
  }
  
  // Order by upload date (newest first)
  sql += ' ORDER BY a.uploaded_at DESC';
  
  const rows = db.prepare(sql).all(...params) as AssetRow[];
  return rows.map(assetRowToAsset);
}

/**
 * Get file path for serving/download
 * Implements requirements 1.6, 6.5
 * 
 * @param id - Asset ID
 * @returns File path on disk
 * @throws Error if asset not found
 */
export function getAssetFilePath(id: string): string {
  const db = getDatabase();
  
  // Get the asset's content hash
  const row = db.prepare(`
    SELECT content_hash FROM assets WHERE id = ?
  `).get(id) as { content_hash: string } | undefined;
  
  if (!row) {
    throw new Error(`Asset not found: ${id}`);
  }
  
  // Get the file path from file_refs
  const fileRef = db.prepare(`
    SELECT file_path FROM file_refs WHERE content_hash = ?
  `).get(row.content_hash) as { file_path: string } | undefined;
  
  if (!fileRef) {
    throw new Error(`File not found for asset: ${id}`);
  }
  
  return fileRef.file_path;
}

/**
 * Update asset metadata
 * Implements requirements 6.2, 6.3, 6.4
 * 
 * @param id - Asset ID
 * @param updates - Partial asset updates (only filename is updatable)
 * @returns Updated asset
 * @throws Error if asset not found or validation fails
 */
export function updateAsset(id: string, updates: Partial<Pick<Asset, 'filename'>>): Asset {
  const db = getDatabase();
  
  // Get existing asset
  const existingRow = db.prepare(`
    SELECT * FROM assets WHERE id = ?
  `).get(id) as AssetRow | undefined;
  
  if (!existingRow) {
    throw new Error(`Asset not found: ${id}`);
  }
  
  const existingAsset = assetRowToAsset(existingRow);
  
  // Validate and process filename update
  if (updates.filename !== undefined) {
    const newFilename = updates.filename.trim();
    
    if (newFilename.length === 0) {
      throw new Error('Filename cannot be empty');
    }
    
    // Extract extensions
    const oldExt = existingAsset.filename.split('.').pop()?.toLowerCase() || '';
    const newExt = newFilename.split('.').pop()?.toLowerCase() || '';
    
    // Requirement 6.4: Preserve the original file extension when renaming
    if (oldExt !== newExt) {
      throw new Error(`File extension must remain .${oldExt}`);
    }
    
    // Update filename in database
    db.prepare(`
      UPDATE assets SET filename = ? WHERE id = ?
    `).run(newFilename, id);
    
    existingAsset.filename = newFilename;
  }
  
  return existingAsset;
}

/**
 * Delete asset and clean up file if no longer referenced
 * Implements requirements 1.5, 6.2
 * 
 * @param id - Asset ID
 * @throws Error if asset not found
 */
export function deleteAsset(id: string): void {
  const db = getDatabase();
  
  // Get the asset to find its content hash
  const assetRow = db.prepare(`
    SELECT * FROM assets WHERE id = ?
  `).get(id) as AssetRow | undefined;
  
  if (!assetRow) {
    throw new Error(`Asset not found: ${id}`);
  }
  
  const contentHash = assetRow.content_hash;
  
  // Use a transaction to ensure atomicity
  const deleteTransaction = db.transaction(() => {
    // Delete from project_assets junction table (removes from all projects)
    db.prepare(`
      DELETE FROM project_assets WHERE asset_id = ?
    `).run(id);
    
    // Delete from asset_labels junction table (removes all label associations)
    db.prepare(`
      DELETE FROM asset_labels WHERE asset_id = ?
    `).run(id);
    
    // Delete the asset itself
    db.prepare(`
      DELETE FROM assets WHERE id = ?
    `).run(id);
    
    // Remove file reference (will delete file if this was the last reference)
    removeReference(contentHash);
  });
  
  deleteTransaction();
}

// Type definitions for filters
export interface AssetFilters {
  category?: 'print' | 'laser' | 'reference';
  projectId?: string;
  labelIds?: string[];
  searchQuery?: string;
}
