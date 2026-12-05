import { useEffect, useState } from 'react';
import { fetchSnapshotImageBlobUrl, type SnapshotImageSource } from './api';

export default function SnapshotImage({ source: { url: src, credentials }, alt, snapshotId, onDimensions }: {
  source: SnapshotImageSource;
  alt: string;
  snapshotId?: string;
  onDimensions?: (value: { snapshotId: string; label: string }) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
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
  }, [src, credentials, snapshotId, attempt]);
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
        if (currentTarget.naturalWidth && currentTarget.naturalHeight) {
          onDimensions?.({ snapshotId, label: `${currentTarget.naturalWidth} × ${currentTarget.naturalHeight} px` });
        }
      }}
      onError={() => {
        setError('Unable to display this image.');
      }}
    />
  );
}
