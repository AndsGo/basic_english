import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { toLocalDateString } from '../domain/mastery';
import { renderStudyCard, type RenderedStudyCard } from '../utils/studyCard';
import { Button } from './ui/Button';

export interface StudyCardActionProps {
  eyebrow: string;
  title: string;
  lines: string[];
  highlightWord?: string;
  imageUrl?: string;
  fileSlug?: string;
  buttonLabel?: string;
}

function sanitizeSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'expression';
}

export function StudyCardAction({
  eyebrow,
  title,
  lines,
  highlightWord,
  imageUrl,
  fileSlug = 'expression',
  buttonLabel = 'Create study card',
}: StudyCardActionProps) {
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState<RenderedStudyCard | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogTitleId = useId();

  const cleanLines = useMemo(
    () => lines.map((line) => line.trim()).filter((line) => line.length > 0),
    [lines],
  );

  const handleClose = useCallback(() => {
    setOpen(false);
    setStatusMessage(null);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    closeButtonRef.current?.focus();

    let cancelled = false;
    setIsRendering(true);
    setStatusMessage(null);

    void renderStudyCard({
      eyebrow,
      title,
      lines: cleanLines,
      highlightWord,
      imageUrl,
    })
      .then((card) => {
        if (!cancelled) {
          setRendered(card);
          setIsRendering(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setIsRendering(false);
          setStatusMessage('Could not render study card preview.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [cleanLines, eyebrow, highlightWord, imageUrl, open, title]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        handleClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [handleClose, open]);

  if (cleanLines.length === 0) return null;

  const fileNameBase = `basic-english-${sanitizeSlug(fileSlug)}-${toLocalDateString(new Date())}`;

  const canNativeShare = Boolean(
    rendered &&
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof File === 'function' &&
      (typeof navigator.canShare !== 'function' ||
        (() => {
          try {
            const probe = new File([rendered.blob], `${fileNameBase}.${rendered.extension}`, {
              type: rendered.mimeType,
            });
            return navigator.canShare({ files: [probe] });
          } catch {
            return false;
          }
        })()),
  );

  const handleDownload = () => {
    if (!rendered) return;
    const hasObjectUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
    const url = hasObjectUrl ? URL.createObjectURL(rendered.blob) : rendered.dataUrl;
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${fileNameBase}.${rendered.extension}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    if (hasObjectUrl && typeof URL.revokeObjectURL === 'function') {
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    }
    setStatusMessage('Study card saved to your device.');
  };

  const handleShare = async () => {
    if (!rendered || typeof navigator === 'undefined' || typeof navigator.share !== 'function') return;
    try {
      const file = new File([rendered.blob], `${fileNameBase}.${rendered.extension}`, {
        type: rendered.mimeType,
      });
      await navigator.share({
        title: `Basic English · ${eyebrow}`,
        text: cleanLines.join('\n'),
        files: [file],
      });
      setStatusMessage('Study card shared.');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setStatusMessage('Sharing was cancelled or unavailable. You can download the image instead.');
    }
  };

  return (
    <>
      <Button
        ref={triggerRef}
        variant="secondary"
        type="button"
        onClick={() => setOpen(true)}
      >
        {buttonLabel}
      </Button>
      {open && (
        <div
          className="shortcuts-backdrop study-card-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) handleClose();
          }}
        >
          <div
            className="study-card-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={dialogTitleId}
          >
            <div className="shortcuts-dialog-header">
              <h3 id={dialogTitleId}>Your study card</h3>
              <Button ref={closeButtonRef} variant="quiet" type="button" onClick={handleClose}>
                Close
              </Button>
            </div>
            <div className="study-card-preview-frame">
              {rendered ? (
                <img
                  className="study-card-preview-image"
                  src={rendered.dataUrl}
                  alt={`Study card preview: ${cleanLines.join(' ')}`}
                  width="540"
                  height="675"
                />
              ) : (
                <p className="muted">{isRendering ? 'Preparing study card...' : 'Preview unavailable.'}</p>
              )}
            </div>
            <div className="study-card-dialog-actions">
              <Button
                variant="primary"
                type="button"
                disabled={!rendered || isRendering}
                onClick={handleDownload}
              >
                Download card
              </Button>
              {canNativeShare && (
                <Button
                  variant="secondary"
                  type="button"
                  disabled={!rendered || isRendering}
                  onClick={() => void handleShare()}
                >
                  Share card
                </Button>
              )}
            </div>
            {statusMessage && (
              <p className="helper-text" role="status">
                {statusMessage}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
