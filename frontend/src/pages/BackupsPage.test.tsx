import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { RestoreBackupCard, compatibilityMessage } from './BackupsPage';
import { formatDateTime } from '../utils/formatting';
import type { BackupPreflightResponse } from '../types/api';

const baseProps = {
  selectedFile: null,
  preflight: null,
  confirmText: '',
  canRestore: false,
  restoring: false,
  onSelectFile: vi.fn(),
  onPreflight: vi.fn(),
  onConfirmTextChange: vi.fn(),
  onRestore: vi.fn(),
};

const exactPreflight: BackupPreflightResponse = {
  valid: true,
  compatibility: 'exact',
  reason: null,
  backup_created_at: '2026-12-05T09:11:00',
  backup_migration_head: '20261208000003_add_status_filter_to_share_links',
  current_migration_head: '20261208000003_add_status_filter_to_share_links',
  migration_gap_count: 0,
};

describe('RestoreBackupCard', () => {
  it('hides the warning box and keeps the danger button disabled before a check', () => {
    const html = renderToStaticMarkup(<RestoreBackupCard {...baseProps} />);
    expect(html).not.toContain('Restore replaces everything');
    expect(html).not.toContain('Backup check');
    expect(html).not.toContain('Preflight result');
    expect(html).toContain('Replace all data with this backup');
    expect(html).toMatch(/class="button button--danger"[^>]*disabled/);
  });

  it('shows plain-English check, collapsed Details, and red warning box above RESTORE for exact backups', () => {
    const html = renderToStaticMarkup(
      <RestoreBackupCard {...baseProps} preflight={exactPreflight} />,
    );
    const expectedDate = formatDateTime(exactPreflight.backup_created_at);

    expect(html).toContain('Backup check');
    expect(html).toContain('This backup matches this version of the app.');
    expect(html).toContain(`Backup made: ${expectedDate}`);
    expect(html).toContain('<details');
    expect(html).toContain('<summary');
    expect(html).toContain('Details');
    expect(html).toContain(`Backup version: ${exactPreflight.backup_migration_head}`);
    expect(html).toContain(`App version: ${exactPreflight.current_migration_head}`);
    expect(html).toContain('overflow-wrap:anywhere');

    // Warning box sits directly above the RESTORE confirmation input
    expect(html).toContain('class="form-error" role="alert"');
    expect(html).toContain('Restore replaces everything');
    expect(html).toContain(
      `Every company, user, bill and payment on this server is replaced with the copy from ${expectedDate}.`,
    );
    expect(html).toContain(
      `Anything made after ${expectedDate} is lost, and people who joined after it can no longer sign in.`,
    );
    expect(html).toContain('This cannot be undone.');
    expect(html).toContain('<strong>Create backup</strong>');
    expect(html).toContain('<strong>Download</strong>');
    expect(html.indexOf('Restore replaces everything')).toBeLessThan(
      html.indexOf('Type RESTORE to confirm'),
    );

    // Old developer wording is gone
    expect(html).not.toContain('Preflight result');
    expect(html).not.toContain('Migration head');
    expect(html).not.toContain('Backup migration head');
    expect(html).not.toContain('Current migration head');
    expect(html).not.toContain('>exact<');
    expect(html).not.toContain('everyone is signed out');
  });

  it('falls back to "the backup" when backup_created_at is missing', () => {
    const html = renderToStaticMarkup(
      <RestoreBackupCard
        {...baseProps}
        preflight={{ ...exactPreflight, backup_created_at: null }}
      />,
    );
    expect(html).toContain(
      'Every company, user, bill and payment on this server is replaced with the copy from the backup.',
    );
    expect(html).toContain(
      'Anything made after the backup is lost, and people who joined after it can no longer sign in.',
    );
  });

  it('shows plain-English messages for requires_migration and database_behind', () => {
    const olderHtml = renderToStaticMarkup(
      <RestoreBackupCard
        {...baseProps}
        preflight={{ ...exactPreflight, compatibility: 'requires_migration' }}
      />,
    );
    expect(olderHtml).toContain(
      'This backup is from an older version of the app. It will be brought up to date after it is restored.',
    );
    expect(olderHtml).toContain('Restore replaces everything');

    const behindHtml = renderToStaticMarkup(
      <RestoreBackupCard
        {...baseProps}
        preflight={{ ...exactPreflight, compatibility: 'database_behind' }}
      />,
    );
    expect(behindHtml).toContain(
      "This server&#x27;s data is behind the app. This backup matches the app and will replace it.",
    );
    expect(behindHtml).toContain('Restore replaces everything');
  });

  it('shows incompatible heading and reason without warning box for newer_than_app and diverged', () => {
    for (const compatibility of ['newer_than_app', 'diverged'] as const) {
      const html = renderToStaticMarkup(
        <RestoreBackupCard
          {...baseProps}
          preflight={{
            ...exactPreflight,
            valid: false,
            compatibility,
            reason: 'Backup was created by a newer app build.',
          }}
        />,
      );
      expect(html).toContain('This backup can&#x27;t be restored here.');
      expect(html).toContain('Backup was created by a newer app build.');
      expect(html).not.toContain('Restore replaces everything');
      expect(html).toMatch(/class="button button--danger"[^>]*disabled/);
    }
  });

  it('shows "Replacing all data..." while restoring and enables button only when canRestore is true', () => {
    const enabledHtml = renderToStaticMarkup(
      <RestoreBackupCard
        {...baseProps}
        preflight={exactPreflight}
        confirmText="RESTORE"
        canRestore={true}
      />,
    );
    expect(enabledHtml).toContain('Replace all data with this backup');
    expect(enabledHtml).not.toMatch(/class="button button--danger"[^>]*disabled/);

    const busyHtml = renderToStaticMarkup(
      <RestoreBackupCard
        {...baseProps}
        preflight={exactPreflight}
        confirmText="RESTORE"
        canRestore={true}
        restoring={true}
      />,
    );
    expect(busyHtml).toContain('Replacing all data...');
    expect(busyHtml).toMatch(/class="button button--danger"[^>]*disabled/);
  });

  it('maps compatibility values in compatibilityMessage', () => {
    expect(compatibilityMessage(exactPreflight)).toBe(
      'This backup matches this version of the app.',
    );
    expect(
      compatibilityMessage({ ...exactPreflight, valid: false, compatibility: 'newer_than_app' }),
    ).toBe("This backup can't be restored here.");
  });
});
