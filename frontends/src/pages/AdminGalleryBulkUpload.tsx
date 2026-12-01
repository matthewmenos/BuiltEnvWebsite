import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle, Loader2, Upload, XCircle } from 'lucide-react';
import { useAuth } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { deleteUploadedFile, uploadFile } from '../lib/upload';

interface AlbumOption {
  id: string;
  title: string;
}

interface UploadRow {
  status: 'waiting' | 'uploading' | 'success' | 'error';
  error?: string;
}

const AdminGalleryBulkUpload: React.FC = () => {
  const { token } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [albums, setAlbums] = useState<AlbumOption[]>([]);
  const [albumId, setAlbumId] = useState(searchParams.get('albumId') ?? '');
  const [title, setTitle] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [rows, setRows] = useState<UploadRow[]>([]);
  const [loadingAlbums, setLoadingAlbums] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [completed, setCompleted] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    setAlbumId(searchParams.get('albumId') ?? '');
  }, [searchParams]);

  useEffect(() => {
    let cancelled = false;
    const loadAlbums = async () => {
      try {
        const res = await fetch('/api/admin/gallery-albums?limit=100', {
          headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not load albums');
        if (!cancelled) {
          setAlbums(Array.isArray(data.items) ? data.items : []);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load albums');
        }
      } finally {
        if (!cancelled) setLoadingAlbums(false);
      }
    };
    void loadAlbums();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleFiles = (selected: FileList | null) => {
    const next = Array.from(selected ?? []);
    if (next.length === 0) return;
    if (next.some((file) => !file.type.startsWith('image/'))) {
      setError('Please select image files only.');
      return;
    }
    setError('');
    setFiles(next);
    setRows([]);
    setCompleted(0);
  };

  const uploadBatch = async (event: React.FormEvent) => {
    event.preventDefault();
    const sharedTitle = title.trim();
    if (!albumId) {
      setError('Choose an album before uploading.');
      return;
    }
    if (!albums.some((album) => album.id === albumId)) {
      setError('Choose a valid album before uploading.');
      return;
    }
    if (!sharedTitle) {
      setError('Enter a title for these photos.');
      return;
    }
    if (files.length === 0) {
      setError('Select one or more images to upload.');
      return;
    }

    setError('');
    setUploading(true);
    setCompleted(0);
    setRows(files.map(() => ({ status: 'waiting' })));

    let failures = 0;
    for (const [index, file] of files.entries()) {
      setRows((current) =>
        current.map((row, rowIndex) =>
          rowIndex === index ? { ...row, status: 'uploading' } : row
        )
      );

      let uploadedId: string | null = null;
      let safeToDelete = false;
      try {
        const uploaded = await uploadFile(file, token);
        uploadedId = uploaded.id;
        const response = await fetch('/api/admin/gallery', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            title: sharedTitle,
            description: '',
            imageUrl: uploaded.url,
            credit: '',
            albumId,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          safeToDelete = response.status < 500;
          throw new Error(data.error || 'Could not create gallery photo');
        }
        setRows((current) =>
          current.map((row, rowIndex) =>
            rowIndex === index ? { ...row, status: 'success' } : row
          )
        );
      } catch (err) {
        failures += 1;
        const message = err instanceof Error ? err.message : 'Upload failed';
        if (uploadedId && safeToDelete) {
          try {
            await deleteUploadedFile(uploadedId, token);
          } catch (cleanupError) {
            console.warn('[gallery bulk upload] Could not remove unassigned upload:', cleanupError);
          }
        }
        setRows((current) =>
          current.map((row, rowIndex) =>
            rowIndex === index ? { ...row, status: 'error', error: message } : row
          )
        );
      } finally {
        setCompleted((count) => count + 1);
      }
    }

    setUploading(false);
    if (failures === 0) {
      toast.success(`${files.length} photo${files.length === 1 ? '' : 's'} added to the album`);
    } else {
      toast.error(`${failures} of ${files.length} photos could not be uploaded`);
    }
  };

  return (
    <div>
      <Link to="/admin/gallery/albums" className="btn btn-sm btn-outline">
        <ArrowLeft size={14} aria-hidden="true" /> Back to Albums
      </Link>
      <h1 className="page-title">Bulk Upload Photos</h1>
      <p className="page-description">
        Upload multiple images as gallery photos in one album. All photos in this batch will use
        the same title.
      </p>

      {error && <div className="login-error">{error}</div>}

      <form className="card admin-form" onSubmit={uploadBatch}>
        <div className="form-group">
          <label htmlFor="bulk-album">Album *</label>
          <select
            id="bulk-album"
            value={albumId}
            onChange={(event) => setAlbumId(event.target.value)}
            required
            disabled={loadingAlbums || uploading}
          >
            <option value="">Choose an album</option>
            {albums.map((album) => (
              <option key={album.id} value={album.id}>{album.title}</option>
            ))}
          </select>
          {!loadingAlbums && albums.length === 0 && (
            <p className="form-error">Create an album before adding photos.</p>
          )}
        </div>
        <div className="form-group">
          <label htmlFor="bulk-title">Shared photo title *</label>
          <input
            id="bulk-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            disabled={uploading}
            placeholder="Title applied to every photo"
          />
        </div>
        <div className="form-group">
          <label htmlFor="bulk-images">Images *</label>
          <input
            id="bulk-images"
            type="file"
            accept="image/*"
            multiple
            onChange={(event) => {
              handleFiles(event.target.files);
              event.target.value = '';
            }}
            disabled={uploading}
          />
          <p className="form-hint">
            Select multiple images. Each file becomes a separate photo in the chosen album.
          </p>
        </div>
        {files.length > 0 && (
          <div className="bulk-upload-list">
            <p>{files.length} image{files.length === 1 ? '' : 's'} selected</p>
            {files.map((file, index) => {
              const row = rows[index];
              return (
                <div key={`${file.name}-${file.lastModified}-${index}`} className="bulk-upload-row">
                  <span>{file.name}</span>
                  {row?.status === 'uploading' && <Loader2 size={15} className="spin" aria-label="Uploading" />}
                  {row?.status === 'success' && <CheckCircle size={15} aria-label="Uploaded" />}
                  {row?.status === 'error' && (
                    <span className="bulk-upload-error">
                      <XCircle size={15} aria-hidden="true" /> {row.error}
                    </span>
                  )}
                  {row?.status === 'waiting' && <span>Waiting</span>}
                </div>
              );
            })}
          </div>
        )}
        <div className="admin-form-actions">
          <button type="submit" className="btn btn-primary" disabled={uploading || loadingAlbums || albums.length === 0}>
            {uploading ? (
              <><Loader2 size={15} className="spin" aria-hidden="true" /> Uploading {completed + 1} of {files.length}</>
            ) : (
              <><Upload size={15} aria-hidden="true" /> Upload Photos</>
            )}
          </button>
          {uploading && <span role="status">{completed} of {files.length} complete</span>}
        </div>
      </form>

      {rows.some((row) => row.status === 'success') && !uploading && (
        <div className="admin-form-actions" style={{ marginTop: 16 }}>
          <Link to="/admin/gallery/items" className="btn btn-outline">View Gallery Items</Link>
        </div>
      )}
    </div>
  );
};

export default AdminGalleryBulkUpload;
