import { useEffect, useState } from 'react';
import { fetchSnapshotImageBlobUrl, type SnapshotImageSource } from './api';

export default function SnapshotImage({ source: { url: src, credentials }, alt, snapshotId, updatePreview, onDimensions }: {
  source: SnapshotImageSource;
  alt: string;
  snapshotId?: string;
  onDimensions?: (value: { snapshotId: string; label: string }) => void;
  updatePreview?: (snapshotId: string, loaded: boolean) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (snapshotId) updatePreview?.(snapshotId, false);
    let disposed = false;
    let objectUrl: string | null = null;
    void fetchSnapshotImageBlobUrl({ url: src, credentials }).then(value => {
      if (disposed) {
        URL.revokeObjectURL(value);
        return;
      }
      objectUrl = value;
      setUrl(value);
    }).catch(err => {
      if (!disposed) setError(err instanceof Error ? err.message : 'Image unavailable');
    });
    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src, credentials, snapshotId, updatePreview, attempt]);
  if (error) {
    return (
      <div className="image-preview-message">
        <p role="status">{error}</p>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setUrl(null);
            setAttempt(value => value + 1);
          }}
        >
          Retry image
        </button>
      </div>
    );
  }
  if (!url) return <p className="image-preview-message" role="status">Loading image...</p>;
  return (
    <img
      src={url}
      alt={alt}
      style={{ maxWidth: '100%' }}
      onLoad={({ currentTarget }) => {
        if (!snapshotId) return;
        updatePreview?.(snapshotId, true);
        if (currentTarget.naturalWidth && currentTarget.naturalHeight) {
          onDimensions?.({ snapshotId, label: `${currentTarget.naturalWidth} × ${currentTarget.naturalHeight} px` });
        }
      }}
      onError={() => {
        if (snapshotId) updatePreview?.(snapshotId, false);
        setError('Unable to display this image.');
      }}
    />
  );
}
