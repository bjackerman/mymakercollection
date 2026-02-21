// Database model types

export interface Asset {
  id: string;
  filename: string;
  originalName: string;
  contentHash: string;
  category: 'print' | 'laser' | 'reference';
  fileSize: number;
  mimeType: string;
  uploadedAt: string;
}

export interface Project {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Label {
  id: string;
  name: string;
  createdAt: string;
}

export interface ProjectAsset {
  projectId: string;
  assetId: string;
  addedAt: string;
}

export interface AssetLabel {
  assetId: string;
  labelId: string;
  appliedAt: string;
}

export interface FileRef {
  contentHash: string;
  filePath: string;
  refCount: number;
  createdAt: string;
}

// Extended types with relations

export interface AssetWithRelations extends Asset {
  projects: Project[];
  labels: Label[];
}

export interface ProjectWithAssets extends Project {
  assets: AssetWithRelations[];
}

// Database row types (snake_case from SQLite)

export interface AssetRow {
  id: string;
  filename: string;
  original_name: string;
  content_hash: string;
  category: 'print' | 'laser' | 'reference';
  file_size: number;
  mime_type: string;
  uploaded_at: string;
}

export interface ProjectRow {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface LabelRow {
  id: string;
  name: string;
  created_at: string;
}

export interface ProjectAssetRow {
  project_id: string;
  asset_id: string;
  added_at: string;
}

export interface AssetLabelRow {
  asset_id: string;
  label_id: string;
  applied_at: string;
}

export interface FileRefRow {
  content_hash: string;
  file_path: string;
  ref_count: number;
  created_at: string;
}

// Conversion utilities

export function assetRowToAsset(row: AssetRow): Asset {
  return {
    id: row.id,
    filename: row.filename,
    originalName: row.original_name,
    contentHash: row.content_hash,
    category: row.category,
    fileSize: row.file_size,
    mimeType: row.mime_type,
    uploadedAt: row.uploaded_at,
  };
}

export function projectRowToProject(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function labelRowToLabel(row: LabelRow): Label {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
  };
}

export function fileRefRowToFileRef(row: FileRefRow): FileRef {
  return {
    contentHash: row.content_hash,
    filePath: row.file_path,
    refCount: row.ref_count,
    createdAt: row.created_at,
  };
}
