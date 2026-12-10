import { useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../api/client';
import StatusToasts from '../components/StatusToasts';
import { formatDateTime } from '../utils/formatting';
import type {
  BackupCreateResponse,
  BackupPreflightResponse,
  BackupRestoreResponse,
  BackupScheduleResponse,
  BackupSummary,
} from '../types/api';

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// Matches AUTO_BACKUP_PREFIX in backend/src/services/backup.py. The prefix is the
// only thing distinguishing a scheduled archive from a hand-made one, and it is
// also what retention prunes on, so the list says which is which.
const AUTO_BACKUP_PREFIX = 'autobackup_';

export function compatibilityMessage(preflight: BackupPreflightResponse): string {
  if (
    !preflight.valid ||
    preflight.compatibility === 'newer_than_app' ||
    preflight.compatibility === 'diverged'
  ) {
    return "This backup can't be restored here.";
  }
  switch (preflight.compatibility) {
    case 'exact':
      return 'This backup matches this version of the app.';
    case 'requires_migration':
      return 'This backup is from an older version of the app. It will be brought up to date after it is restored.';
    case 'database_behind':
      return "This server's data is behind the app. This backup matches the app and will replace it.";
    default:
      return 'This backup can be restored here.';
  }
}

export type RestoreBackupCardProps = {
  selectedFile: File | null;
  preflight: BackupPreflightResponse | null;
  confirmText: string;
  canRestore: boolean;
  restoring: boolean;
  onSelectFile: (file: File | null) => void;
  onPreflight: () => void;
  onConfirmTextChange: (value: string) => void;
  onRestore: () => void;
};

export function RestoreBackupCard({
  selectedFile,
  preflight,
  confirmText,
  canRestore,
  restoring,
  onSelectFile,
  onPreflight,
  onConfirmTextChange,
  onRestore,
}: RestoreBackupCardProps) {
  const backupDateLabel = preflight?.backup_created_at
    ? formatDateTime(preflight.backup_created_at)
    : 'the backup';

  return (
    <article className="panel stack">
      <div className="panel__header">
        <div>
          <p className="eyebrow">Restore</p>
          <h2 className="nav-panel__title">Restore from backup archive</h2>
        </div>
      </div>

      <div className="field">
        <label htmlFor="restore-file">Encrypted backup (.enc)</label>
        <input
          id="restore-file"
          className="input"
          type="file"
          accept=".enc"
          onChange={(e) => {
            const file = e.target.files?.[0] || null;
            onSelectFile(file);
          }}
        />
        <small className="field-hint">Upload only the encrypted .enc backup downloaded from this app.</small>
      </div>

      <div className="button-row">
        <button
          type="button"
          className="button button--secondary"
          disabled={!selectedFile || restoring}
          onClick={onPreflight}
        >
          Check compatibility
        </button>
      </div>

      {preflight ? (
        <div className="summary-box">
          <p className="eyebrow">Backup check</p>
          <p className="summary-box__value" style={{ fontSize: '1rem' }}>
            {compatibilityMessage(preflight)}
          </p>
          {!preflight.valid && preflight.reason ? (
            <p className="muted-text">{preflight.reason}</p>
          ) : null}
          {preflight.backup_created_at ? (
            <p className="muted-text">Backup made: {formatDateTime(preflight.backup_created_at)}</p>
          ) : null}
          {preflight.backup_migration_head || preflight.current_migration_head ? (
            <details className="muted-text" style={{ marginTop: '8px' }}>
              <summary style={{ cursor: 'pointer' }}>Details</summary>
              <div style={{ marginTop: '6px', overflowWrap: 'anywhere' }}>
                {preflight.backup_migration_head ? (
                  <p className="muted-text" style={{ margin: '2px 0' }}>
                    Backup version: {preflight.backup_migration_head}
                  </p>
                ) : null}
                {preflight.current_migration_head ? (
                  <p className="muted-text" style={{ margin: '2px 0' }}>
                    App version: {preflight.current_migration_head}
                  </p>
                ) : null}
              </div>
            </details>
          ) : null}
        </div>
      ) : null}

      {preflight?.valid ? (
        <div className="form-error" role="alert">
          <p style={{ margin: '0 0 8px', fontWeight: 700, fontSize: '1rem' }}>
            Restore replaces everything
          </p>
          <ul style={{ margin: 0, paddingLeft: '18px', listStyleType: 'disc', display: 'grid', gap: '4px' }}>
            <li>
              Every company, user, bill and payment on this server is replaced with the copy from{' '}
              {backupDateLabel}.
            </li>
            <li>
              Anything made after {backupDateLabel} is lost, and people who joined after it can no
              longer sign in.
            </li>
            <li>This cannot be undone.</li>
            <li>
              Want to keep today&apos;s data? Tap <strong>Create backup</strong> at the top of this
              page, then <strong>Download</strong>, before you restore.
            </li>
          </ul>
        </div>
      ) : null}

      <div className="field">
        <label htmlFor="restore-confirm">Type RESTORE to confirm</label>
        <input
          id="restore-confirm"
          className="input"
          value={confirmText}
          onChange={(e) => onConfirmTextChange(e.target.value)}
          placeholder="RESTORE"
        />
      </div>

      <div className="button-row">
        <button
          type="button"
          className="button button--danger"
          disabled={!canRestore || restoring}
          onClick={onRestore}
        >
          {restoring ? 'Replacing all data...' : 'Replace all data with this backup'}
        </button>
      </div>
    </article>
  );
}

export default function BackupsPage() {
  const [items, setItems] = useState<BackupSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreDone, setRestoreDone] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [preflight, setPreflight] = useState<BackupPreflightResponse | null>(null);

  const [schedule, setSchedule] = useState<BackupScheduleResponse | null>(null);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function loadBackups() {
    try {
      setLoading(true);
      const response = await api.get<BackupSummary[]>('/backups/');
      setItems(response.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load backups'));
    } finally {
      setLoading(false);
    }
  }

  // The schedule is server configuration and cannot fail the page: if this call
  // errors, the panel simply does not render rather than blocking the backup list.
  async function loadSchedule() {
    try {
      const response = await api.get<BackupScheduleResponse>('/backups/schedule');
      setSchedule(response.data);
    } catch {
      setSchedule(null);
    }
  }

  useEffect(() => {
    void loadBackups();
    void loadSchedule();
  }, []);

  async function handleCreateBackup() {
    try {
      setCreating(true);
      setError('');
      const response = await api.post<BackupCreateResponse>('/backups/create', undefined, {
        timeout: 0,
      });
      setSuccess(`Backup created: ${response.data.file_name}`);
      await loadBackups();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to create backup'));
    } finally {
      setCreating(false);
    }
  }

  async function handleDownload(fileName: string) {
    try {
      setError('');
      const response = await api.get(`/backups/${encodeURIComponent(fileName)}/download`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(response.data as Blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to download backup'));
    }
  }

  async function handlePreflight() {
    if (!selectedFile) {
      setError('Please choose a backup file first.');
      return;
    }

    const formData = new FormData();
    formData.append('backup_file', selectedFile);

    try {
      setError('');
      setPreflight(null);
      const response = await api.post<BackupPreflightResponse>('/backups/preflight', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 0,
      });
      setPreflight(response.data);
      if (!response.data.valid) {
        setError(response.data.reason || 'Backup is not compatible for restore.');
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to preflight backup'));
    }
  }

  async function handleRestore() {
    if (!selectedFile) {
      setError('Please choose a backup file first.');
      return;
    }

    const formData = new FormData();
    formData.append('backup_file', selectedFile);
    formData.append('confirm_text', confirmText);

    try {
      setRestoring(true);
      setRestoreDone(false);
      setError('');
      const response = await api.post<BackupRestoreResponse>('/backups/restore', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 0,
      });
      setSuccess(`${response.data.detail}. Applied migrations: ${response.data.applied_migrations}`);
      setConfirmText('');
      setPreflight(null);
      setSelectedFile(null);
      await loadBackups();
      setRestoreDone(true);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to restore backup'));
    } finally {
      setRestoring(false);
    }
  }

  const canRestore = useMemo(() => {
    if (!preflight) return false;
    if (!preflight.valid) return false;
    return confirmText.trim().toUpperCase() === 'RESTORE';
  }, [confirmText, preflight]);

  const showRestoreDialog = restoring || restoreDone;

  return (
    <div className="page-grid">
      <section className="page-hero">
        <div>
          <p className="eyebrow">Admin · Settings</p>
          <h1 className="page-title">Backups</h1>
          <p className="section-copy">Create encrypted backups and restore only encrypted backup files.</p>
        </div>
        <div className="button-row">
          <button className="button button--primary" onClick={() => void handleCreateBackup()} disabled={creating}>
            {creating ? 'Creating backup...' : 'Create backup'}
          </button>
        </div>
      </section>

      <StatusToasts
        success={success}
        error={error}
        onClearSuccess={() => setSuccess('')}
        onClearError={() => setError('')}
      />

      {showRestoreDialog && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-dialog-title"
          aria-live="assertive"
        >
          <div className="modal-panel restore-progress-panel" onClick={(e) => e.stopPropagation()}>
            {restoring ? (
              <>
                <div className="restore-progress-spinner" aria-hidden="true" />
                <h2 id="restore-dialog-title" className="nav-panel__title" style={{ marginBottom: '8px' }}>
                  Restore in progress
                </h2>
                <p className="muted-text" style={{ textAlign: 'center' }}>
                  Please do not close or refresh this window.
                </p>
                <p className="muted-text" style={{ textAlign: 'center', marginTop: '4px', fontSize: '0.8rem' }}>
                  This may take a moment&hellip;
                </p>
              </>
            ) : (
              <>
                <div className="restore-progress-icon" aria-hidden="true">✓</div>
                <h2 id="restore-dialog-title" className="nav-panel__title" style={{ marginBottom: '8px' }}>
                  Restore complete
                </h2>
                <p className="muted-text" style={{ textAlign: 'center' }}>
                  The database has been restored successfully.
                </p>
                <div style={{ marginTop: '20px', display: 'flex', justifyContent: 'center' }}>
                  <button
                    type="button"
                    className="button button--primary"
                    onClick={() => window.location.reload()}
                  >
                    Refresh page
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <section className="content-grid">
        <article className="panel stack">
          <div className="panel__header">
            <div>
              <p className="eyebrow">Available backups</p>
              <h2 className="nav-panel__title">Backup files</h2>
            </div>
          </div>

          {schedule ? (
            <div className="summary-box">
              <p className="eyebrow">Automatic backup</p>
              {schedule.enabled ? (
                <>
                  <p className="summary-box__value" style={{ fontSize: '1rem' }}>
                    Daily at {schedule.schedule_time} {schedule.timezone}
                  </p>
                  <p className="muted-text">
                    Keeps the {schedule.keep} most recent automatic backups. Backups you
                    create yourself are never deleted.
                  </p>
                  {schedule.next_run_at ? (
                    <p className="muted-text">Next run: {formatDateTime(schedule.next_run_at)}</p>
                  ) : null}
                  {schedule.last_run_at ? (
                    <p className="muted-text" style={{ marginTop: '10px' }}>
                      <span
                        className={
                          schedule.last_status === 'failed'
                            ? 'status-chip status-chip--error'
                            : 'status-chip status-chip--success'
                        }
                      >
                        {schedule.last_status === 'failed' ? 'Last run failed' : 'Last run succeeded'}
                      </span>{' '}
                      {formatDateTime(schedule.last_run_at)}
                    </p>
                  ) : (
                    <p className="muted-text">No automatic backup has run yet on this server.</p>
                  )}
                  {schedule.last_error ? <p className="muted-text">{schedule.last_error}</p> : null}
                  {schedule.email_enabled ? (
                    schedule.last_email_status ? (
                      <p className="muted-text" style={{ marginTop: '10px' }}>
                        <span
                          className={
                            schedule.last_email_status === 'failed'
                              ? 'status-chip status-chip--error'
                              : 'status-chip status-chip--success'
                          }
                        >
                          {schedule.last_email_status === 'sent'
                            ? 'Emailed'
                            : schedule.last_email_status === 'failed'
                              ? 'Email failed'
                              : 'Not emailed'}
                        </span>{' '}
                        {schedule.last_email_detail}
                      </p>
                    ) : (
                      <p className="muted-text" style={{ marginTop: '10px' }}>
                        Each backup is emailed to admin users when an SMTP configuration is
                        active.
                      </p>
                    )
                  ) : null}
                </>
              ) : (
                <p className="muted-text">
                  Automatic backups are turned off on this server. Set AUTO_BACKUP_ENABLED to
                  enable them.
                </p>
              )}
              <p className="muted-text" style={{ marginTop: '10px' }}>
                Backups are stored on the server and are cleared when it restarts. Download the
                ones you want to keep.
              </p>
            </div>
          ) : null}

          {loading ? (
            <div className="empty-state">Loading backups...</div>
          ) : items.length === 0 ? (
            <div className="empty-state">No backups found.</div>
          ) : (
            <div className="table-list">
              {items.map((item) => (
                <div key={item.file_name} className="table-row">
                  <div className="table-row__meta">
                    <strong>{item.file_name}</strong>
                    <span className="table-subtext">
                      {formatDateTime(item.created_at)} · {formatSize(item.size_bytes)} ·{' '}
                      {item.file_name.startsWith(AUTO_BACKUP_PREFIX) ? 'Automatic' : 'Manual'}
                    </span>
                  </div>
                  <div className="table-row__actions">
                    <button className="button button--ghost" onClick={() => void handleDownload(item.file_name)}>
                      Download
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>

        <RestoreBackupCard
          selectedFile={selectedFile}
          preflight={preflight}
          confirmText={confirmText}
          canRestore={canRestore}
          restoring={restoring}
          onSelectFile={(file) => {
            setSelectedFile(file);
            setPreflight(null);
          }}
          onPreflight={() => void handlePreflight()}
          onConfirmTextChange={setConfirmText}
          onRestore={() => void handleRestore()}
        />
      </section>
    </div>
  );
}
