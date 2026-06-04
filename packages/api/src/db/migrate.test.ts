import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { runMigrations, type Migration } from './migrate.js';

function withDb<T>(fn: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(':memory:');
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

const migrations: Migration[] = [
  { version: 2, name: 'second', sql: 'CREATE TABLE second_table (id INTEGER PRIMARY KEY);' },
  { version: 1, name: 'first', sql: 'CREATE TABLE first_table (id INTEGER PRIMARY KEY, name TEXT NOT NULL);' }
];

describe('runMigrations', () => {
  it('applies migrations in version order and records checksums', () => withDb(db => {
    runMigrations(db, migrations);

    const applied = db.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all();
    expect(applied).toEqual([{ version: 1, name: 'first' }, { version: 2, name: 'second' }]);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'first_table'").get()).toBeTruthy();
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'second_table'").get()).toBeTruthy();
  }));

  it('is idempotent when migration SQL is unchanged', () => withDb(db => {
    runMigrations(db, migrations);
    runMigrations(db, migrations);

    const count = db.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get() as { count: number };
    expect(count.count).toBe(2);
  }));

  it('refuses to continue when an applied migration checksum changes', () => withDb(db => {
    runMigrations(db, migrations);

    expect(() => runMigrations(db, [
      { version: 1, name: 'first', sql: 'CREATE TABLE first_table (id INTEGER PRIMARY KEY, changed TEXT);' }
    ])).toThrow(/checksum mismatch/);
  }));

  it('rolls back failed migrations without recording them', () => withDb(db => {
    expect(() => runMigrations(db, [{ version: 1, name: 'bad', sql: 'CREATE TABLE broken (id INTEGER PRIMARY KEY); INSERT INTO missing_table VALUES (1);' }])).toThrow();

    const count = db.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get() as { count: number };
    expect(count.count).toBe(0);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'broken'").get()).toBeFalsy();
  }));
});
