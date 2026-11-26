package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
)

type Config struct {
	Port          string
	WebOrigin     string
	DatabaseURL   string
	CookieSecure  bool
	FirebaseCreds string // path to service-account JSON
	FirebaseProj  string
	FirebaseEmail string
	FirebaseKey   string
}

func loadConfig() Config {
	_ = godotenv.Load() // .env is optional (prod uses real env)
	c := Config{
		Port:          env("PORT", "4001"),
		WebOrigin:     strings.TrimRight(env("WEB_ORIGIN", "http://localhost:4100"), "/"),
		DatabaseURL:   os.Getenv("DATABASE_URL"),
		CookieSecure:  env("SESSION_COOKIE_SECURE", "true") == "true",
		FirebaseCreds: os.Getenv("GOOGLE_APPLICATION_CREDENTIALS"),
		FirebaseProj:  os.Getenv("FIREBASE_PROJECT_ID"),
		FirebaseEmail: os.Getenv("FIREBASE_CLIENT_EMAIL"),
		FirebaseKey:   strings.ReplaceAll(os.Getenv("FIREBASE_PRIVATE_KEY"), `\n`, "\n"),
	}
	if c.DatabaseURL == "" {
		log.Fatal("DATABASE_URL is required")
	}
	return c
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

type Server struct {
	cfg  Config
	db   *pgxpool.Pool
	auth *FirebaseVerifier
}

func main() {
	cfg := loadConfig()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	db, err := openDB(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("db: %v", err)
	}
	defer db.Close()
	if err := migrate(ctx, db); err != nil {
		log.Fatalf("migrate: %v", err)
	}
	fb, err := newFirebaseVerifier(ctx, cfg)
	if err != nil {
		log.Fatalf("firebase: %v", err)
	}

	s := &Server{cfg: cfg, db: db, auth: fb}
	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           s.routes(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 16,
	}
	go func() {
		log.Printf("api listening on :%s", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	<-ctx.Done()
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	srv.Shutdown(shutdown)
}

func (s *Server) routes() http.Handler {
	r := chi.NewRouter()
	r.Use(recoverer, securityHeaders, s.checkOrigin, limitBody(1<<20))

	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{"ok": true})
	})

	r.Route("/api/crm", func(r chi.Router) {
		// Public auth endpoints, strict rate limit.
		r.Group(func(r chi.Router) {
			r.Use(rateLimit(10, 20))
			r.Post("/auth/session", s.createSession)
			r.Post("/auth/logout", s.logout)
			r.Get("/invites/{token}", s.getInvite)
			r.Post("/invites/{token}/decline", s.declineInvite)
		})

		// Everything else needs a valid session.
		r.Group(func(r chi.Router) {
			r.Use(rateLimit(300, 100), s.requireUser)
			r.Get("/me", s.getMe)
			r.Post("/workspaces", s.createWorkspace)
			r.With(rateLimit(10, 20)).Post("/invites/{token}/accept", s.acceptInvite)
			r.Route("/w/{ws}", func(r chi.Router) {
				r.Use(s.requireMember)
				r.Get("/", s.getWorkspace)
				r.Get("/members", s.listMembers)
				r.Delete("/members/{userId}", s.removeMember) // own rules inside (self-leave allowed)
				r.Group(func(r chi.Router) {
					r.Use(requireRole("admin"))
					r.Patch("/", s.updateWorkspace)
					r.Patch("/members/{userId}", s.updateMember)
					r.Post("/invites", s.createInvite)
					r.Post("/invites/{id}/resend", s.resendInvite)
					r.Delete("/invites/{id}", s.revokeInvite)
				})
				r.Group(func(r chi.Router) {
					r.Use(requireRole("owner"))
					r.Post("/transfer", s.transferOwnership)
					r.Delete("/", s.deleteWorkspace)
				})
			})
		})
	})
	return r
}
