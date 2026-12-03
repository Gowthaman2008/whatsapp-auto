import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

const migrations = new URL('../migrations/', import.meta.url);

function statement(db, sql, values = []) {
  const args = values.map(v => v instanceof ArrayBuffer ? new Uint8Array(v) : v);
  return {
    bind(...parameters) { return statement(db, sql, parameters); },
    first(column) {
      const row = db.prepare(sql).get(...args);
      return column ? row?.[column] ?? null : row ?? null;
    },
    all() {
      const results = db.prepare(sql).all(...args);
      return {success:true, results, meta:{changes:0}};
    },
    run() {
      const prepared = db.prepare(sql);
      if (prepared.columns().length) return {success:true, results:prepared.all(...args), meta:{changes:0}};
      const { changes, lastInsertRowid } = prepared.run(...args);
      return {success:true, results:[], meta:{changes:Number(changes), last_row_id:Number(lastInsertRowid)}};
    }
  };
}

export function openDatabase(path = ':memory:') {
  if (path !== ':memory:') mkdirSync(dirname(path), {recursive:true, mode:0o700});
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec('CREATE TABLE IF NOT EXISTS pitch_schema_migrations(name TEXT PRIMARY KEY)');
  for (const name of readdirSync(migrations).filter(n=>n.endsWith('.sql')).sort()) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!db.prepare('SELECT name FROM pitch_schema_migrations WHERE name=?').get(name)) {
        db.exec(readFileSync(new URL(name,migrations),'utf8'));
        db.prepare('INSERT INTO pitch_schema_migrations(name) VALUES(?)').run(name);
      }
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
  }
  return {
    prepare(sql) { return statement(db, sql); },
    batch(statements) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(stmt=>stmt.run());
        db.exec('COMMIT');
        return results;
      } catch (err) { db.exec('ROLLBACK'); throw err; }
    },
    close() { db.close(); }
  };
}
