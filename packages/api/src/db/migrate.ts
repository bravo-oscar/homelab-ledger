import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export type Migration = {
  version: number;
  name: string;
  sql: string;
};

type AppliedMigration = { version: number; checksum: string; name: string };

function checksum(sql: string) {
  return createHash('sha256').update(sql.trim()).digest('hex');
}

export function runMigrations(db: DatabaseSync, migrations: Migration[]) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      checksum TEXT NOT NULL,
      name TEXT NOT NULL
    );
  `);

  const applied = db.prepare('SELECT version, checksum, name FROM schema_migrations').all() as AppliedMigration[];
  const appliedByVersion = new Map(applied.map(migration => [migration.version, migration]));
  const insertApplied = db.prepare('INSERT INTO schema_migrations (version, checksum, name) VALUES (?, ?, ?)');

  for (const migration of migrations.toSorted((a, b) => a.version - b.version)) {
    const nextChecksum = checksum(migration.sql);
    const previous = appliedByVersion.get(migration.version);
    if (previous) {
      if (previous.checksum !== nextChecksum) {
        throw new Error(`Migration ${migration.version} checksum mismatch for ${migration.name}. Refusing to continue.`);
      }
      continue;
    }

    db.exec('BEGIN');
    try {
      db.exec(migration.sql);
      insertApplied.run(migration.version, nextChecksum, migration.name);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}
