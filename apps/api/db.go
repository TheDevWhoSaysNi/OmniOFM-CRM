package main

import (
	"context"
	"embed"
	"fmt"
	"io/fs"
	"log"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed migrations/*.sql
var migrationFS embed.FS

func openDB(ctx context.Context, url string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, err
	}
	// Remote DB: send parse+bind+execute together so each query is one round trip
	// (safe with Neon's pooler), and keep warm connections to skip TLS handshakes.
	cfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeExec
	cfg.MinConns = 4
	cfg.MaxConnIdleTime = 30 * time.Minute
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	return pool, nil
}

// migrate applies each migrations/*.sql once, in name order, tracked in crm_migrations.
// Everything runs in ONE transaction that holds a transaction-level advisory lock. The lock is released by Postgres
// on commit or rollback, so it can never leak. A session-level lock leaked on Neon's pooled connection (the
// unlock ran on another backend) and blocked every later start and test run.
func migrate(ctx context.Context, db *pgxpool.Pool) error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) // no-op after a successful commit

	// One migrator at a time across instances (new key: the old session-level key may still be stuck).
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(845120002)`); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `CREATE TABLE IF NOT EXISTS crm_migrations (
		name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`); err != nil {
		return err
	}

	files, err := fs.Glob(migrationFS, "migrations/*.sql")
	if err != nil {
		return err
	}
	sort.Strings(files)
	var applied []string
	for _, f := range files {
		var done bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM crm_migrations WHERE name=$1)`, f).Scan(&done); err != nil {
			return err
		}
		if done {
			continue
		}
		sql, _ := migrationFS.ReadFile(f)
		if _, err := tx.Exec(ctx, string(sql)); err != nil {
			return fmt.Errorf("%s: %w", f, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO crm_migrations(name) VALUES ($1)`, f); err != nil {
			return err
		}
		applied = append(applied, f)
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	for _, f := range applied {
		log.Printf("migration applied: %s", f)
	}
	return nil
}
